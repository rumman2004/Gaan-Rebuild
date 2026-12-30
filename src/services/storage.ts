/**
 * Scoped JSON persistence, account owner isolation & coalesced Zustand storage.
 * Mobile port of SOURCE electron/persist.ts + electron/data-transition.ts + src/lib/persist.ts.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";
import type { PersistStorage, StateStorage, StorageValue } from "zustand/middleware";
import { SYNCED_STORES } from "../utils/config";
import { sha256Bytes, utf8Encode, uuidV4 } from "../utils/crypto";
import { stripRemovedAiSettingsFromEnvelope } from "../utils/settingsPrivacy";
import { DEVICE_SETTINGS_FIELDS } from "../utils/syncMerge";
import { setSecret } from "./secure";

const DATA_DIR_NAME = "gaan-data";

function sha256Hex(s: string): string {
  const bytes = sha256Bytes(utf8Encode(s));
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function safeName(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_-]/g, "");
  return clean || "store";
}

function getDataDir(): Directory | null {
  try {
    const dir = new Directory(Paths.document, DATA_DIR_NAME);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  } catch {
    return null;
  }
}

const memFallback = new Map<string, string>();
let resetGeneration = 0;
let resetting = false;
const storeListeners = new Set<(name: string) => void>();

export function onStoreWritten(listener: (name: string) => void): () => void {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
}

function emitStoreWritten(name: string): void {
  for (const fn of storeListeners) {
    try {
      fn(name);
    } catch {
      /* ignore */
    }
  }
}

