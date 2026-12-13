/**
 * Secure secret storage — replaces Electron safeStorage (DPAPI / Keychain).
 * Uses expo-secure-store (Android Keystore EncryptedSharedPreferences / iOS Keychain),
 * with automatic chunking for values >2KB and Jest/web safe in-memory fallback.
 */
import * as SecureStore from "expo-secure-store";

const CHUNK_SIZE = 1800;
const memoryFallback = new Map<string, string>();
let secretQueue: Promise<unknown> = Promise.resolve();

function serializeSecret<T>(work: () => Promise<T>): Promise<T> {
  const next = secretQueue.catch(() => undefined).then(work);
  secretQueue = next;
  return next;
}

async function rawGet(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

async function rawSet(key: string, value: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryFallback.set(key, value);
  }
}

async function rawDelete(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    memoryFallback.delete(key);
  }
}

export function getSecret(key: string): Promise<string> {
  return serializeSecret(async () => {
    const safeKey = `gaan_${key.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const raw = await rawGet(safeKey);
    if (!raw) return "";
    if (!raw.startsWith("__chunks__:")) return raw;
    const count = Number(raw.slice("__chunks__:".length));
    if (!Number.isFinite(count) || count <= 0) return "";
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const chunk = await rawGet(`${safeKey}_c${i}`);
      if (chunk === null) return "";
      parts.push(chunk);
    }
    return parts.join("");
  });
}

async function deleteSecretUnlocked(key: string): Promise<void> {
  const safeKey = `gaan_${key.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const raw = await rawGet(safeKey);
  if (raw?.startsWith("__chunks__:")) {
    const count = Number(raw.slice("__chunks__:".length));
    for (let i = 0; i < count; i++) await rawDelete(`${safeKey}_c${i}`);
  }
  await rawDelete(safeKey);
}

export function setSecret(key: string, value: string): Promise<void> {
  return serializeSecret(async () => {
    const safeKey = `gaan_${key.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    if (!value) {
      await deleteSecretUnlocked(key);
      return;
    }
    const old = await rawGet(safeKey);
    if (old?.startsWith("__chunks__:")) {
      const oldCount = Number(old.slice("__chunks__:".length));
      for (let i = 0; i < oldCount; i++) await rawDelete(`${safeKey}_c${i}`);
    }
    if (value.length <= CHUNK_SIZE) {
      await rawSet(safeKey, value);
      return;
    }
    const chunks = Math.ceil(value.length / CHUNK_SIZE);
    for (let i = 0; i < chunks; i++) {
      await rawSet(`${safeKey}_c${i}`, value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    await rawSet(safeKey, `__chunks__:${chunks}`);
  });
}

export function deleteSecret(key: string): Promise<void> {
  return serializeSecret(() => deleteSecretUnlocked(key));
}
