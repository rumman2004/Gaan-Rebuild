/**
 * Cloud Backup & Two-Way Sync — mobile port of SOURCE electron/sync.ts.
 * Replicates synced stores (library, settings, recent-searches, listening-signals,
 * listening-history, artist-meta-cache) to Supabase `user_data` with record-level
 * tombstone merge, device-local exclusions, and pre-merge snapshots.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { validateCloudRows } from "../utils/cloudPayload";
import { SYNCED_STORES } from "../utils/config";
import {
  DEVICE_SETTINGS_FIELDS,
  mergeArtistMeta,
  mergeLibrary,
  mergeListening,
  mergeListeningHistory,
  mergeRecentSearches,
  mergeSettings,
  mergeSyncMeta,
  stripDeviceSettings,
} from "../utils/syncMerge";
import { authenticatedUserId, ensureAuthenticatedUserId, getSupabaseClient, sessionInfoSync } from "./auth";

async function liveUserId(): Promise<string | null> {
  return authenticatedUserId() ?? (await ensureAuthenticatedUserId());
}
import * as stats from "./stats";
import * as persist from "./storage";

type SbClient = SupabaseClient<any, "public", any>;

const PUSH_DEBOUNCE_MS = 2_000;
const RETRY_MS = 30_000;
const FOCUS_SYNC_MIN_GAP_MS = 4_000;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let lastSyncAt: number | null = null;
let lastError: string | null = null;
let syncing = false;
let checkingRemote = false;
let lastRemoteCheckAt = 0;
let restoreSeq = 0;
let restoredStores: string[] = [];
const restoredListeners = new Set<(info: { stores: string[]; seq: number }) => void>();

export function onSyncRestored(cb: (info: { stores: string[]; seq: number }) => void): () => void {
  restoredListeners.add(cb);
  return () => restoredListeners.delete(cb);
}

interface StoreMeta {
  syncedAt: number;
  changedAt: number;
  remoteUpdatedAt?: number;
}
interface SyncMeta {
  stores: Record<string, StoreMeta>;
  lastUserId?: string;
}

let meta: SyncMeta = { stores: {} };
let metaHydrated = false;

function ensureMeta(): SyncMeta {
  if (!metaHydrated) {
    meta = mergeSyncMeta(loadMeta(), meta);
    metaHydrated = true;
  }
  return meta;
}

function noteRestored(stores: string[]): void {
  if (stores.length === 0) return;
  restoredStores = stores;
  restoreSeq += 1;
  for (const fn of restoredListeners) {
    try {
      fn({ stores, seq: restoreSeq });
    } catch {
      /* ignore */
    }
  }
}

function loadMeta(): SyncMeta {
  const raw = persist.readDataSync("sync-meta") as unknown;
  if (!raw || typeof raw !== "object") return { stores: {} };
  const obj = raw as Record<string, unknown>;
  const stores: Record<string, StoreMeta> = {};
  if (obj.stores && typeof obj.stores === "object") {
    for (const [k, v] of Object.entries(obj.stores as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        const m = v as Record<string, unknown>;
        stores[k] = {
          syncedAt: Number(m.syncedAt) || 0,
          changedAt: Number(m.changedAt) || 0,
          ...(Number.isFinite(Number(m.remoteUpdatedAt)) ? { remoteUpdatedAt: Number(m.remoteUpdatedAt) } : {}),
        };
      }
    }
  }
  return { stores, lastUserId: typeof obj.lastUserId === "string" ? obj.lastUserId : undefined };
}

function saveMeta(): void {
  void persist.writeData("sync-meta", meta).catch(() => undefined);
}

export function resetSyncState(userId?: string): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  meta = { stores: {}, lastUserId: userId };
  metaHydrated = true;
  lastSyncAt = null;
  lastError = null;
  restoredStores = [];
  saveMeta();
}

function storeMeta(name: string): StoreMeta {
  return ensureMeta().stores[name] ?? { syncedAt: 0, changedAt: 0 };
}

export function isSyncedStore(name: string): boolean {
  return (SYNCED_STORES as readonly string[]).includes(name);
}

