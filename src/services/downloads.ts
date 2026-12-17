/**
 * Mobile Offline Download Manager — ported from SOURCE electron/downloads.ts.
 * Concurrency cap = 2, DownloadTask streaming progress, retry up to 4 attempts,
 * pure-TS M4A atom tagging + cover embedding via src/utils/m4aTags.ts.
 */
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { Track } from "../types";
import { upgradeThumb } from "../utils/artwork";
import { streamTtlMs } from "../utils/audioFormat";
import { tagM4a, type M4aTags } from "../utils/m4aTags";
import { resolveStream, retryStream, type ResolvedStream } from "./musicService";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MAX_CONCURRENT = 2;
/** No progress bytes for this long aborts the hung request so we resume on a fresh URL. */
const STALL_MS = 20_000;
const ATTEMPTS = 4;

type QueueState =
  | { phase: "queued" }
  | { phase: "downloading"; downloaded: number; total: number }
  | { phase: "paused" }
  | { phase: "finalizing"; downloaded: number; total: number }
  | { phase: "completed"; path: string }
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

/** Persisted resume data so downloads survive app restart. Keyed by track id. */
interface ResumeData {
  partUri: string;
  downloaded: number;
  total: number;
  trackId: string;
}
const resumeData = new Map<string, ResumeData>();

export function saveResumeData(id: string, data: ResumeData): void {
  resumeData.set(id, data);
}

export function loadResumeData(id: string): ResumeData | undefined {
  return resumeData.get(id);
}

export function clearResumeData(id: string): void {
  resumeData.delete(id);
}

export function allResumeData(): IterableIterator<[string, ResumeData]> {
  return resumeData.entries();
}

export function isDownloading(id: string): boolean {
  if (queue.some((q) => q.track.id === id)) return true;
  const st = state.get(id);
  return !!st && st.phase !== "completed" && st.phase !== "failed";
}

