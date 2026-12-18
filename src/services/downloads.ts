/**
 * Mobile Offline Download Manager — ported from SOURCE electron/downloads.ts.
 * Concurrency cap = 2, DownloadTask streaming progress, retry up to 4 attempts,
 * pure-TS M4A atom tagging + cover embedding via src/utils/m4aTags.ts.
 */
import { AppState, type AppStateStatus, Platform } from "react-native";
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { Track } from "../types";
import { upgradeThumb } from "../utils/artwork";
import { streamTtlMs } from "../utils/audioFormat";
import { tagM4a, type M4aTags } from "../utils/m4aTags";
import { setNativeDownloadForeground } from "./audioBridge";
import { resolveStream, retryStream, type ResolvedStream } from "./musicService";
import { readData, readDataSync, writeData } from "./storage";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_CONCURRENT = 2;
/** No progress bytes for this long aborts the hung request so we resume on a fresh URL. */
const STALL_MS = 20_000;
const ATTEMPTS = 4;
const PERSIST_STORE = "downloads-queue";
export const PART_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_RECOVERY_ATTEMPTS = 3;
const MIN_FREE_BYTES = 16 * 1024 * 1024;
const PROGRESS_PERSIST_MS = 2_000;

type QueueState =
  | { phase: "queued" }
  | { phase: "downloading"; downloaded: number; total: number }
  | { phase: "paused"; downloaded: number; total: number }
  | { phase: "finalizing"; downloaded: number; total: number }
  | { phase: "completed"; path: string }
  | { phase: "failed"; reason: string };

export type PersistedDownloadPhase =
  | "queued"
  | "downloading"
  | "paused"
  | "finalizing"
  | "completed"
  | "failed";

export interface PersistedDownloadJob {
  track: Track;
  dir?: string;
  maxKbps?: number;
  exportCompat?: boolean;
  partUri: string;
  phase: PersistedDownloadPhase;
  /** Telemetry only: resume byte offsets always come from actual file size on disk. */
  downloaded: number;
  total: number;
  itag?: number;
  clen?: number;
  mime?: string;
  reason?: string;
  recoveryCount: number;
  updatedAt: number;
}

export interface DownloadEvent {
  type: "queued" | "start" | "progress" | "paused" | "finalizing" | "done" | "failed" | "cancelled";
  id: string;
  downloaded?: number;
  total?: number;
  path?: string;
  reason?: string;
}

const queue: { track: Track; dir?: string; maxKbps?: number; exportCompat?: boolean }[] = [];
const state = new Map<string, QueueState>();
const controllers = new Map<string, AbortController>();
const activeTasks = new Map<string, DownloadTask>();
const pausedIds = new Set<string>();
const listeners = new Set<(e: DownloadEvent) => void>();
let active = 0;
const workers = new Set<Promise<void>>();
let resetTask: Promise<void> | null = null;

let persistedLoaded = false;
const persistedJobs = new Map<string, PersistedDownloadJob>();
let persistTail: Promise<void> = Promise.resolve();
let persistGen = 0;
let lastProgressPersistAt = 0;

function emit(e: DownloadEvent): void {
  for (const l of listeners) {
    try {
      l(e);
    } catch {
      /* ignore listener failure */
    }
  }
}

