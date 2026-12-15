interface NodeProcessLike {
  cwd(): string;
  env: Record<string, string | undefined>;
  getBuiltinModule(id: string): unknown;
}

interface ChildProcessModule {
  execFileSync(
    cmd: string,
    args: string[],
    opts?: { env?: Record<string, string | undefined>; encoding?: string; stdio?: unknown }
  ): string;
}

interface FsModule {
  mkdtempSync(prefix: string): string;
  rmSync(target: string, opts?: { recursive?: boolean; force?: boolean }): void;
  readFileSync(file: string, encoding?: "utf8"): string | Uint8Array;
  existsSync(file: string): boolean;
}

interface OsModule {
  tmpdir(): string;
}

interface PathModule {
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
}

const proc = (globalThis as unknown as { process: NodeProcessLike }).process;
const cp = proc.getBuiltinModule("node:child_process") as ChildProcessModule;
const fs = proc.getBuiltinModule("node:fs") as FsModule;
const os = proc.getBuiltinModule("node:os") as OsModule;
const path = proc.getBuiltinModule("node:path") as PathModule;

const SCRIPT_PATH = path.resolve(proc.cwd(), ".github/scripts/decode-android-keystore.mjs");

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function encodeUtf16LeWithBom(ascii: string): Uint8Array {
  const out = new Uint8Array(2 + ascii.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < ascii.length; i++) {
    out[2 + i * 2] = ascii.charCodeAt(i);
    out[3 + i * 2] = 0;
  }
  return out;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function runScript(env: Record<string, string>): string {
  return cp.execFileSync("node", [SCRIPT_PATH], {
    env: { ...proc.env, ...env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function makeFakePkcs12(len = 256): Uint8Array {
  const buf = new Uint8Array(len).fill(0x11);
  buf[0] = 0x30;
  buf[1] = 0x82;
  buf[2] = 0x01;
  buf[3] = 0x00;
  return buf;
}

function makeFakeJks(len = 256): Uint8Array {
  const buf = new Uint8Array(len).fill(0x22);
  buf[0] = 0xfe;
  buf[1] = 0xed;
  buf[2] = 0xfe;
  buf[3] = 0xed;
  return buf;
}

function hasJavaToolchain(): boolean {
  try {
    cp.execFileSync("keytool", ["-help"], { stdio: "ignore" });
    cp.execFileSync("java", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("decode-android-keystore CLI", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gaan-ks-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test("decodes clean PKCS12, certutil-wrapped PEM, UTF-16LE BOM, and double-encoded keystores", () => {
    const p12 = makeFakePkcs12();
    const cleanB64 = bytesToBase64(p12);
    const enc = new TextEncoder();

    const variants = [
      cleanB64,
      `-----BEGIN CERTIFICATE-----\r\n${cleanB64.slice(0, 64)}\r\n${cleanB64.slice(64)}\r\n-----END CERTIFICATE-----\r\n`,
      `"${cleanB64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}"`,
      bytesToBase64(encodeUtf16LeWithBom(cleanB64)),
      bytesToBase64(enc.encode(cleanB64)),
    ];

    variants.forEach((raw, idx) => {
      const outPath = path.join(tmpDir, `ks-${idx}.keystore`);
      const ghOut = path.join(tmpDir, `gh-${idx}.txt`);
      runScript({
        KEYSTORE_B64: raw,
        KEYSTORE_PASS: "secret123",
        KEY_ALIAS: "gaan",
        KEYSTORE_OUT: outPath,
        GITHUB_OUTPUT: ghOut,
        SKIP_JAVA_VERIFY: "1",
      });
      const written = fs.readFileSync(outPath) as Uint8Array;
      expect(bytesEqual(written, p12)).toBe(true);
      const outputs = fs.readFileSync(ghOut, "utf8") as string;
      expect(outputs).toContain("custom_signing=true");
      expect(outputs).toContain("store_type=PKCS12");
    });
  });

  test("detects JKS keystores accurately", () => {
    const jks = makeFakeJks();
    const outPath = path.join(tmpDir, "jks.keystore");
    const ghOut = path.join(tmpDir, "gh-jks.txt");
    runScript({
      KEYSTORE_B64: bytesToBase64(jks),
      KEYSTORE_PASS: "secret123",
      KEY_ALIAS: "gaan",
      KEYSTORE_OUT: outPath,
      GITHUB_OUTPUT: ghOut,
      SKIP_JAVA_VERIFY: "1",
    });
    expect(bytesEqual(fs.readFileSync(outPath) as Uint8Array, jks)).toBe(true);
    expect(fs.readFileSync(ghOut, "utf8") as string).toContain("store_type=JKS");
  });

  test("fails fast without writing an empty file when Base64 is corrupt or incomplete", () => {
    const enc = new TextEncoder();
    const badInputs = [
      { KEYSTORE_B64: "not-valid-base64!!!", KEYSTORE_PASS: "pass", KEY_ALIAS: "gaan" },
      { KEYSTORE_B64: bytesToBase64(enc.encode("too-short")), KEYSTORE_PASS: "pass", KEY_ALIAS: "gaan" },
      { KEYSTORE_B64: bytesToBase64(new Uint8Array([0x3f, 0x01, 0x02])), KEYSTORE_PASS: "pass", KEY_ALIAS: "gaan" },
      { KEYSTORE_B64: bytesToBase64(makeFakePkcs12()), KEYSTORE_PASS: "", KEY_ALIAS: "gaan" },
    ];

    badInputs.forEach((env, idx) => {
      const outPath = path.join(tmpDir, `bad-${idx}.keystore`);
      expect(() =>
        runScript({
          ...env,
          KEYSTORE_OUT: outPath,
          SKIP_JAVA_VERIFY: "1",
        })
      ).toThrow();
      expect(fs.existsSync(outPath)).toBe(false);
    });
  });

  test("requires signing secrets for tagged releases and skips cleanly when optional", () => {
    const ghOut = path.join(tmpDir, "gh-opt.txt");
    runScript({
      KEYSTORE_B64: "",
      KEYSTORE_PASS: "",
      KEY_ALIAS: "",
      IS_TAGGED_RELEASE: "false",
      GITHUB_OUTPUT: ghOut,
    });
    expect(fs.readFileSync(ghOut, "utf8") as string).toContain("custom_signing=false");

    expect(() =>
      runScript({
        KEYSTORE_B64: "",
        KEYSTORE_PASS: "",
        KEY_ALIAS: "",
        IS_TAGGED_RELEASE: "true",
      })
    ).toThrow();
  });

  if (hasJavaToolchain()) {
    test("verifies real PKCS12 and JKS keystores with Java and catches wrong alias or password", () => {
      const cases: { storeType: "PKCS12" | "JKS"; keyPass: string }[] = [
        { storeType: "PKCS12", keyPass: "storepass123" },
        { storeType: "JKS", keyPass: "keypass456" },
      ];

      for (const { storeType, keyPass } of cases) {
        const srcKs = path.join(tmpDir, `real-${storeType}.keystore`);
        cp.execFileSync(
          "keytool",
          [
            "-genkeypair",
            "-keystore",
            srcKs,
            "-storetype",
            storeType,
            "-alias",
            "gaankey",
            "-keyalg",
            "RSA",
            "-keysize",
            "2048",
            "-validity",
            "10",
            "-dname",
            "CN=GaanTest",
            "-storepass",
            "storepass123",
            "-keypass",
            keyPass,
          ],
          { stdio: "ignore" }
        );
        const b64 = bytesToBase64(fs.readFileSync(srcKs) as Uint8Array);
        const outKs = path.join(tmpDir, `decoded-${storeType}.keystore`);
        const ghOut = path.join(tmpDir, `gh-real-${storeType}.txt`);

        runScript({
          KEYSTORE_B64: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----`,
          KEYSTORE_PASS: "storepass123",
          KEY_ALIAS: "gaankey",
          KEY_PASS: keyPass,
          KEYSTORE_OUT: outKs,
          GITHUB_OUTPUT: ghOut,
        });
        expect(fs.readFileSync(ghOut, "utf8") as string).toContain(`store_type=${storeType}`);

        // Wrong key password must fail immediately during preflight and delete decoded file
        expect(() =>
          runScript({
            KEYSTORE_B64: b64,
            KEYSTORE_PASS: "storepass123",
            KEY_ALIAS: "gaankey",
            KEY_PASS: "wrongkeypass",
            KEYSTORE_OUT: outKs,
          })
        ).toThrow();
        expect(fs.existsSync(outKs)).toBe(false);

        // Wrong alias must fail immediately during preflight
        expect(() =>
          runScript({
            KEYSTORE_B64: b64,
            KEYSTORE_PASS: "storepass123",
            KEY_ALIAS: "missingalias",
            KEY_PASS: keyPass,
            KEYSTORE_OUT: outKs,
          })
        ).toThrow();
        expect(fs.existsSync(outKs)).toBe(false);
      }
    });
  }
});
