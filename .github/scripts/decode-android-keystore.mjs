/**
 * Decodes and verifies the optional Android release keystore from GitHub Actions secrets.
 *
 * Prevents silent 0-byte writes from `base64 --decode` (e.g. PEM armor from `certutil -encode`,
 * whitespace/CRLF, wrapping quotes, URL-safe Base64, UTF-16 BOM, or double-encoding), detects
 * JKS/JCEKS/PKCS12 automatically, and runs an instant Java KeyStore + getKey preflight check so
 * bad secrets fail in seconds instead of after a 16-minute Gradle build.
 */
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VALID_B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function detectKeystoreType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return null;
  if (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfe && buf[3] === 0xed) return "JKS";
  if (buf[0] === 0xce && buf[1] === 0xce && buf[2] === 0xce && buf[3] === 0xce) return "JCEKS";
  // ASN.1 DER PFX SEQUENCE starts with 0x30 + long-form length (0x81..0x84 for >127 byte files).
  if (buf[0] === 0x30 && buf[1] >= 0x81 && buf[1] <= 0x84) return "PKCS12";
  return null;
}

export function normalizeBase64(raw) {
  let s = String(raw || "").trim().replace(/^\uFEFF/, "");
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^data:[^;]+;base64,/i, "");
  // Strip optional PEM/certutil headers if encoded with `certutil -encode` on Windows.
  s = s.replace(/-----BEGIN [A-Z0-9 ]+-----/g, "").replace(/-----END [A-Z0-9 ]+-----/g, "");
  s = s.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!s) {
    throw new Error("ANDROID_KEYSTORE_BASE64 is empty after stripping whitespace/headers.");
  }
  const rem = s.length % 4;
  if (rem === 1) {
    throw new Error("ANDROID_KEYSTORE_BASE64 has an invalid Base64 length (truncation or extra characters).");
  }
  if (rem === 2) s += "==";
  else if (rem === 3) s += "=";

  if (!VALID_B64_RE.test(s)) {
    throw new Error(
      "ANDROID_KEYSTORE_BASE64 contains non-Base64 characters. Re-encode the binary .keystore/.jks file without extra text."
    );
  }
  return s;
}

function tryDecodeUtf16Text(buf) {
  if (buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString("utf16le");
  }
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString("utf16le");
  }
  return null;
}

export function decodeKeystoreBuffer(rawB64) {
  const normalized = normalizeBase64(rawB64);
  const firstBuf = Buffer.from(normalized, "base64");
  const directType = detectKeystoreType(firstBuf);
  if (directType) {
    return { buffer: firstBuf, storeType: directType, unwrappedNote: null };
  }

  // Recover accidental UTF-16LE/BE text file encoding (common with PowerShell `>` redirection).
  const utf16Text = tryDecodeUtf16Text(firstBuf);
  if (utf16Text) {
    try {
      const innerBuf = Buffer.from(normalizeBase64(utf16Text), "base64");
      const innerType = detectKeystoreType(innerBuf);
      if (innerType) {
        return { buffer: innerBuf, storeType: innerType, unwrappedNote: "unwrapped UTF-16 BOM wrapper" };
      }
    } catch {
      /* fall through to diagnostic error */
    }
  }

  // Recover accidental double Base64 encoding (e.g. base64-encoding an already Base64-encoded file).
  const asciiText = firstBuf.toString("utf8");
  if (!/[^\t\r\n\x20-\x7E]/.test(asciiText)) {
    if (/-----BEGIN (CERTIFICATE|PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY)-----/.test(asciiText)) {
      const hasPrivKey = /PRIVATE KEY-----/.test(asciiText);
      const hasCert = /-----BEGIN CERTIFICATE-----/.test(asciiText);
      // Only treat `-----BEGIN CERTIFICATE-----` as an X.509 cert when it isn't wrapping Base64 keystore data;
      // certutil wraps Base64 in `-----BEGIN CERTIFICATE-----`, which normalizeBase64 strips cleanly below.
      if (hasPrivKey && hasCert) {
        throw new Error(
          "ANDROID_KEYSTORE_BASE64 decodes to PEM text instead of a PKCS12/JKS keystore. Convert PEM to PKCS12 with OpenSSL or generate a .keystore via keytool."
        );
      }
    }
    try {
      const innerBuf = Buffer.from(normalizeBase64(asciiText), "base64");
      const innerType = detectKeystoreType(innerBuf);
      if (innerType) {
        return { buffer: innerBuf, storeType: innerType, unwrappedNote: "unwrapped double-encoded Base64" };
      }
    } catch {
      /* fall through to diagnostic error */
    }
  }

  const headHex = firstBuf.subarray(0, 4).toString("hex") || "empty";
  throw new Error(
    `Decoded keystore is invalid (bytes=${firstBuf.length}, magic=0x${headHex}; expected PKCS12 0x3082.. or JKS 0xfeedfeed). ` +
      "Encode your binary .keystore directly with `[Convert]::ToBase64String([IO.File]::ReadAllBytes('release.keystore'))` (PowerShell) or `base64 -w0 release.keystore` (Linux/macOS)."
  );
}