export function addDownloadListener(fn: (e: DownloadEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function hydrateJobsObject(raw: unknown): void {
  persistedJobs.clear();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const job = entry as Partial<PersistedDownloadJob>;
    if (!job.track || typeof job.track.id !== "string" || !job.partUri) continue;
    persistedJobs.set(id, {
      track: job.track,
      dir: job.dir,
      maxKbps: job.maxKbps,
      exportCompat: job.exportCompat,
      partUri: job.partUri,
      phase: job.phase ?? "failed",
      downloaded: Number.isFinite(job.downloaded) ? Number(job.downloaded) : 0,
      total: Number.isFinite(job.total) ? Number(job.total) : 0,
      itag: job.itag,
      clen: job.clen,
      mime: job.mime,
      reason: job.reason,
      recoveryCount: Number.isFinite(job.recoveryCount) ? Number(job.recoveryCount) : 0,
      updatedAt: Number.isFinite(job.updatedAt) ? Number(job.updatedAt) : Date.now(),
    });
  }
}

function ensurePersistedLoadedSync(): void {
  if (persistedLoaded) return;
  persistedLoaded = true;
  try {
    hydrateJobsObject(readDataSync(PERSIST_STORE));
  } catch {
    persistedJobs.clear();
  }
}

function queuePersistSnapshot(): void {
  const gen = persistGen;
  const snapshot = Object.fromEntries(persistedJobs.entries());
  const hasEntries = persistedJobs.size > 0;
  persistTail = persistTail
    .catch(() => undefined)
    .then(async () => {
      if (gen !== persistGen || resetTask) return;
      await writeData(PERSIST_STORE, hasEntries ? snapshot : null, { silent: true });
    })
    .catch(() => undefined);
}

function upsertPersistedJob(id: string, job: PersistedDownloadJob, immediate = true): void {
  ensurePersistedLoadedSync();
  persistedJobs.set(id, job);
  if (immediate) {
    lastProgressPersistAt = Date.now();
    queuePersistSnapshot();
    return;
  }
  const now = Date.now();
  if (now - lastProgressPersistAt >= PROGRESS_PERSIST_MS) {
    lastProgressPersistAt = now;
    queuePersistSnapshot();
  }
}

function deletePersistedJob(id: string): void {
  ensurePersistedLoadedSync();
  if (!persistedJobs.delete(id)) return;
  queuePersistSnapshot();
}

export function getPersistedDownloadJobs(): PersistedDownloadJob[] {
  ensurePersistedLoadedSync();
  return [...persistedJobs.values()];
}

export function flushPersistedQueueForTests(): Promise<void> {
  return persistTail;
}

export function resetInMemoryDownloadsForTests(): void {
  persistGen += 1;
  queue.splice(0);
  state.clear();
  controllers.clear();
  activeTasks.clear();
  pausedIds.clear();
  persistedJobs.clear();
  persistedLoaded = false;
  lastProgressPersistAt = 0;
}

export function isDownloading(id: string): boolean {
  if (queue.some((q) => q.track.id === id)) return true;
  const st = state.get(id);
  return !!st && st.phase !== "completed" && st.phase !== "failed" && st.phase !== "paused";
}

export function queueSnapshot(): { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] {
  const out: { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] = [];
  for (const q of queue) out.push({ id: q.track.id, phase: "queued" });
  for (const [id, st] of state) {
    if (st.phase === "queued") out.push({ id, phase: "queued" });
    else if (st.phase === "downloading") out.push({ id, phase: "downloading", downloaded: st.downloaded, total: st.total });
    else if (st.phase === "paused") out.push({ id, phase: "paused", downloaded: st.downloaded, total: st.total });
    else if (st.phase === "finalizing") out.push({ id, phase: "finalizing", downloaded: st.downloaded, total: st.total });
    else if (st.phase === "completed") out.push({ id, phase: "completed" });
    else out.push({ id, phase: "failed", reason: st.reason });
  }
  return out;
}

export function partialDownloadsDirectory(): Directory {
  const dir = new Directory(defaultDownloadsDirectory(), ".partials");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function safeTrackKey(id: string): string {
  return sanitizeFilename(id);
}

export function partFileFor(id: string): File {
  return new File(partialDownloadsDirectory(), `track-${safeTrackKey(id)}.part`);
}

function segFileFor(id: string): File {
  return new File(partialDownloadsDirectory(), `track-${safeTrackKey(id)}.seg`);
}

function tagFileFor(id: string): File {
  return new File(partialDownloadsDirectory(), `track-${safeTrackKey(id)}.tag`);
}

function fileLastModifiedMs(file: File): number | null {
  const raw = (file as { lastModified?: number | null; modificationTime?: number | null }).lastModified
    ?? (file as { modificationTime?: number | null }).modificationTime;
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : null;
}

function ensureFreeSpace(remainingBytes: number): void {
  let free: unknown;
  try {
    free = Paths.availableDiskSpace;
  } catch {
    return;
  }
  if (typeof free !== "number" || !Number.isFinite(free) || free < 0) return;
  const needed = MIN_FREE_BYTES + Math.max(0, remainingBytes);
  if (free < needed) {
    throw new Error("Not enough storage space for download");
  }
}

function normalizeTransferError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err ?? "unknown error");
  if (/enospc|no space left|disk full|storage full/i.test(msg)) {
    return new Error("Not enough storage space for download");
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function purgeExpiredPartFiles(maxAgeMs = PART_MAX_AGE_MS, now = Date.now()): Promise<void> {
  ensurePersistedLoadedSync();
  const byPartUri = new Map<string, PersistedDownloadJob>();
  const activeTempUris = new Set<string>();
  for (const [id, job] of persistedJobs.entries()) {
    byPartUri.set(job.partUri, job);
    if (isDownloading(id)) {
      activeTempUris.add(segFileFor(id).uri);
      activeTempUris.add(tagFileFor(id).uri);
    }
  }

  let dirty = false;
  const partDir = partialDownloadsDirectory();
  try {
    const entries = partDir.list();
    for (const entry of entries) {
      if (!(entry instanceof File) && typeof (entry as { bytes?: unknown }).bytes !== "function") continue;
      const f = entry as File;
      const name = f.uri.split("/").pop() ?? "";
      if (name.endsWith(".seg") || name.endsWith(".tag")) {
        if (activeTempUris.has(f.uri)) continue;
        try {
          if (f.exists) f.delete();
        } catch {
          /* ignore */
        }
        continue;
      }
      if (!name.endsWith(".part")) continue;
      const job = byPartUri.get(f.uri);
      if (job && isDownloading(job.track.id)) continue;
      const mtime = fileLastModifiedMs(f) ?? job?.updatedAt ?? null;
      const isExpired = mtime !== null ? now - mtime > maxAgeMs : false;
      if (!job || isExpired) {
        try {
          if (f.exists) f.delete();
        } catch {
          /* ignore */
        }
        if (job && isExpired && job.phase !== "completed" && job.phase !== "failed") {
          persistedJobs.set(job.track.id, {
            ...job,
            phase: "failed",
            downloaded: 0,
            reason: "Partial download expired — tap Retry to download again",
            updatedAt: now,
          });
          dirty = true;
        }
      }
    }
  } catch {
    /* directory listing optional */
  }

  // Sweep legacy `.GAAN-*` temp/partial files that older versions stored in Paths.cache.
  try {
    const cacheDir = Paths.cache instanceof Directory ? Paths.cache : new Directory(Paths.cache);
    const cacheEntries = cacheDir.list();
    for (const entry of cacheEntries) {
      if (!(entry instanceof File) && typeof (entry as { bytes?: unknown }).bytes !== "function") continue;
      const f = entry as File;
      const name = f.uri.split("/").pop() ?? "";
      if (!name.startsWith(".GAAN-") || (!name.endsWith(".part") && !name.endsWith(".tag"))) continue;
      const job = byPartUri.get(f.uri);
      if (job && isDownloading(job.track.id)) continue;
      const mtime = fileLastModifiedMs(f) ?? job?.updatedAt ?? 0;
      if (!job || now - mtime > maxAgeMs) {
        try {
          if (f.exists) f.delete();
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }

  for (const [id, job] of [...persistedJobs.entries()]) {
    if (isDownloading(id)) continue;
    const f = new File(job.partUri);
    const expiredByRecord = now - job.updatedAt > maxAgeMs;
    if (expiredByRecord && job.phase !== "completed") {
      if (f.exists) {
        try {
          f.delete();
        } catch {
          /* ignore */
        }
      }
      if (job.phase !== "failed") {
        persistedJobs.set(id, {
          ...job,
          phase: "failed",
          downloaded: 0,
          reason: "Partial download expired — tap Retry to download again",
          updatedAt: now,
        });
        dirty = true;
      }
    }
  }

  if (dirty) queuePersistSnapshot();
}

export async function initializePersistedDownloads(maxAgeMs = PART_MAX_AGE_MS): Promise<PersistedDownloadJob[]> {
  const genBefore = persistGen;
  await persistTail.catch(() => undefined);
  if (genBefore !== persistGen) return [];
  const raw = readDataSync(PERSIST_STORE) ?? (await readData(PERSIST_STORE).catch(() => null));
  if (genBefore !== persistGen) return [];
  // Preserve any active jobs enqueued synchronously while disk read was resolving.
  const activeSnapshot = new Map<string, PersistedDownloadJob>();
  for (const [id, job] of persistedJobs.entries()) {
    if (isDownloading(id) || pausedIds.has(id)) {
      activeSnapshot.set(id, job);
    }
  }
  persistedLoaded = true;
  hydrateJobsObject(raw);
  for (const [id, liveJob] of activeSnapshot.entries()) {
    persistedJobs.set(id, liveJob);
  }
  await purgeExpiredPartFiles(maxAgeMs);
  if (genBefore !== persistGen) return [];
  return [...persistedJobs.values()];
}

export function defaultDownloadsDirectory(): Directory {
  const dir = new Directory(Paths.document, "GAAN-Downloads");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export async function defaultDownloadDir(): Promise<string> {
  return defaultDownloadsDirectory().uri;
}

export function sanitizeFilename(name: string): string {
  const s = name
    .replace(/[\\/:*?"<>|\x00-\x1f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  const bounded = (s || "track").slice(0, 120);
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(bounded) ? `_${bounded}` : bounded;
}

function claimDestFile(dir: Directory, base: string): File {
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot) : "";
  const stem = dot > 0 ? base.slice(0, dot) : base;
  for (let n = 0; ; n++) {
    const name = n ? `${stem} (${n})${ext}` : base;
    const candidate = new File(dir, name);
    if (!candidate.exists) return candidate;
  }
}

async function coverFor(track: Track, signal: AbortSignal): Promise<M4aTags["cover"]> {
  const url = upgradeThumb(track.thumb ?? "", 1000);
  if (!url.startsWith("https://")) return undefined;
  const timeoutCtrl = new AbortController();
  const timer = setTimeout(() => timeoutCtrl.abort(), 15_000);
  const onParentAbort = () => timeoutCtrl.abort();
  signal.addEventListener("abort", onParentAbort, { once: true });
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: timeoutCtrl.signal });
    if (!res.ok) return undefined;
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.length > 5 * 1024 * 1024) return undefined;
    if (data[0] === 0xff && data[1] === 0xd8) return { data, mime: "image/jpeg" };
    if (data[0] === 0x89 && data[1] === 0x50) return { data, mime: "image/png" };
    return undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onParentAbort);
  }
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(new Error("cancelled"));
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
}

export function enqueueDownload(
  track: Track,
  dirOverride?: string,
  maxKbps?: number,
  exportCompat = false,
  options?: { preserveRecoveryCount?: boolean; recoveryCount?: number }
): "queued" {
  if (resetTask) throw new Error("Downloads reset in progress");
  if (isDownloading(track.id)) throw new Error("Already downloading this track");
  const existing = state.get(track.id);
  if (existing?.phase === "completed") {
    emit({ type: "queued", id: track.id });
    return "queued";
  }
  ensurePersistedLoadedSync();
  pausedIds.delete(track.id);
  const prev = persistedJobs.get(track.id);
  const partUri = prev?.partUri ?? partFileFor(track.id).uri;
  const part = new File(partUri);
  const diskBytes = part.exists ? (part.size ?? 0) : 0;

  queue.push({ track, dir: dirOverride, maxKbps, exportCompat: exportCompat === true });
  state.set(track.id, { phase: "queued" });
  const nextRecovery =
    typeof options?.recoveryCount === "number"
      ? options.recoveryCount
      : options?.preserveRecoveryCount
        ? (prev?.recoveryCount ?? 0)
        : 0;
  upsertPersistedJob(
    track.id,
    {
      track,
      dir: dirOverride,
      maxKbps,
      exportCompat: exportCompat === true,
      partUri,
      phase: "queued",
      downloaded: diskBytes,
      total: prev?.total ?? 0,
      itag: diskBytes > 0 ? prev?.itag : undefined,
      clen: diskBytes > 0 ? prev?.clen : undefined,
      mime: diskBytes > 0 ? prev?.mime : undefined,
      reason: undefined,
      recoveryCount: nextRecovery,
      updatedAt: Date.now(),
    },
    true
  );
  emit({ type: "queued", id: track.id });
  void drain();
  return "queued";
}

export function pauseDownload(id: string): boolean {
  ensurePersistedLoadedSync();
  pausedIds.add(id);
  const qi = queue.findIndex((q) => q.track.id === id);
  if (qi >= 0) {
    const item = queue.splice(qi, 1)[0]!;
    const prev = persistedJobs.get(id);
    const part = new File(prev?.partUri ?? partFileFor(id).uri);
    const realBytes = part.exists ? (part.size ?? 0) : 0;
    const total = prev?.total ?? 0;
    state.set(id, { phase: "paused", downloaded: realBytes, total });
    upsertPersistedJob(
      id,
      {
        track: item.track,
        dir: item.dir,
        maxKbps: item.maxKbps,
        exportCompat: item.exportCompat,
        partUri: part.uri,
        phase: "paused",
        downloaded: realBytes,
        total,
        itag: prev?.itag,
        clen: prev?.clen,
        mime: prev?.mime,
        recoveryCount: prev?.recoveryCount ?? 0,
        updatedAt: Date.now(),
      },
      true
    );
    emit({ type: "paused", id, downloaded: realBytes, total });
    return true;
  }
  const ctrl = controllers.get(id);
  const task = activeTasks.get(id);
  if (ctrl) {
    ctrl.abort();
    task?.cancel();
    return true;
  }
  pausedIds.delete(id);
  return false;
}

export function resumeDownload(id: string): boolean {
  ensurePersistedLoadedSync();
  const job = persistedJobs.get(id);
  if (!job || job.phase === "completed" || isDownloading(id)) return false;
  enqueueDownload(job.track, job.dir, job.maxKbps, job.exportCompat, { preserveRecoveryCount: false });
  return true;
}

export function cancelDownload(id: string): boolean {
  pausedIds.delete(id);
  const qi = queue.findIndex((q) => q.track.id === id);
  if (qi >= 0) {
    queue.splice(qi, 1);
    state.delete(id);
    const prev = persistedJobs.get(id);
    if (prev?.partUri) {
      try {
        const f = new File(prev.partUri);
        if (f.exists) f.delete();
      } catch {
        /* ignore */
      }
    }
    deletePersistedJob(id);
    emit({ type: "cancelled", id });
    return true;
  }
  const ctrl = controllers.get(id);
  const task = activeTasks.get(id);
  if (ctrl) {
    ctrl.abort();
    task?.cancel();
    return true;
  }
  if (persistedJobs.has(id)) {
    const prev = persistedJobs.get(id)!;
    if (prev.partUri) {
      try {
        const f = new File(prev.partUri);
        if (f.exists) f.delete();
      } catch {
        /* ignore */
      }
    }
    state.delete(id);
    deletePersistedJob(id);
    emit({ type: "cancelled", id });
    return true;
  }
  return false;
}

export function resetDownloads(): Promise<void> {
  if (resetTask) return resetTask;
  persistGen += 1;
  resetTask = Promise.resolve()
    .then(async () => {
      await Promise.allSettled([...workers]);
      await persistTail.catch(() => undefined);
      resetInMemoryDownloadsForTests();
      await writeData(PERSIST_STORE, null, { silent: true }).catch(() => undefined);
    })
    .finally(() => {
      resetTask = null;
    });
  const queued = queue.splice(0);
  for (const ctrl of controllers.values()) ctrl.abort();
  for (const task of activeTasks.values()) task.cancel();
  for (const item of queued) emit({ type: "cancelled", id: item.track.id });
  return resetTask;
}

export function markPersistedJobFailed(id: string, reason: string): void {
  ensurePersistedLoadedSync();
  const prev = persistedJobs.get(id);
  if (!prev) return;
  upsertPersistedJob(
    id,
    {
      ...prev,
      phase: "failed",
      reason,
      updatedAt: Date.now(),
    },
    true
  );
  state.set(id, { phase: "failed", reason });
}

async function drain(): Promise<void> {
  while (!resetTask && active < MAX_CONCURRENT) {
    const next = queue.shift();
    if (!next) break;
    active++;
    const label = [next.track.artist, next.track.title].filter(Boolean).join(" - ");
    void setNativeDownloadForeground(true, label);
    const worker = runDownload(next.track, next.dir, next.maxKbps, next.exportCompat)
      .catch((err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        if (reason !== "cancelled" && reason !== "paused") {
          state.set(next.track.id, { phase: "failed", reason });
          emit({ type: "failed", id: next.track.id, reason });
        }
      })
      .finally(() => {
        active--;
        workers.delete(worker);
        if (queue.length > 0) {
          void drain();
        } else if (active === 0) {
          void setNativeDownloadForeground(false);
        }
      });
    workers.add(worker);
  }
}

export function buildDownloadHeaders(
  streamHeaders: Record<string, string> | undefined,
  from: number
): Record<string, string> {
  return {
    "User-Agent": UA,
    ...streamHeaders,
    Range: `bytes=${from}-`,
  };
}

function sameRendition(a: ResolvedStream, b: ResolvedStream): boolean {
  if (a.itag == null || b.itag == null || a.itag !== b.itag) return false;
  if (a.clen != null && b.clen != null && a.clen !== b.clen) return false;
  return true;
}

function sameSavedRendition(saved: PersistedDownloadJob, stream: ResolvedStream): boolean {
  if (saved.itag != null || stream.itag != null) {
    if (saved.itag == null || stream.itag == null || saved.itag !== stream.itag) return false;
    if (saved.clen != null && stream.clen != null && saved.clen !== stream.clen) return false;
    return true;
  }
  if (!saved.clen && !saved.mime) return false;
  if (saved.clen != null && stream.clen != null && saved.clen !== stream.clen) return false;
  if (saved.mime && stream.mime && extAndMimeForStream(saved.mime).ext !== extAndMimeForStream(stream.mime).ext) {
    return false;
  }
  return true;
}

const STREAM_AUTH_EXPIRY_RE = /\b(401|403|410)\b|expired|rejected|ended empty|empty response body|source error/i;

function isStreamAuthOrExpiry(err: unknown, url: string): boolean {
  if (streamTtlMs(url, Date.now()) <= 0) return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return STREAM_AUTH_EXPIRY_RE.test(msg);
}

function isHlsStream(stream: ResolvedStream): boolean {
  return /mpegurl|m3u8/i.test(stream.mime) || /\.m3u8(?:$|\?)/i.test(stream.url);
}

function extAndMimeForStream(rawMime: string): { ext: string; mime: string } {
  const m = rawMime.toLowerCase();
  if (m.includes("webm") || m.includes("opus")) return { ext: ".webm", mime: "audio/webm" };
  if (m.includes("ogg")) return { ext: ".ogg", mime: "audio/ogg" };
  if (m.includes("mpeg") || m.includes("mp3")) return { ext: ".mp3", mime: "audio/mpeg" };
  if (m.includes("flac")) return { ext: ".flac", mime: "audio/flac" };
  return { ext: ".m4a", mime: "audio/mp4" };
}

async function resolveDownloadStream(
  trackId: string,
  refresh: boolean,
  maxKbps?: number,
  signal?: AbortSignal
): Promise<ResolvedStream> {
  const first = await (signal
    ? abortable(resolveStream(trackId, refresh, maxKbps, false), signal)
    : resolveStream(trackId, refresh, maxKbps, false));
  if (!isHlsStream(first)) return first;
  // Single-file range downloader cannot ingest an HLS playlist; request a direct progressive/adaptive audio rendition.
  const direct = await (signal
    ? abortable(resolveStream(trackId, refresh, maxKbps, true), signal)
    : resolveStream(trackId, refresh, maxKbps, true));
  if (isHlsStream(direct)) throw new Error("Only HLS playlist is available for this track");
  return direct;
}

async function moveOrWrite(src: File, dest: File, overwrite = false): Promise<void> {
  try {
    await src.move(dest, overwrite ? { overwrite: true } : undefined);
  } catch {
    const data = await src.bytes();
    await dest.write(data);
    if (src.exists) src.delete();
  }
}

async function copyOrWrite(src: File, dest: File): Promise<void> {
  try {
    const maybeCopy = (src as { copy?: (d: File) => Promise<void> }).copy;
    if (typeof maybeCopy === "function") {
      await maybeCopy.call(src, dest);
      return;
    }
  } catch {
    /* fall through to byte copy */
  }
  const data = await src.bytes();
  await dest.write(data);
}

function isForegroundAppState(
  next: AppStateStatus | string | null | undefined = AppState.currentState
): boolean {
  return next !== "background" && next !== "inactive";
}

async function downloadSegment(
  trackId: string,
  stream: ResolvedStream,
  targetFile: File,
  fromOffset: number,
  knownTotal: number,
  ctrl: AbortController,
  onProgress: (downloaded: number, total: number, segTotal: number) => void
): Promise<{ resultFile: File | null; segTotal: number }> {
  const attemptCtrl = new AbortController();
  const onParentAbort = (): void => attemptCtrl.abort();
  ctrl.signal.addEventListener("abort", onParentAbort, { once: true });

  let stalled = false;
  let lastProgressBytes = 0;
  let lastDiskBytes = targetFile.exists ? (targetFile.size ?? 0) : 0;
  let segTotal = 0;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let task: DownloadTask | null = null;
  let appActive = isForegroundAppState();

  const clearStall = (): void => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };

  const armStall = (): void => {
    clearStall();
    // Pause stall detection when backgrounded/screen-locked; suspended JS timers
    // and throttled progress callbacks must not abort active native transfers.
    if (!appActive || ctrl.signal.aborted || attemptCtrl.signal.aborted) return;
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (!isForegroundAppState()) {
        appActive = false;
        return;
      }
      const diskBytes = targetFile.exists ? (targetFile.size ?? 0) : 0;
      if (diskBytes > lastDiskBytes) {
        lastDiskBytes = diskBytes;
        const reported = Math.max(lastProgressBytes, diskBytes);
        lastProgressBytes = reported;
        const ignoredRange = fromOffset > 0 && knownTotal > 0 && segTotal === knownTotal;
        const base = ignoredRange ? 0 : fromOffset;
        onProgress(base + reported, knownTotal > 0 ? knownTotal : base + reported, segTotal);
        armStall();
        return;
      }
      stalled = true;
      attemptCtrl.abort();
      task?.cancel();
    }, STALL_MS);
  };

  let appStateSub: { remove?: () => void } | undefined;
  try {
    appStateSub = AppState.addEventListener?.("change", (nextState: AppStateStatus) => {
      const nextActive = isForegroundAppState(nextState);
      if (nextActive === appActive) return;
      appActive = nextActive;
      if (!appActive) {
        clearStall();
      } else {
        const diskBytes = targetFile.exists ? (targetFile.size ?? 0) : 0;
        if (diskBytes > lastDiskBytes) lastDiskBytes = diskBytes;
        armStall();
      }
    });
  } catch {
    appStateSub = undefined;
  }

  try {
    armStall();
    task = new DownloadTask(stream.url, targetFile, {
      headers: buildDownloadHeaders(stream.headers, fromOffset),
      signal: attemptCtrl.signal,
      ...(Platform.OS === "ios" ? { sessionType: "background" as const } : {}),
      onProgress: ({ bytesWritten, totalBytes }) => {
        const diskBytes = targetFile.exists ? (targetFile.size ?? 0) : 0;
        if (bytesWritten > lastProgressBytes || diskBytes > lastDiskBytes) {
          if (bytesWritten > lastProgressBytes) lastProgressBytes = bytesWritten;
          if (diskBytes > lastDiskBytes) lastDiskBytes = diskBytes;
          armStall();
        }
        if (totalBytes > 0) segTotal = totalBytes;
        // If a server ignored Range and started from byte 0 (200 OK), its
        // reported length matches the full file rather than the remaining slice.
        const ignoredRange =
          fromOffset > 0 && knownTotal > 0 && totalBytes === knownTotal;
        const base = ignoredRange ? 0 : fromOffset;
        const effectiveTotal =
          knownTotal > 0
            ? knownTotal
            : totalBytes > 0
              ? base + totalBytes
              : 0;
        onProgress(base + bytesWritten, effectiveTotal, segTotal);
      },
    });
    activeTasks.set(trackId, task);
    const resultFile = await task.downloadAsync();
    return { resultFile, segTotal };
  } catch (err) {
    if (stalled && !ctrl.signal.aborted) {
      throw new Error("download stalled");
    }
    throw err;
  } finally {
    clearStall();
    try {
      appStateSub?.remove?.();
    } catch {
      /* ignore */
    }
    ctrl.signal.removeEventListener("abort", onParentAbort);
    if (activeTasks.get(trackId) === task) activeTasks.delete(trackId);
  }
}

