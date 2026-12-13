/**
 * Installs minimal WebCrypto (`crypto.getRandomValues`, `crypto.randomUUID`, and
 * `crypto.subtle.digest` for SHA-256 / SHA-1) on runtimes like React Native /
 * Hermes so Supabase Auth PKCE uses `S256` instead of falling back to `plain`.
 */
import * as ExpoCrypto from "expo-crypto";
import { sha1Bytes, sha256Bytes, uuidV4 } from "./crypto";

type DigestAlgorithmInput = string | { name?: string };
type BufferSourceInput = ArrayBuffer | ArrayBufferView;

function toUint8Array(data: BufferSourceInput): Uint8Array {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  throw new TypeError("Unsupported data type for crypto.subtle.digest");
}

function normalizeAlgorithmName(algorithm: DigestAlgorithmInput): string {
  const name = typeof algorithm === "string" ? algorithm : algorithm?.name;
  return String(name ?? "").trim().toUpperCase();
}

export async function subtleDigest(
  algorithm: DigestAlgorithmInput,
  data: BufferSourceInput
): Promise<ArrayBuffer> {
  const bytes = toUint8Array(data);
  const name = normalizeAlgorithmName(algorithm);
  if (name === "SHA-256") {
    return sha256Bytes(bytes).slice().buffer;
  }
  if (name === "SHA-1") {
    return sha1Bytes(bytes).slice().buffer;
  }
  throw new Error(`Unsupported digest algorithm: ${name || String(algorithm)}`);
}

function safeRandomValues<T extends ArrayBufferView | null>(array: T): T {
  if (array === null) return array;
  try {
    if (typeof ExpoCrypto.getRandomValues === "function") {
      ExpoCrypto.getRandomValues(array as Parameters<typeof ExpoCrypto.getRandomValues>[0]);
      return array;
    }
  } catch {
    /* fall through when native ExpoCrypto is absent */
  }
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return array;
}

function safeRandomUUID(): string {
  try {
    if (typeof ExpoCrypto.randomUUID === "function") {
      return ExpoCrypto.randomUUID();
    }
  } catch {
    /* fall through when native ExpoCrypto is absent */
  }
  return uuidV4();
}

export function installWebCryptoPolyfill(target: typeof globalThis = globalThis): void {
  const g = target as unknown as { crypto?: Record<string, unknown> };
  const existing = g.crypto;

  const hasGetRandomValues = typeof existing?.getRandomValues === "function";
  const hasRandomUUID = typeof existing?.randomUUID === "function";
  const existingSubtle = existing?.subtle as { digest?: unknown } | undefined;
  const hasDigest = typeof existingSubtle?.digest === "function";

  if (existing && hasGetRandomValues && hasRandomUUID && hasDigest) {
    return;
  }

  const getRandomValuesFn = hasGetRandomValues
    ? (existing!.getRandomValues as typeof safeRandomValues).bind(existing)
    : safeRandomValues;
  const randomUUIDFn = hasRandomUUID
    ? (existing!.randomUUID as () => string).bind(existing)
    : safeRandomUUID;
  const subtleObj = hasDigest
    ? existingSubtle!
    : { ...(existingSubtle ?? {}), digest: subtleDigest };

  if (!existing) {
    Object.defineProperty(g, "crypto", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: {
        getRandomValues: getRandomValuesFn,
        randomUUID: randomUUIDFn,
        subtle: subtleObj,
      },
    });
    return;
  }

  let patchedInPlace = true;
  try {
    if (!hasGetRandomValues) {
      Object.defineProperty(existing, "getRandomValues", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: getRandomValuesFn,
      });
    }
    if (!hasRandomUUID) {
      Object.defineProperty(existing, "randomUUID", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: randomUUIDFn,
      });
    }
    if (!hasDigest) {
      Object.defineProperty(existing, "subtle", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: subtleObj,
      });
    }
  } catch {
    patchedInPlace = false;
  }

  if (!patchedInPlace) {
    Object.defineProperty(g, "crypto", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: {
        getRandomValues: getRandomValuesFn,
        randomUUID: randomUUIDFn,
        subtle: subtleObj,
      },
    });
  }
}