export type SyncState = "idle" | "syncing" | "pending" | "error";

export function syncStatus(): {
  mode: string | null;
  lastSyncAt: number | null;
  restoreSeq: number;
  restoredStores: string[];
  state: SyncState;
  lastError: string | null;
  pending: number;
} {
  const state: SyncState = syncing ? "syncing" : lastError ? "error" : timers.size > 0 ? "pending" : "idle";
  return {
    mode: sessionInfoSync().mode,
    lastSyncAt,
    restoreSeq,
    restoredStores,
    state,
    lastError,
    pending: timers.size,
  };
}

export function noteLocalWrite(name: string): void {
  if (!isSyncedStore(name)) return;
  if (sessionInfoSync().mode !== "account") return;
  const current = ensureMeta();
  const m = current.stores[name] ?? { syncedAt: 0, changedAt: 0 };
  current.stores[name] = { ...m, changedAt: Date.now() };
  if (m.changedAt <= m.syncedAt) saveMeta();
  schedulePush(name);
}

function schedulePush(name: string, delayMs = PUSH_DEBOUNCE_MS): void {
  const prev = timers.get(name);
  if (prev) clearTimeout(prev);
  timers.set(
    name,
    setTimeout(() => {
      timers.delete(name);
      void syncNow().catch((err) => onSyncFailure(err, name));
    }, delayMs)
  );
}

function onSyncFailure(err: unknown, _name?: string): void {
  lastError = err instanceof Error ? err.message : String(err);
  if (!retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void flushPending();
    }, RETRY_MS);
  }
}

export function noteSyncFailure(err: unknown): void {
  lastError = err instanceof Error ? err.message : String(err);
}

function withoutKey(envelope: unknown, key: string): unknown {
  const e = envelope as { state?: Record<string, unknown> };
  if (!e?.state || !(key in e.state)) return envelope;
  const { [key]: _drop, ...state } = e.state;
  return { ...(envelope as object), state };
}

function withoutPath(track: unknown): unknown {
  if (!track || typeof track !== "object" || !("localPath" in track)) return track;
  const { localPath: _path, ...rest } = track as Record<string, unknown>;
  return rest;
}

const idOf = (item: unknown): unknown => (item as { id?: unknown } | null)?.id;
const isLocalTrack = (t: unknown): boolean => typeof idOf(t) === "string" && (idOf(t) as string).startsWith("local:");
const tracksOf = (p: unknown): unknown[] => {
  const list = (p as { tracks?: unknown } | null)?.tracks;
  return Array.isArray(list) ? list : [];
};
const staysOnDevice = (p: unknown): boolean => tracksOf(p).length > 0 && tracksOf(p).every(isLocalTrack);

function stripForUpload(name: string, data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const envelope = data as { state?: Record<string, unknown>; version?: number };
  if (!envelope.state) return data;
  if (name === "library") {
    const { downloads: _drop, ...keep } = envelope.state;
    const tracks = (list: unknown): unknown => (Array.isArray(list) ? list.map(withoutPath) : list);
    return {
      ...envelope,
      state: {
        ...keep,
        liked: tracks(keep.liked),
        history: tracks(keep.history),
        playlists: Array.isArray(keep.playlists)
          ? keep.playlists
              .filter((p) => !staysOnDevice(p))
              .map((p) => {
                if (!p || typeof p !== "object") return p;
                const { device: _device, ...rest } = p as Record<string, unknown>;
                return { ...rest, tracks: tracksOf(p).filter((t) => !isLocalTrack(t)).map(withoutPath) };
              })
          : keep.playlists,
      },
    };
  }
  if (name === "settings") return stripDeviceSettings(data);
  if (name === "listening-history") return stats.fitForSync(data);
  return data;
}

function withLocalSongs(remote: unknown[], here: unknown[]): unknown[] {
  const out = remote.filter((t) => !isLocalTrack(t));
  let anchor: unknown = null;
  let run = 0;
  for (const t of here) {
    if (!isLocalTrack(t)) {
      anchor = idOf(t);
      run = 0;
      continue;
    }
    const at = anchor === null ? -1 : out.findIndex((o) => idOf(o) === anchor);
    out.splice(at + 1 + run, 0, t);
    run += 1;
  }
  return out;
}