async function mergeSegmentIntoPart(
  partFile: File,
  segFile: File,
  fromOffset: number,
  expectedTotal: number,
  segTotal: number,
  hadError: boolean
): Promise<void> {
  const segSize = segFile.exists ? (segFile.size ?? 0) : 0;
  if (segSize === 0) {
    if (segFile.exists) segFile.delete();
    return;
  }
  const serverSentFull =
    expectedTotal > 0 &&
    (segTotal === expectedTotal || segSize > expectedTotal - fromOffset);
  if (serverSentFull) {
    if (hadError && segSize < fromOffset) {
      if (segFile.exists) segFile.delete();
      return;
    }
    if (partFile.exists) partFile.delete();
    await moveOrWrite(segFile, partFile, true);
    return;
  }
  const chunk = await segFile.bytes();
  await partFile.write(chunk, { append: true });
  if (segFile.exists) segFile.delete();
}

async function runDownload(
  track: Track,
  dirOverride?: string,
  maxKbps?: number,
  exportCompat = false
): Promise<void> {
  const ctrl = new AbortController();
  controllers.set(track.id, ctrl);
  ensurePersistedLoadedSync();
  let part: File | null = null;
  let segFile: File | null = null;
  let tagFile: File | null = null;
  let observedTotal = 0;
  let currentStream: ResolvedStream | null = null;
  const checkInterrupted = (): void => {
    if (pausedIds.has(track.id)) throw new Error("paused");
    if (ctrl.signal.aborted) throw new Error("cancelled");
  };

  try {
    const targetDir =
      dirOverride && dirOverride.trim()
        ? new Directory(dirOverride.trim())
        : defaultDownloadsDirectory();
    if (!targetDir.exists) targetDir.create({ intermediates: true, idempotent: true });
    checkInterrupted();

    const prevPersisted = persistedJobs.get(track.id);
    const recoveryCount = prevPersisted?.recoveryCount ?? 0;
    const stablePart = partFileFor(track.id);
    // Migrate a legacy persisted part URI if one exists, otherwise use stable per-track path.
    if (prevPersisted?.partUri && prevPersisted.partUri !== stablePart.uri) {
      const legacy = new File(prevPersisted.partUri);
      if (legacy.exists && !stablePart.exists) {
        await moveOrWrite(legacy, stablePart, true);
      }
    }
    part = stablePart;

    let stream = await resolveDownloadStream(track.id, false, maxKbps, ctrl.signal);
    currentStream = stream;
    checkInterrupted();

    // If restarting over a partial left by a different rendition, discard the incompatible prefix.
    if (part.exists && (part.size ?? 0) > 0 && (!prevPersisted || !sameSavedRendition(prevPersisted, stream))) {
      try {
        part.delete();
      } catch {
        /* ignore */
      }
    }

    const initialDiskBytes = part.exists ? (part.size ?? 0) : 0;
    observedTotal = stream.clen ?? (prevPersisted?.total ?? 0);
    const persistJob = (
      phase: PersistedDownloadPhase,
      downloaded: number,
      total: number,
      extra?: Partial<PersistedDownloadJob>,
      immediate = true
    ): void => {
      upsertPersistedJob(
        track.id,
        {
          track,
          dir: dirOverride,
          maxKbps,
          exportCompat: exportCompat === true,
          partUri: part?.uri ?? stablePart.uri,
          phase,
          downloaded,
          total,
          itag: extra && "itag" in extra ? extra.itag : currentStream?.itag,
          clen: extra && "clen" in extra ? extra.clen : currentStream?.clen,
          mime: extra && "mime" in extra ? extra.mime : currentStream?.mime,
          reason: extra?.reason,
          recoveryCount,
          updatedAt: Date.now(),
        },
        immediate
      );
    };

    emit({ type: "start", id: track.id, downloaded: initialDiskBytes, total: observedTotal });
    state.set(track.id, { phase: "downloading", downloaded: initialDiskBytes, total: observedTotal });
    persistJob("downloading", initialDiskBytes, observedTotal, undefined, true);

    let lastEmit = 0;

    for (let attempt = 1; ; attempt++) {
      // Resume strictly from the verified byte size on disk — never trust saved progress telemetry.
      let from = part.exists ? (part.size ?? 0) : 0;

      if (observedTotal > 0 && from >= observedTotal) {
        if (from === observedTotal) {
          lastEmit = Date.now();
          state.set(track.id, { phase: "downloading", downloaded: from, total: observedTotal });
          emit({ type: "progress", id: track.id, downloaded: from, total: observedTotal });
          persistJob("downloading", from, observedTotal, undefined, true);
          break;
        }
        part.delete();
        from = 0;
      }

      const expectedRemaining = (stream.clen || observedTotal) > from ? (stream.clen || observedTotal) - from : 0;
      ensureFreeSpace(expectedRemaining);

      const targetFile = from > 0 ? segFileFor(track.id) : part;
      segFile = targetFile === part ? null : targetFile;
      let segTotal = 0;
      let transferErr: unknown = null;
      let resultFile: File | null = null;

      try {
        if (targetFile.exists) targetFile.delete();
        const res = await downloadSegment(
          track.id,
          stream,
          targetFile,
          from,
          observedTotal,
          ctrl,
          (downloaded, total, reportedSegTotal) => {
            if (total > observedTotal) observedTotal = total;
            if (reportedSegTotal > 0) segTotal = reportedSegTotal;
            const now = Date.now();
            if (now - lastEmit > 250) {
              lastEmit = now;
              state.set(track.id, { phase: "downloading", downloaded, total });
              emit({ type: "progress", id: track.id, downloaded, total });
              persistJob("downloading", downloaded, total, undefined, false);
            }
          }
        );
        resultFile = res.resultFile;
        if (res.segTotal > 0) segTotal = res.segTotal;
      } catch (err) {
        transferErr = normalizeTransferError(err);
      }

      const cancelledWithoutPause = ctrl.signal.aborted && !pausedIds.has(track.id);
      if (!cancelledWithoutPause && segFile) {
        // Merge completed or partial range segments even when expected Content-Length is unknown.
        if (segFile.exists && (segFile.size ?? 0) > 0) {
          try {
            await mergeSegmentIntoPart(part, segFile, from, observedTotal, segTotal, transferErr !== null);
          } catch (mergeErr) {
            if (segFile.exists) segFile.delete();
            if (!transferErr) transferErr = normalizeTransferError(mergeErr);
          }
        } else if (segFile.exists) {
          segFile.delete();
        }
        segFile = null;
      }

      checkInterrupted();

      try {
        const totalWritten = part.exists ? (part.size ?? 0) : 0;
        const expected = stream.clen || observedTotal;
        const completeByExpected = expected > 0 && totalWritten === expected;
        if (transferErr && !completeByExpected) throw transferErr;
        if (!completeByExpected && (!resultFile || totalWritten === 0)) {
          throw new Error("download ended empty");
        }
        if (expected > 0 && totalWritten < expected) {
          throw new Error("download ended early");
        }
        if (expected > 0 && totalWritten > expected) {
          part?.delete();
          throw new Error("download size mismatch");
        }
        lastEmit = Date.now();
        const finalTotal = expected > 0 ? expected : totalWritten;
        state.set(track.id, { phase: "downloading", downloaded: totalWritten, total: finalTotal });
        emit({ type: "progress", id: track.id, downloaded: totalWritten, total: finalTotal });
        persistJob("downloading", totalWritten, finalTotal, undefined, true);
        break;
      } catch (err) {
        checkInterrupted();
        const norm = normalizeTransferError(err);
        if (attempt >= ATTEMPTS) throw norm;
        const backoffMs = Math.min(12_000, attempt * 1500);
        await abortable(new Promise((r) => setTimeout(r, backoffMs)), ctrl.signal);
        checkInterrupted();
        const needsRefresh = isStreamAuthOrExpiry(norm, stream.url);
        if (needsRefresh) retryStream(track.id);
        const next = await resolveDownloadStream(track.id, needsRefresh, maxKbps, ctrl.signal);
        if (!sameRendition(next, stream)) {
          if (part.exists) part.delete();
          from = 0;
          observedTotal = next.clen ?? 0;
        } else if (next.clen && next.clen > observedTotal) {
          observedTotal = next.clen;
        }
        stream = next;
        currentStream = next;
        persistJob("downloading", part.exists ? (part.size ?? 0) : 0, observedTotal, undefined, true);
      }
    }
    checkInterrupted();

    // Verify completeness on the raw untagged part file before tagging.
    const rawSize = part.exists ? (part.size ?? 0) : 0;
    const rawExpected = stream.clen || observedTotal;
    if (rawSize <= 0) {
      throw new Error("download ended empty");
    }
    if (rawExpected > 0 && rawSize < rawExpected) {
      throw new Error("download ended early");
    }
    ensureFreeSpace(rawSize);

    const { ext, mime: fileMime } = extAndMimeForStream(stream.mime);
    let staged: File = part;
    if (ext === ".m4a") {
      try {
        const rawBytes = await part.bytes();
        const cover = await coverFor(track, ctrl.signal);
        const tagged = tagM4a(rawBytes, {
          title: track.title,
          artist: track.artist,
          album: track.album || undefined,
          cover,
        });
        if (tagged.byteLength >= rawSize) {
          tagFile = tagFileFor(track.id);
          if (tagFile.exists) tagFile.delete();
          await tagFile.write(tagged);
          if (tagFile.exists && (tagFile.size ?? 0) >= rawSize) {
            staged = tagFile;
          } else {
            if (tagFile.exists) tagFile.delete();
            tagFile = null;
          }
        }
      } catch {
        if (tagFile?.exists) {
          try {
            tagFile.delete();
          } catch {
            /* ignore */
          }
        }
        tagFile = null;
        staged = part;
        /* keep untagged raw part file if container doesn't support iTunes ilst */
      }
      checkInterrupted();
    }

    // Atomic finalize: preserve raw `part` until the final destination is verified.
    const dest = claimDestFile(targetDir, `${sanitizeFilename(`${track.artist} - ${track.title}`)}${ext}`);
    const stagedSize = staged.exists ? (staged.size ?? 0) : 0;
    const finalizingTotal = Math.max(observedTotal, stagedSize);
    state.set(track.id, { phase: "finalizing", downloaded: stagedSize || rawSize, total: finalizingTotal });
    emit({ type: "finalizing", id: track.id, downloaded: stagedSize || rawSize, total: finalizingTotal });
    persistJob("finalizing", stagedSize || rawSize, finalizingTotal, undefined, true);
    if (staged === part) {
      await copyOrWrite(part, dest);
    } else {
      await copyOrWrite(staged, dest);
      if (staged.exists) {
        try {
          staged.delete();
        } catch {
          /* ignore */
        }
      }
      if (staged === tagFile) tagFile = null;
    }

    // Verify destination exists, is non-empty, and is at least as large as the raw part file.
    // Never delete a finished file because of a size comparison; preserve raw `part` on finalize failure.
    if (!dest.exists) {
      throw new Error("finalize failed: destination missing");
    }
    const finalSize = dest.size ?? 0;
    if (finalSize <= 0 || finalSize < rawSize) {
      throw new Error(`finalize failed: destination truncated (${finalSize} < ${rawSize})`);
    }

    if (part.exists) {
      try {
        part.delete();
      } catch {
        /* ignore */
      }
    }
    part = null;

    if (exportCompat) {
      void Sharing.isAvailableAsync()
        .then((ok) => {
          if (ok) void Sharing.shareAsync(dest.uri, { mimeType: fileMime });
        })
        .catch(() => undefined);
    }

    state.set(track.id, { phase: "completed", path: dest.uri });
    upsertPersistedJob(
      track.id,
      {
        track,
        dir: dirOverride,
        maxKbps,
        exportCompat: exportCompat === true,
        partUri: stablePart.uri,
        phase: "completed",
        downloaded: finalSize,
        total: finalSize,
        itag: currentStream?.itag,
        clen: currentStream?.clen,
        mime: currentStream?.mime,
        recoveryCount,
        updatedAt: Date.now(),
      },
      true
    );
    emit({ type: "done", id: track.id, path: dest.uri, downloaded: finalSize, total: finalSize });
  } catch (err) {
    // Keep the part file on pause or failure so the download can be resumed later.
    // Only clean up segment and tag temp files.
    for (const tmp of [segFile, tagFile]) {
      if (tmp?.exists) {
        try {
          tmp.delete();
        } catch {
          /* ignore */
        }
      }
    }
    if (pausedIds.has(track.id)) {
      const realBytes = part?.exists ? (part.size ?? 0) : 0;
      state.set(track.id, { phase: "paused", downloaded: realBytes, total: observedTotal });
      upsertPersistedJob(
        track.id,
        {
          track,
          dir: dirOverride,
          maxKbps,
          exportCompat: exportCompat === true,
          partUri: part?.uri ?? partFileFor(track.id).uri,
          phase: "paused",
          downloaded: realBytes,
          total: observedTotal,
          itag: currentStream?.itag,
          clen: currentStream?.clen,
          mime: currentStream?.mime,
          recoveryCount: persistedJobs.get(track.id)?.recoveryCount ?? 0,
          updatedAt: Date.now(),
        },
        true
      );
      emit({ type: "paused", id: track.id, downloaded: realBytes, total: observedTotal });
      throw new Error("paused");
    }
    if (ctrl.signal.aborted) {
      // On explicit cancellation, remove the partial file and persisted queue entry.
      if (part?.exists) {
        try {
          part.delete();
        } catch {
          /* ignore */
        }
      }
      state.delete(track.id);
      deletePersistedJob(track.id);
      emit({ type: "cancelled", id: track.id });
      throw new Error("cancelled");
    }
    const norm = normalizeTransferError(err);
    const realBytes = part?.exists ? (part.size ?? 0) : 0;
    upsertPersistedJob(
      track.id,
      {
        track,
        dir: dirOverride,
        maxKbps,
        exportCompat: exportCompat === true,
        partUri: part?.uri ?? partFileFor(track.id).uri,
        phase: "failed",
        downloaded: realBytes,
        total: observedTotal,
        itag: realBytes > 0 ? currentStream?.itag : undefined,
        clen: realBytes > 0 ? currentStream?.clen : undefined,
        mime: realBytes > 0 ? currentStream?.mime : undefined,
        reason: norm.message,
        recoveryCount: persistedJobs.get(track.id)?.recoveryCount ?? 0,
        updatedAt: Date.now(),
      },
      true
    );
    throw norm;
  } finally {
    pausedIds.delete(track.id);
    activeTasks.delete(track.id);
    controllers.delete(track.id);
  }
}