export function readDataSync(name: string): unknown {
  const clean = safeName(name);
  const dir = getDataDir();
  if (dir) {
    try {
      const file = new File(dir, `${clean}.json`);
      if (file.exists) {
        const text = file.textSync();
        return text ? JSON.parse(text) : null;
      }
    } catch {
      /* fall through */
    }
  }
  const raw = memFallback.get(clean);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

export async function readData(name: string): Promise<unknown> {
  const clean = safeName(name);
  const dir = getDataDir();
  if (dir) {
    try {
      const file = new File(dir, `${clean}.json`);
      if (file.exists) {
        const text = await file.text();
        return text ? JSON.parse(text) : null;
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const asyncRaw = await AsyncStorage.getItem(`gaan:${clean}`);
    if (asyncRaw) return JSON.parse(asyncRaw);
  } catch {
    /* ignore */
  }
  const raw = memFallback.get(clean);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

const pendingDiskWrites = new Map<string, Promise<void>>();

export async function writeData(
  name: string,
  data: unknown,
  options?: { silent?: boolean }
): Promise<void> {
  if (resetting) throw new Error("App data reset in progress");
  const clean = safeName(name);
  const gen = resetGeneration;
  const json = data == null ? "" : JSON.stringify(data);
  const prev = pendingDiskWrites.get(clean) ?? Promise.resolve();

  const next = prev
    .catch(() => undefined)
    .then(async () => {
      if (gen !== resetGeneration) return;
      const dir = getDataDir();
      if (dir) {
        try {
          const file = new File(dir, `${clean}.json`);
          if (data == null) {
            if (file.exists) file.delete();
          } else {
            const tmp = new File(dir, `${clean}.${Date.now()}.tmp`);
            await tmp.write(json);
            if (gen !== resetGeneration) {
              if (tmp.exists) tmp.delete();
              return;
            }
            if (file.exists) file.delete();
            await tmp.move(file);
          }
          if (clean === "settings") {
            memFallback.delete(clean);
            await AsyncStorage.removeItem(`gaan:${clean}`);
          }
          if (!options?.silent) emitStoreWritten(clean);
          return;
        } catch {
          /* fall through to AsyncStorage / memory */
        }
      }
      if (data == null) {
        memFallback.delete(clean);
        await AsyncStorage.removeItem(`gaan:${clean}`).catch(() => {});
      } else {
        memFallback.set(clean, json);
        await AsyncStorage.setItem(`gaan:${clean}`, json).catch(() => {});
      }
      if (!options?.silent) emitStoreWritten(clean);
    })
    .finally(() => {
      if (pendingDiskWrites.get(clean) === next) pendingDiskWrites.delete(clean);
    });

  pendingDiskWrites.set(clean, next);
  await next;
}

export async function drainWrites(): Promise<void> {
  while (pendingDiskWrites.size) {
    await Promise.allSettled([...pendingDiskWrites.values()]);
  }
}

let legacyAiSettingsScrub: Promise<void> | null = null;
export function scrubLegacyAiSettingsCopies(): Promise<void> {
  if (legacyAiSettingsScrub) return legacyAiSettingsScrub;
  legacyAiSettingsScrub = (async () => {
    await drainWrites();
    const dataDir = getDataDir();
    const scrubCopy = (value: unknown): { value: unknown; changed: boolean } => {
      const clean = stripRemovedAiSettingsFromEnvelope(value);
      return { value: clean, changed: JSON.stringify(clean) !== JSON.stringify(value) };
    };

    if (dataDir) {
      const settingsFile = new File(dataDir, "settings.json");
      if (settingsFile.exists) {
        const current = JSON.parse(await settingsFile.text());
        const clean = scrubCopy(current);
        if (clean.changed) await writeData("settings", clean.value);
      }

      const backups = new Directory(dataDir, "backups");
      if (backups.exists) {
        for (const entry of backups.list()) {
          if (!(entry instanceof File) || !entry.name.startsWith("settings.") || !entry.name.endsWith(".json")) continue;
          try {
            const current = JSON.parse(await entry.text());
            const clean = scrubCopy(current);
            if (clean.changed) await entry.write(JSON.stringify(clean.value));
          } catch (error) {
            console.warn("[GAAN] Could not scrub a legacy settings backup:", error);
          }
        }
      }
    }

    const asyncRaw = await AsyncStorage.getItem("gaan:settings");
    if (asyncRaw) {
      const current: unknown = JSON.parse(asyncRaw);
      const clean = scrubCopy(current);
      if (clean.changed) await AsyncStorage.setItem("gaan:settings", JSON.stringify(clean.value));
    }

    const fallbackRaw = memFallback.get("settings");
    if (fallbackRaw) {
      const current: unknown = JSON.parse(fallbackRaw);
      const clean = scrubCopy(current);
      if (clean.changed) memFallback.set("settings", JSON.stringify(clean.value));
    }
  })().catch((error: unknown) => {
    legacyAiSettingsScrub = null;
    throw error;
  });
  return legacyAiSettingsScrub;
}

export function getBackupsDir(): Directory | null {
  const dir = getDataDir();
  if (!dir) return null;
  const b = new Directory(dir, "backups");
  if (!b.exists) b.create({ intermediates: true, idempotent: true });
  return b;
}

export function writeSyncLossBackup(name: string, data: unknown): void {
  try {
    const dir = getBackupsDir();
    if (!dir || data == null) return;
    const f = new File(dir, `${safeName(name)}.${Date.now()}.json`);
    const snapshot = name === "settings" ? stripRemovedAiSettingsFromEnvelope(data) : data;
    f.writeSync(JSON.stringify(snapshot));
  } catch {
    /* best effort */
  }
}

/* --------------------- Account Ownership Isolation --------------------- */

const accountStores = new Set<string>([
  ...SYNCED_STORES,
  "player",
  "artist-meta-cache",
  "listen-journal",
  "home-engagement",
]);

let owner = "guest";
let tail: Promise<unknown> = Promise.resolve();

export function serializeData<T>(work: () => Promise<T>): Promise<T> {
  const result = tail.catch(() => undefined).then(work);
  tail = result;
  return result;
}

export async function drainData(): Promise<void> {
  let observed: Promise<unknown>;
  do {
    observed = tail;
    await observed.catch(() => undefined);
  } while (observed !== tail);
}

function archiveKey(identity: string, name: string): string {
  return `owner-${sha256Hex(identity)}-${name}`;
}

export async function initializeOwner(): Promise<void> {
  const saved = (await readData("data-owner")) as { owner?: string } | null;
  const profile = (await readData("profile")) as { mode?: string; userId?: string } | null;
  const meta = (await readData("sync-meta")) as { lastUserId?: string } | null;
  owner = saved?.owner ?? (profile?.mode === "account" ? profile.userId : undefined) ?? meta?.lastUserId ?? "guest";
}

export function currentOwner(): string {
  return owner;
}

export async function changeOwner(next: string, migrateGuest: boolean): Promise<void> {
  if (next === owner) return;
  const previous = owner;
  if (!(previous === "guest" && migrateGuest)) {
    for (const name of accountStores) {
      const local = (await readData(name)) as any;
      await writeData(archiveKey(previous, name), local);
      const saved = (await readData(archiveKey(next, name))) as any;
      let value = saved;
      if (name === "library") {
        value = { state: { ...(saved?.state ?? {}), downloads: local?.state?.downloads ?? {} }, version: 1 };
      }
      if (name === "settings") {
        const device = Object.fromEntries(
          DEVICE_SETTINGS_FIELDS.filter((key) => local?.state?.[key] !== undefined).map((key) => [key, local.state[key]])
        );
        value = { state: { ...(saved?.state ?? {}), ...device }, version: saved?.version ?? 0 };
      }
      await writeData(name, value);
    }
  }
  owner = next;
  await writeData("data-owner", { owner });
}

export async function resetAllAppData(): Promise<void> {
  resetting = true;
  resetGeneration += 1;
  try {
    await drainWrites();
    const dir = getDataDir();
    if (dir && dir.exists) {
      for (const entry of dir.list()) {
        try {
          entry.delete();
        } catch {
          /* ignore */
        }
      }
    }
    memFallback.clear();
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const gaanKeys = allKeys.filter((k) => k.startsWith("gaan:"));
      if (gaanKeys.length) await AsyncStorage.multiRemove(gaanKeys);
    } catch {
      /* ignore */
    }
    await setSecret("discord_token", "").catch(() => undefined);
    owner = "guest";
  } finally {
    resetting = false;
  }
}

export function newDeviceId(): string {
  return uuidV4();
}

/* --------------------- Zustand Persist Adapters --------------------- */

export const storage: StateStorage = {
  getItem: async (name) => {
    if (name === "settings") await scrubLegacyAiSettingsCopies();
    const v = await readData(name);
    return v == null ? null : JSON.stringify(v);
  },
  setItem: async (name, value) => {
    await writeData(name, JSON.parse(value));
  },
  removeItem: async (name) => {
    await writeData(name, null);
  },
};

const COALESCED_WRITE_MS = 2_000;
const POSITION_WRITE_MS = 10_000;
type Value = StorageValue<Record<string, unknown>>;

const pendingCoalesced = new Map<string, Value>();
const coalescedTimers = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
const lastWriteAt = new Map<string, number>();
const lastWritten = new Map<string, Value>();

const sameState = (a: Value, b: Value, except?: string): boolean =>
  a.version === b.version && Object.keys(a.state).every((k) => k === except || a.state[k] === b.state[k]);

function flushStore(name: string): void {
  const t = coalescedTimers.get(name);
  if (t) {
    clearTimeout(t.timer);
    coalescedTimers.delete(name);
  }
  const value = pendingCoalesced.get(name);
  if (value === undefined) return;
  pendingCoalesced.delete(name);
  lastWriteAt.set(name, Date.now());
  lastWritten.set(name, value);
  const state = Object.fromEntries(Object.entries(value.state).filter(([, v]) => typeof v !== "function"));
  void writeData(name, { ...value, state });
}

export function flushAllPendingWrites(): void {
  for (const name of [...pendingCoalesced.keys()]) flushStore(name);
}

export function discardPendingWrite(name: string): void {
  const t = coalescedTimers.get(name);
  if (t) {
    clearTimeout(t.timer);
    coalescedTimers.delete(name);
  }
  pendingCoalesced.delete(name);
  lastWritten.delete(name);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const coalescedStorage: PersistStorage<any> = {
  getItem: async (name) => {
    const value = ((await readData(name)) as Value | null | undefined) ?? null;
    if (value?.state) {
      lastWritten.set(name, value);
      lastWriteAt.set(name, Date.now());
    }
    return value;
  },
  setItem: (name, value) => {
    const prev = lastWritten.get(name);
    const latest = pendingCoalesced.get(name) ?? prev;
    if (latest && sameState(value, latest)) return;
    pendingCoalesced.set(name, value);
    const slow = !!prev && sameState(value, prev, "position");
    const now = Date.now();
    const due = (lastWriteAt.get(name) ?? 0) + (slow ? POSITION_WRITE_MS : COALESCED_WRITE_MS);
    if (due <= now) flushStore(name);
    else {
      const t = coalescedTimers.get(name);
      if (!t || t.at > due) {
        if (t) clearTimeout(t.timer);
        coalescedTimers.set(name, { at: due, timer: setTimeout(() => flushStore(name), due - now) });
      }
    }
  },
  removeItem: (name) => {
    pendingCoalesced.delete(name);
    lastWritten.delete(name);
    const t = coalescedTimers.get(name);
    if (t) {
      clearTimeout(t.timer);
      coalescedTimers.delete(name);
    }
    return writeData(name, null);
  },
};