function localDeviceState(name: string): Record<string, unknown> {
  const local = persist.readDataSync(name) as { state?: Record<string, unknown> } | null;
  const state = local?.state ?? {};
  if (name === "library") {
    const playlists = Array.isArray(state.playlists)
      ? state.playlists.filter((p) => tracksOf(p).some(isLocalTrack))
      : [];
    return { downloads: state.downloads ?? {}, localPlaylists: playlists };
  }
  if (name === "settings") {
    const out: Record<string, unknown> = {};
    for (const f of DEVICE_SETTINGS_FIELDS) {
      if (state[f] !== undefined) out[f] = state[f];
    }
    return out;
  }
  return {};
}

function withDeviceState(name: string, payload: unknown, device: Record<string, unknown>): unknown {
  const state = (payload as { state?: Record<string, unknown> })?.state;
  if (!state || Object.keys(device).length === 0) return payload;
  if (name !== "library") return { ...(payload as object), state: { ...state, ...device } };
  const { localPlaylists, ...fields } = device;
  const mine = Array.isArray(localPlaylists) ? localPlaylists : [];
  const here = new Map(mine.map((p) => [idOf(p), p]));
  const remote = Array.isArray(state.playlists) ? state.playlists : [];
  const remoteIds = new Set(remote.map(idOf));
  const playlists = [
    ...mine.filter((p) => staysOnDevice(p) && !remoteIds.has(idOf(p))),
    ...remote.map((p) =>
      here.has(idOf(p))
        ? { ...(p as object), tracks: withLocalSongs(tracksOf(p), tracksOf(here.get(idOf(p)))) }
        : p
    ),
  ];
  return { ...(payload as object), state: { ...state, ...fields, playlists } };
}

function mergeStore(name: string, local: unknown, remote: unknown): { state: Record<string, unknown>; version: number } | null {
  const localDevice = localDeviceState(name);
  switch (name) {
    case "library":
      return mergeLibrary(local, remote, localDevice);
    case "listening-signals":
      return mergeListening(local, remote);
    case "listening-history":
      return mergeListeningHistory(local, remote);
    case "artist-meta-cache":
      return mergeArtistMeta(local, remote);
    case "recent-searches":
      return mergeRecentSearches(local, remote);
    case "settings":
      return mergeSettings(local, remote, localDevice);
    default:
      return null;
  }
}

async function writeLocalStore(name: string, data: unknown): Promise<void> {
  persist.discardPendingWrite(name);
  await persist.writeData(name, data, { silent: true });
  if (name === "listening-history") stats.reloadStore();
}

async function pushStore(name: string, sb?: SbClient | null, userId?: string | null): Promise<void> {
  const sbc = sb ?? getSupabaseClient();
  const uid = userId ?? (await liveUserId());
  if (!sbc || !uid) return;
  const data = await persist.readData(name);
  if (data == null) return;
  const updatedAt = new Date().toISOString();
  const { error } = await sbc.from("user_data").upsert(
    { user_id: uid, store_name: name, payload: stripForUpload(name, data), updated_at: updatedAt },
    { onConflict: "user_id,store_name" }
  );
  if (error) throw new Error(error.message);
  const now = Date.now();
  ensureMeta().stores[name] = { syncedAt: now, changedAt: now, remoteUpdatedAt: Date.parse(updatedAt) };
  saveMeta();
  lastSyncAt = Date.now();
  lastError = null;
}

export function syncNow(): Promise<{ pushed: string[]; pulled: string[]; merged: string[] }> {
  return persist.serializeData(syncNowExclusive);
}