const JAVA_VERIFY_SRC = `
import java.io.FileInputStream;
import java.security.Key;
import java.security.KeyStore;
import java.util.Collections;
import java.util.List;

public class VerifyKeystore {
  public static void main(String[] args) throws Exception {
    String path = System.getenv("VERIFY_KS_PATH");
    String type = System.getenv("VERIFY_KS_TYPE");
    String storePass = System.getenv("VERIFY_KS_PASS");
    String alias = System.getenv("VERIFY_KS_ALIAS");
    String keyPass = System.getenv("VERIFY_KS_KEY_PASS");

    KeyStore ks = KeyStore.getInstance(type);
    try (FileInputStream fis = new FileInputStream(path)) {
      ks.load(fis, storePass.toCharArray());
    }
    if (!ks.containsAlias(alias)) {
      List<String> aliases = Collections.list(ks.aliases());
      System.err.println("Alias '" + alias + "' not found in keystore. Available aliases: " + aliases);
      System.exit(2);
    }
    try {
      Key key = ks.getKey(alias, keyPass.toCharArray());
      if (key == null) {
        System.err.println("Entry '" + alias + "' has no private key (algorithm/password mismatch).");
        System.exit(3);
      }
      if (ks.getCertificate(alias) == null) {
        System.err.println("Entry '" + alias + "' has no signing certificate.");
        System.exit(4);
      }
      System.out.println("Verified " + ks.getType() + " keystore entry '" + alias + "' (" + key.getAlgorithm() + ").");
    } catch (java.security.UnrecoverableKeyException e) {
      if ("PKCS12".equalsIgnoreCase(type) && !keyPass.equals(storePass)) {
        System.err.println(
          "Private key recovery failed for PKCS12 alias '" + alias + "'. " +
          "PKCS12 keystores ignore separate -keypass during keytool generation and use the store password; " +
          "set ANDROID_KEY_PASSWORD to match ANDROID_KEYSTORE_PASSWORD (or omit it)."
        );
        System.exit(3);
      }
      throw e;
    }
  }
}
`;

export function verifyKeystoreWithJava({ keystorePath, storeType, storePass, alias, keyPass }) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gaan-ks-verify-"));
  const javaFile = path.join(tmpDir, "VerifyKeystore.java");
  try {
    fs.writeFileSync(javaFile, JAVA_VERIFY_SRC, "utf8");
    const stdout = execFileSync("java", [javaFile], {
      env: {
        ...process.env,
        VERIFY_KS_PATH: keystorePath,
        VERIFY_KS_TYPE: storeType,
        VERIFY_KS_PASS: storePass,
        VERIFY_KS_ALIAS: alias,
        VERIFY_KS_KEY_PASS: keyPass,
      },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return stdout.trim();
  } catch (err) {
    const stderr = err && typeof err === "object" && "stderr" in err ? String(err.stderr || "").trim() : "";
    const msg = stderr || (err instanceof Error ? err.message : String(err));
    throw new Error(`Android keystore verification failed: ${msg}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeGithubOutput(entries) {
  const outFile = process.env.GITHUB_OUTPUT;
  const payload = Object.entries(entries)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n") + "\n";
  if (outFile) {
    fs.appendFileSync(outFile, payload, "utf8");
  }
}

function main() {
  const rawB64 = process.env.KEYSTORE_B64 || "";
  const storePass = process.env.KEYSTORE_PASS || "";
  const keyAlias = (process.env.KEY_ALIAS || "").trim();
  const keyPass = process.env.KEY_PASS || storePass;
  const isTaggedRelease = process.env.IS_TAGGED_RELEASE === "true";
  const outPath = path.resolve(process.env.KEYSTORE_OUT || "android/app/release.keystore");

  const hasAny = Boolean(rawB64.trim() || storePass || keyAlias);
  if (!hasAny) {
    if (isTaggedRelease) {
      console.error(
        "::error::Tagged APK releases require ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, and ANDROID_KEY_ALIAS."
      );
      process.exit(1);
    }
    writeGithubOutput({ custom_signing: "false", store_file: "", store_type: "" });
    console.log("No release keystore secrets set; building with Expo default signing config.");
    return;
  }

  const missing = [];
  if (!rawB64.trim()) missing.push("ANDROID_KEYSTORE_BASE64");
  if (!storePass) missing.push("ANDROID_KEYSTORE_PASSWORD");
  if (!keyAlias) missing.push("ANDROID_KEY_ALIAS");
  if (missing.length > 0) {
    console.error(`::error::Incomplete Android signing secrets; missing: ${missing.join(", ")}.`);
    process.exit(1);
  }

  try {
    const { buffer, storeType, unwrappedNote } = decodeKeystoreBuffer(rawB64);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buffer);
    if (unwrappedNote) {
      console.warn(`::warning::ANDROID_KEYSTORE_BASE64 ${unwrappedNote}; prefer clean single-layer UTF-8 Base64.`);
    }
    if (process.env.SKIP_JAVA_VERIFY !== "1") {
      const summary = verifyKeystoreWithJava({
        keystorePath: outPath,
        storeType,
        storePass,
        alias: keyAlias,
        keyPass,
      });
      console.log(summary);
    }
    writeGithubOutput({
      custom_signing: "true",
      store_file: outPath,
      store_type: storeType,
    });
    console.log(`Release keystore configured (${storeType}, ${buffer.length} bytes).`);
  } catch (err) {
    try {
      fs.rmSync(outPath, { force: true });
    } catch {
      /* ignore cleanup error */
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`::error::${msg}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
