/**
 * Mobile Offline Download Manager — ported from SOURCE electron/downloads.ts.
 * Concurrency cap = 2, DownloadTask streaming progress, retry up to 4 attempts,
 * pure-TS M4A atom tagging + cover embedding via src/utils/m4aTags.ts.
 */
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { Track } from "../types";
import { upgradeThumb } from "../utils/artwork";
import { tagM4a, type M4aTags } from "../utils/m4aTags";
import { resolveStream } from "./musicService";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_CONCURRENT = 2;
const ATTEMPTS = 4;

type QueueState =
  | { phase: "queued" }
  | { phase: "running"; downloaded: number; total: number }
  | { phase: "failed"; reason: string };

export interface DownloadEvent {
  type: "queued" | "start" | "progress" | "done" | "failed" | "cancelled";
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
const listeners = new Set<(e: DownloadEvent) => void>();
let active = 0;
const workers = new Set<Promise<void>>();
let resetTask: Promise<void> | null = null;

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

export function isDownloading(id: string): boolean {
  return queue.some((q) => q.track.id === id) || state.has(id);
}

export function queueSnapshot(): { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] {
  const out: { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] = [];
  for (const q of queue) out.push({ id: q.track.id, phase: "queued" });
  for (const [id, st] of state) {
    if (st.phase === "queued") out.push({ id, phase: "queued" });
    else if (st.phase === "running") out.push({ id, phase: "running", downloaded: st.downloaded, total: st.total });
    else out.push({ id, phase: "failed", reason: st.reason });
  }
  return out;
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
  exportCompat = false
): "queued" {
  if (resetTask) throw new Error("Downloads reset in progress");
  if (isDownloading(track.id)) throw new Error("Already downloading this track");
  queue.push({ track, dir: dirOverride, maxKbps, exportCompat: exportCompat === true });
  state.set(track.id, { phase: "queued" });
  emit({ type: "queued", id: track.id });
  void drain();
  return "queued";
}

export function cancelDownload(id: string): boolean {
  const qi = queue.findIndex((q) => q.track.id === id);
  if (qi >= 0) {
    queue.splice(qi, 1);
    state.delete(id);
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
  return false;
}

export function resetDownloads(): Promise<void> {
  if (resetTask) return resetTask;
  resetTask = Promise.resolve()
    .then(async () => {
      await Promise.allSettled([...workers]);
      state.clear();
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

async function drain(): Promise<void> {
  while (!resetTask && active < MAX_CONCURRENT) {
    const next = queue.shift();
    if (!next) break;
    active++;
    const worker = runDownload(next.track, next.dir, next.maxKbps, next.exportCompat)
      .catch((err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        if (reason !== "cancelled") {
          state.delete(next.track.id);
          emit({ type: "failed", id: next.track.id, reason });
        }
      })
      .finally(() => {
        active--;
        workers.delete(worker);
        if (queue.length > 0) void drain();
      });
    workers.add(worker);
  }
}

async function runDownload(
  track: Track,
  dirOverride?: string,
  maxKbps?: number,
  exportCompat = false
): Promise<void> {
  const ctrl = new AbortController();
  controllers.set(track.id, ctrl);
  let partFile: File | null = null;
  const checkCancelled = (): void => {
    if (ctrl.signal.aborted) throw new Error("cancelled");
  };

  try {
    const targetDir =
      dirOverride && dirOverride.trim()
        ? new Directory(dirOverride.trim())
        : defaultDownloadsDirectory();
    if (!targetDir.exists) targetDir.create({ intermediates: true, idempotent: true });
    checkCancelled();

    let stream = await abortable(resolveStream(track.id, true, maxKbps, true), ctrl.signal);
    checkCancelled();

    partFile = new File(Paths.cache, `.GAAN-${track.id}-${Date.now()}.part`);
    emit({ type: "start", id: track.id });
    state.set(track.id, { phase: "running", downloaded: 0, total: 0 });

    let lastEmit = 0;
    for (let attempt = 1; ; attempt++) {
      try {
        if (partFile.exists) partFile.delete();
        const task = new DownloadTask(stream.url, partFile, {
          headers: { "User-Agent": UA },
          signal: ctrl.signal,
          onProgress: ({ bytesWritten, totalBytes }) => {
            const now = Date.now();
            if (now - lastEmit > 250) {
              lastEmit = now;
              state.set(track.id, {
                phase: "running",
                downloaded: bytesWritten,
                total: totalBytes,
              });
              emit({
                type: "progress",
                id: track.id,
                downloaded: bytesWritten,
                total: totalBytes,
              });
            }
          },
        });
        activeTasks.set(track.id, task);
        const resultFile = await task.downloadAsync();
        activeTasks.delete(track.id);
        if (!resultFile || !partFile.exists || (partFile.size ?? 0) === 0) {
          throw new Error("download ended empty");
        }
        break;
      } catch (err) {
        activeTasks.delete(track.id);
        checkCancelled();
        if (attempt >= ATTEMPTS) throw err;
        await abortable(new Promise((r) => setTimeout(r, attempt * 1500)), ctrl.signal);
        stream = await abortable(resolveStream(track.id, true, maxKbps, true), ctrl.signal);
      }
    }
    checkCancelled();

    const ext = /webm|opus/i.test(stream.mime) ? ".webm" : ".m4a";
    if (ext === ".m4a") {
      try {
        const rawBytes = await partFile.bytes();
        const cover = await coverFor(track, ctrl.signal);
        const tagged = tagM4a(rawBytes, {
          title: track.title,
          artist: track.artist,
          album: track.album || undefined,
          cover,
        });
        await partFile.write(tagged);
      } catch {
        /* keep untagged file if container doesn't support iTunes ilst */
      }
      checkCancelled();
    }

    const dest = claimDestFile(targetDir, `${sanitizeFilename(`${track.artist} - ${track.title}`)}${ext}`);
    try {
      await partFile.move(dest);
    } catch {
      const data = await partFile.bytes();
      await dest.write(data);
      if (partFile.exists) partFile.delete();
    }

    if (exportCompat) {
      void Sharing.isAvailableAsync()
        .then((ok) => {
          if (ok) void Sharing.shareAsync(dest.uri, { mimeType: ext === ".m4a" ? "audio/mp4" : "audio/webm" });
        })
        .catch(() => undefined);
    }

    state.delete(track.id);
    emit({ type: "done", id: track.id, path: dest.uri });
  } catch (err) {
    if (partFile?.exists) {
      try {
        partFile.delete();
      } catch {
        /* ignore */
      }
    }
    if (ctrl.signal.aborted) {
      state.delete(track.id);
      emit({ type: "cancelled", id: track.id });
      throw new Error("cancelled");
    }
    throw err;
  } finally {
    activeTasks.delete(track.id);
    controllers.delete(track.id);
  }
}