async function syncNowExclusive(): Promise<{ pushed: string[]; pulled: string[]; merged: string[] }> {
  persist.flushAllPendingWrites();
  await persist.drainWrites();
  const sbc = getSupabaseClient();
  const userId = await liveUserId();
  if (!sbc || !userId || syncing) return { pushed: [], pulled: [], merged: [] };
  syncing = true;
  const restored = new Set<string>();
  try {
    ensureMeta();
    const changedBeforeFetch = new Map(SYNCED_STORES.map((s) => [s, storeMeta(s).changedAt]));
    const { data: rows, error } = await sbc
      .from("user_data")
      .select("store_name,payload,updated_at")
      .eq("user_id", userId);
    if (error) throw new Error("Cloud backup could not be read.");
    const validatedRows = validateCloudRows(rows, true);
    meta = mergeSyncMeta(loadMeta(), meta);
    metaHydrated = true;
    persist.flushAllPendingWrites();
    await persist.drainWrites();
    if (meta.lastUserId && meta.lastUserId !== userId) {
      for (const name of SYNCED_STORES) {
        const local = await persist.readData(name);
        if (local != null) {
          persist.writeSyncLossBackup(name, local);
          await writeLocalStore(name, null);
        }
        restored.add(name);
        delete meta.stores[name];
      }
    }
    meta.lastUserId = userId;
    saveMeta();

    const cloud = new Map<string, { payload: unknown; updatedAt: number; sanitized: boolean }>();
    for (const row of validatedRows) {
      cloud.set(String(row.store_name), {
        payload: row.payload,
        updatedAt: new Date(String(row.updated_at)).getTime(),
        sanitized: row.sanitized === true,
      });
    }

    const pushed: string[] = [];
    const pulled: string[] = [];
    const merged: string[] = [];
    for (const name of SYNCED_STORES) {
      const pendingTimer = timers.get(name);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        timers.delete(name);
      }
      if (name === stats.HISTORY_STORE) stats.flushSync();
      const local = await persist.readData(name);
      const m = storeMeta(name);
      const remoteRow = cloud.get(name);
      const remote = remoteRow ? { payload: remoteRow.payload, updatedAt: remoteRow.updatedAt } : undefined;
      const cloudHealed = remoteRow?.sanitized === true;
      const mutatedDuringFetch = m.changedAt > (changedBeforeFetch.get(name) ?? 0);
      const localChanged = local != null && (m.changedAt > m.syncedAt || m.syncedAt === 0 || mutatedDuringFetch);
      // Compare the cloud row with the exact version this device last saw.
      // syncedAt is local-clock metadata, so comparing it to updated_at can
      // miss changes when the two devices' clocks differ.
      const remoteChanged = remote != null && remote.updatedAt !== m.remoteUpdatedAt;

      if (local == null && remote) {
        await writeLocalStore(name, remote.payload);
        restored.add(name);
        const now = Date.now();
        meta.stores[name] = { syncedAt: now, changedAt: now, remoteUpdatedAt: remote.updatedAt };
        pulled.push(name);
        if (cloudHealed) await pushStore(name, sbc, userId);
        continue;
      }
      if (local == null || !remote) {
        if (local != null) {
          await pushStore(name, sbc, userId);
          pushed.push(name);
        }
        continue;
      }
      if (remoteChanged && localChanged) {
        persist.writeSyncLossBackup(name, local);
        persist.writeSyncLossBackup(name, remote.payload);
        const firstSettings = name === "settings" && m.syncedAt === 0 && local && typeof local === "object";
        const localForMerge = firstSettings ? withoutKey(local, "autoplay") : local;
        const mergedEnvelope = mergeStore(name, localForMerge, remote.payload);
        const next = mergedEnvelope ?? (remote.updatedAt > m.syncedAt ? remote.payload : local);
        await writeLocalStore(name, next);
        restored.add(name);
        await pushStore(name, sbc, userId);
        merged.push(name);
        continue;
      }
      if (remoteChanged) {
        persist.writeSyncLossBackup(name, local);
        const payload = withDeviceState(name, remote.payload, localDeviceState(name));
        await writeLocalStore(name, payload);
        restored.add(name);
        const now = Date.now();
        meta.stores[name] = { syncedAt: now, changedAt: now, remoteUpdatedAt: remote.updatedAt };
        pulled.push(name);
        if (cloudHealed) await pushStore(name, sbc, userId);
        continue;
      }
      if (localChanged) {
        persist.writeSyncLossBackup(name, remote.payload);
        await pushStore(name, sbc, userId);
        pushed.push(name);
      }
    }
    lastSyncAt = Date.now();
    lastError = null;
    return { pushed, pulled, merged };
  } finally {
    syncing = false;
    noteRestored([...restored]);
  }
}