export function queueSnapshot(): { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] {
  const out: { id: string; phase: string; downloaded?: number; total?: number; reason?: string }[] = [];
  for (const q of queue) out.push({ id: q.track.id, phase: "queued" });
  for (const [id, st] of state) {
    if (st.phase === "queued") out.push({ id, phase: "queued" });
    else if (st.phase === "downloading") out.push({ id, phase: "downloading", downloaded: st.downloaded, total: st.total });
    else if (st.phase === "paused") out.push({ id, phase: "paused" });
    else if (st.phase === "finalizing") out.push({ id, phase: "finalizing", downloaded: st.downloaded, total: st.total });
    else if (st.phase === "completed") out.push({ id, phase: "completed" });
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
  const existing = state.get(track.id);
  if (existing?.phase === "completed") {
    emit({ type: "queued", id: track.id });
    return "queued";
  }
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
  let lastBytes = 0;
  let segTotal = 0;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let task: DownloadTask | null = null;

  const armStall = (): void => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      stalled = true;
      attemptCtrl.abort();
      task?.cancel();
    }, STALL_MS);
  };

  try {
    armStall();
    task = new DownloadTask(stream.url, targetFile, {
      headers: buildDownloadHeaders(stream.headers, fromOffset),
      signal: attemptCtrl.signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (bytesWritten > lastBytes) {
          lastBytes = bytesWritten;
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
    if (stallTimer) clearTimeout(stallTimer);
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
  let part: File | null = null;
  let segFile: File | null = null;
  let tagFile: File | null = null;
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

    let stream = await resolveDownloadStream(track.id, false, maxKbps, ctrl.signal);
    checkCancelled();

    const stamp = Date.now();
    // Reuse an existing part file from resume data if available (app restart recovery).
    const resume = loadResumeData(track.id);
    if (resume) {
      const existing = new File(resume.partUri);
      if (existing.exists) {
        part = existing;
      }
    }
    if (!part) {
      part = new File(Paths.cache, `.GAAN-${track.id}-${stamp}.part`);
    }

    emit({ type: "start", id: track.id });
    let observedTotal = stream.clen ?? 0;
    state.set(track.id, { phase: "downloading", downloaded: 0, total: observedTotal });

    let lastEmit = 0;

    for (let attempt = 1; ; attempt++) {
      // Resume from existing partial file if present (app restart recovery).
      let from = part.exists ? (part.size ?? 0) : 0;
      if (!part.exists) {
        clearResumeData(track.id);
      } else {
        const r = loadResumeData(track.id);
        if (r && r.partUri === part.uri && r.downloaded > 0) {
          from = Math.max(from, r.downloaded);
        }
      }

      if (observedTotal > 0 && from >= observedTotal) {
        if (from === observedTotal) {
          lastEmit = Date.now();
          state.set(track.id, { phase: "downloading", downloaded: from, total: observedTotal });
          emit({ type: "progress", id: track.id, downloaded: from, total: observedTotal });
          break;
        }
        part.delete();
        from = 0;
        clearResumeData(track.id);
      }

      const targetFile =
        from > 0
          ? new File(Paths.cache, `.GAAN-${track.id}-${stamp}-seg${attempt}.part`)
          : part;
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
              saveResumeData(track.id, { partUri: part!.uri, downloaded, total, trackId: track.id });
            }
          }
        );
        resultFile = res.resultFile;
        if (res.segTotal > 0) segTotal = res.segTotal;
      } catch (err) {
        transferErr = err;
      }

      checkCancelled();

      if (segFile) {
        if (observedTotal > 0 && segFile.exists && (segFile.size ?? 0) > 0) {
          try {
            await mergeSegmentIntoPart(part, segFile, from, observedTotal, segTotal, transferErr !== null);
          } catch {
            if (segFile.exists) segFile.delete();
          }
        } else if (segFile.exists) {
          segFile.delete();
        }
        segFile = null;
      }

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
        saveResumeData(track.id, { partUri: part.uri, downloaded: totalWritten, total: finalTotal, trackId: track.id });
        break;
      } catch (err) {
        checkCancelled();
        if (attempt >= ATTEMPTS) throw err;
        await abortable(new Promise((r) => setTimeout(r, attempt * 1500)), ctrl.signal);
        const needsRefresh = isStreamAuthOrExpiry(err, stream.url);
        if (needsRefresh) retryStream(track.id);
        const next = await resolveDownloadStream(track.id, needsRefresh, maxKbps, ctrl.signal);
        if (!sameRendition(next, stream)) {
          if (part.exists) part.delete();
          from = 0;
          observedTotal = next.clen ?? 0;
          clearResumeData(track.id);
        } else if (next.clen && next.clen > observedTotal) {
          observedTotal = next.clen;
        }
        stream = next;
      }
    }
    checkCancelled();

    // Verify completeness on the raw untagged part file before tagging.
    const rawSize = part.exists ? (part.size ?? 0) : 0;
    const rawExpected = stream.clen || observedTotal;
    if (rawSize <= 0) {
      throw new Error("download ended empty");
    }
    if (rawExpected > 0 && rawSize < rawExpected) {
      throw new Error("download ended early");
    }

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
          tagFile = new File(Paths.cache, `.GAAN-${track.id}-${stamp}.tag`);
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
      checkCancelled();
    }

    // Atomic finalize: preserve raw `part` until the final destination is verified.
    const dest = claimDestFile(targetDir, `${sanitizeFilename(`${track.artist} - ${track.title}`)}${ext}`);
    const stagedSize = staged.exists ? (staged.size ?? 0) : 0;
    state.set(track.id, { phase: "finalizing", downloaded: stagedSize || rawSize, total: Math.max(observedTotal, stagedSize) });
    emit({ type: "progress", id: track.id, downloaded: stagedSize || rawSize, total: Math.max(observedTotal, stagedSize) });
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
    emit({ type: "done", id: track.id, path: dest.uri, downloaded: finalSize, total: finalSize });
    clearResumeData(track.id);
  } catch (err) {
    // Keep the part file on failure so the download can be resumed later.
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
    if (ctrl.signal.aborted) {
      // On explicit cancellation, remove the partial file.
      if (part?.exists) {
        try {
          part.delete();
        } catch {
          /* ignore */
        }
      }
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