export function backupNow(): Promise<void> {
  return persist.serializeData(async () => {
    persist.flushAllPendingWrites();
    await persist.drainWrites();
    const sbc = getSupabaseClient();
    const userId = await liveUserId();
    if (!sbc || !userId) throw new Error("Sign in first.");
    for (const name of SYNCED_STORES) await pushStore(name, sbc, userId);
    lastSyncAt = Date.now();
    lastError = null;
  });
}

export function restoreNow(): Promise<string[]> {
  return persist.serializeData(async () => {
    const sbc = getSupabaseClient();
    const userId = await liveUserId();
    if (!sbc || !userId) throw new Error("Sign in first.");
    ensureMeta();
    const { data: rows, error } = await sbc
      .from("user_data")
      .select("store_name,payload,updated_at")
      .eq("user_id", userId);
    if (error) throw new Error("Cloud backup could not be read.");
    const validatedRows = validateCloudRows(rows, true);
    const pulled: string[] = [];
    try {
      for (const row of validatedRows) {
        const name = String(row.store_name);
        if (!isSyncedStore(name)) continue;
        const t = timers.get(name);
        if (t) {
          clearTimeout(t);
          timers.delete(name);
        }
        const local = await persist.readData(name);
        persist.writeSyncLossBackup(name, local);
        const payload = withDeviceState(name, row.payload, localDeviceState(name));
        await writeLocalStore(name, payload);
        pulled.push(name);
        const now = Date.now();
        meta.stores[name] = { syncedAt: now, changedAt: now, remoteUpdatedAt: Date.parse(row.updated_at!) };
        if (row.sanitized) await pushStore(name, sbc, userId);
      }
      saveMeta();
      lastSyncAt = Date.now();
      lastError = null;
      return pulled;
    } finally {
      noteRestored(pulled);
    }
  });
}

export async function flushPending(): Promise<void> {
  persist.flushAllPendingWrites();
  await persist.drainWrites();
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  for (const [, t] of timers) clearTimeout(t);
  timers.clear();
  try {
    if (await liveUserId()) await syncNow();
  } catch (err) {
    onSyncFailure(err);
  }
}

export async function syncIfRemoteNewer(): Promise<boolean> {
  const sbc = getSupabaseClient();
  const userId = await liveUserId();
  if (!sbc || !userId || syncing || checkingRemote) return false;
  checkingRemote = true;
  try {
    const { data: rows, error } = await sbc
      .from("user_data")
      .select("store_name,updated_at")
      .eq("user_id", userId);
    if (error || !Array.isArray(rows)) return false;

    const currentMeta = mergeSyncMeta(loadMeta(), ensureMeta());
    const hasPendingLocal = SYNCED_STORES.some((name) => {
      const m = currentMeta.stores[name];
      return m != null && m.changedAt > m.syncedAt;
    });
    const hasNewerRemote = rows.some((row) => {
      const name = String((row as { store_name?: unknown }).store_name ?? "");
      if (!isSyncedStore(name)) return false;
      const remoteAt = new Date(String((row as { updated_at?: unknown }).updated_at ?? "")).getTime();
      const lastRemoteAt = currentMeta.stores[name]?.remoteUpdatedAt;
      return Number.isFinite(remoteAt) && (lastRemoteAt == null || remoteAt !== lastRemoteAt);
    });

    if (!hasPendingLocal && !hasNewerRemote) return false;
    await syncNow();
    return true;
  } catch {
    return false;
  } finally {
    checkingRemote = false;
    lastRemoteCheckAt = Date.now();
  }
}

export function triggerFocusSync(): void {
  if (Date.now() - lastRemoteCheckAt < FOCUS_SYNC_MIN_GAP_MS) return;
  void syncIfRemoteNewer();
}
