/**
 * Download Orchestration — mobile port of SOURCE src/lib/downloads.ts.
 * Connects useLibrary.downloads registry to services/downloads.ts + progress coalescing.
 */
import * as Sharing from "expo-sharing";
import { File } from "expo-file-system";
import { useLibrary, type DownloadItem } from "../store/library";
import { useSettings, type DownloadQuality } from "../store/settings";
import { useUI } from "../store/ui";
import type { Track } from "../types";
import { staleDownloadIds } from "../utils/downloadReconcile";
import * as dlSvc from "./downloads";

const DOWNLOAD_MAX_KBPS: Record<DownloadQuality, number | undefined> = {
  standard: 128,
  high: 256,
  lossless: undefined,
};

export function downloadedFileExists(item: DownloadItem | undefined): boolean {
  if (!item || item.status !== "done" || !item.path) return false;
  try {
    return new File(item.path).exists;
  } catch {
    return false;
  }
}

export function getDownload(id: string): DownloadItem | undefined {
  return useLibrary.getState().downloads[id];
}

export function isDownloaded(id: string): boolean {
  return downloadedFileExists(useLibrary.getState().downloads[id]);
}

export async function startDownload(
  track: Track,
  dirOverride?: string,
  options?: { force?: boolean }
): Promise<void> {
  const lib = useLibrary.getState();
  const existing = lib.downloads[track.id];
  if (existing?.status === "downloading" || existing?.status === "queued" || existing?.status === "finalizing") return;
  if (!options?.force && existing?.status === "done") {
    if (downloadedFileExists(existing)) {
      useUI.getState().toast("Already downloaded — see Downloads", "info");
      return;
    }
    // Saved file was deleted externally; remove the stale done entry and re-download.
    lib.removeDownload(track.id);
  }

  lib.setDownload(track.id, {
    track,
    path: options?.force || existing?.status === "done" ? null : (existing?.path ?? null),
    status: "queued",
    progress: 0,
    downloaded: 0,
    total: 0,
    reason: undefined,
  });

  try {
    const s = useSettings.getState();
    const dir = dirOverride ?? s.downloadDir ?? undefined;
    dlSvc.enqueueDownload(track, dir, DOWNLOAD_MAX_KBPS[s.downloadQuality], s.exportDownloads);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown error";
    useLibrary.getState().patchDownload(track.id, { status: "failed", progress: 0, reason });
    useUI.getState().toast(`Download failed: ${reason}`, "error");
  }
}

export function pauseDownload(id: string): boolean {
  return dlSvc.pauseDownload(id);
}

export function resumeDownload(id: string): boolean {
  if (dlSvc.resumeDownload(id)) return true;
  const existing = useLibrary.getState().downloads[id];
  if (existing?.track && existing.status !== "done") {
    void startDownload(existing.track);
    return true;
  }
  return false;
}

/**
 * Recover downloads on app start: purge expired/orphaned part files,
 * resume interrupted queued/downloading/finalizing jobs within the
 * bounded recovery limit (never looping forever), and keep failed/paused jobs stable.
 */
export async function recoverDownloads(): Promise<void> {
  const jobs = await dlSvc.initializePersistedDownloads();
  const lib = useLibrary.getState();

  for (const job of jobs) {
    const id = job.track.id;
    const libExisting = lib.downloads[id];
    if (libExisting?.status === "done" && libExisting.path) {
      try {
        if (new File(libExisting.path).exists) continue;
      } catch {
        /* fall through */
      }
    }

    let realBytes = 0;
    try {
      const f = new File(job.partUri);
      realBytes = f.exists ? (f.size ?? 0) : 0;
    } catch {
      realBytes = 0;
    }

    if (job.phase === "queued" || job.phase === "downloading" || job.phase === "finalizing") {
      if ((job.recoveryCount ?? 0) >= dlSvc.MAX_RECOVERY_ATTEMPTS) {
        const reason = "Interrupted repeatedly across restarts — tap Retry";
        dlSvc.markPersistedJobFailed(id, reason);
        lib.setDownload(id, {
          track: job.track,
          path: null,
          status: "failed",
          progress: 0,
          downloaded: realBytes,
          total: job.total,
          reason,
        });
        continue;
      }
      if (!dlSvc.isDownloading(id)) {
        lib.setDownload(id, {
          track: job.track,
          path: null,
          status: "queued",
          progress: job.total > 0 ? Math.min(0.99, realBytes / job.total) : 0,
          downloaded: realBytes,
          total: job.total,
          reason: undefined,
        });
        dlSvc.enqueueDownload(job.track, job.dir, job.maxKbps, job.exportCompat, {
          recoveryCount: (job.recoveryCount ?? 0) + 1,
        });
      }
    } else if (job.phase === "paused") {
      lib.setDownload(id, {
        track: job.track,
        path: null,
        status: "paused",
        progress: job.total > 0 ? Math.min(0.99, realBytes / job.total) : 0,
        downloaded: realBytes,
        total: job.total,
        reason: undefined,
      });
    } else if (job.phase === "failed") {
      lib.setDownload(id, {
        track: job.track,
        path: null,
        status: "failed",
        progress: 0,
        downloaded: realBytes,
        total: job.total,
        reason: job.reason ?? "Download failed",
      });
    }
  }

  reconcileStaleDownloads();
}

export function cancelDownload(id: string): void {
  dlSvc.cancelDownload(id);
  useLibrary.getState().removeDownload(id);
}

export async function shareDownloadedFile(path: string, title = "Audio Track"): Promise<void> {
  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(path, { dialogTitle: `Share ${title}` });
    } else {
      useUI.getState().toast("Sharing is unavailable on this device", "warning");
    }
  } catch {
    useUI.getState().toast("Couldn't share file", "error");
  }
}

export function createProgressBuffer(
  apply: (id: string, downloaded: number, total: number) => void,
  tickMs: number
): { push: (id: string, downloaded: number, total: number) => void; flush: (id: string) => void } {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const args = new Map<string, { downloaded: number; total: number }>();
  return {
    push(id, downloaded, total) {
      args.set(id, { downloaded, total });
      if (timers.has(id)) return;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          const a = args.get(id);
          args.delete(id);
          if (a) apply(id, a.downloaded, a.total);
        }, tickMs)
      );
    },
    flush(id) {
      const t = timers.get(id);
      if (t !== undefined) {
        clearTimeout(t);
        timers.delete(id);
      }
      args.delete(id);
    },
  };
}

function reconcileStaleDownloads(): void {
  try {
    const snapshot = dlSvc.queueSnapshot();
    const live = new Set(snapshot.map((row) => row.id).filter(Boolean));
    for (const job of dlSvc.getPersistedDownloadJobs()) {
      if (job.phase === "queued" || job.phase === "downloading" || job.phase === "paused" || job.phase === "finalizing") {
        live.add(job.track.id);
      }
    }
    const lib = useLibrary.getState();
    for (const id of staleDownloadIds(lib.downloads, live)) {
      lib.patchDownload(id, { status: "failed", progress: 0, reason: "Download interrupted before queue persisted" });
    }
  } catch {
    /* ignore */
  }
}

export function listenForDownloadProgress(): () => void {
  let disposed = false;
  const applyProgress = (id: string, downloaded: number, total: number): void => {
    useLibrary.getState().patchDownload(id, {
      status: "downloading",
      progress: total > 0 ? Math.min(1, downloaded / total) : 0,
      downloaded,
      total,
      reason: undefined,
    });
  };
  const buffer = createProgressBuffer(applyProgress, 500);
  const offEvent = dlSvc.addDownloadListener((e) => {
    const lib = useLibrary.getState();
    if (e.type === "start") {
      buffer.flush(e.id);
      applyProgress(e.id, e.downloaded ?? 0, e.total ?? 0);
    } else if (e.type === "progress") {
      buffer.push(e.id, e.downloaded ?? 0, e.total ?? 0);
    } else if (e.type === "paused") {
      buffer.flush(e.id);
      lib.patchDownload(e.id, {
        status: "paused",
        downloaded: e.downloaded ?? 0,
        total: e.total ?? 0,
        progress: (e.total ?? 0) > 0 ? Math.min(0.99, (e.downloaded ?? 0) / (e.total ?? 1)) : 0,
        reason: undefined,
      });
    } else if (e.type === "finalizing") {
      buffer.flush(e.id);
      lib.patchDownload(e.id, {
        status: "finalizing",
        downloaded: e.downloaded ?? 0,
        total: e.total ?? 0,
        progress: (e.total ?? 0) > 0 ? Math.min(0.99, (e.downloaded ?? 0) / (e.total ?? 1)) : 0,
        reason: undefined,
      });
    } else if (e.type === "done" && e.path) {
      buffer.flush(e.id);
      const item = lib.downloads[e.id];
      lib.setDownload(e.id, {
        track: item?.track ?? { id: e.id, title: e.id, artist: "", duration: 0, thumb: "" },
        path: e.path,
        status: "done",
        progress: 1,
        downloaded: e.downloaded ?? 0,
        total: e.total ?? 0,
        reason: undefined,
      });
      const busy = Object.values(useLibrary.getState().downloads).some(
        (d) => d.status === "queued" || d.status === "downloading" || d.status === "finalizing"
      );
      if (!busy) useUI.getState().toast("Downloads finished", "success");
    } else if (e.type === "failed") {
      buffer.flush(e.id);
      lib.patchDownload(e.id, { status: "failed", progress: 0, reason: e.reason ?? "unknown error" });
      useUI.getState().toast(`Download failed: ${e.reason ?? "unknown error"}`, "error");
    } else if (e.type === "cancelled") {
      buffer.flush(e.id);
      lib.removeDownload(e.id);
    }
  });

  const persist = (useLibrary as unknown as {
    persist?: { hasHydrated?: () => boolean; onFinishHydration?: (cb: () => void) => () => void };
  }).persist;
  let offHydrate: (() => void) | undefined;
  if (!persist?.hasHydrated || persist.hasHydrated()) {
    void recoverDownloads();
  } else if (typeof persist.onFinishHydration === "function") {
    offHydrate = persist.onFinishHydration(() => {
      if (!disposed) void recoverDownloads();
    });
  } else {
    void recoverDownloads();
  }

  return () => {
    disposed = true;
    offEvent();
    offHydrate?.();
  };
}

const DOWNLOAD_ALL_CONFIRM = 25;

export function downloadAll(tracks: Track[], what: string): void {
  const lib = useLibrary.getState();
  const seen = new Set<string>();
  const fresh = tracks.filter((t) => {
    if (seen.has(t.id) || t.localPath || t.id.startsWith("local:")) return false;
    seen.add(t.id);
    const dl = lib.downloads[t.id];
    const status = dl?.status;
    if (status === "downloading" || status === "queued" || status === "finalizing") return false;
    return !downloadedFileExists(dl);
  });
  const ui = useUI.getState();
  if (!fresh.length) {
    ui.toast(`Everything in ${what} is already downloaded`, "info");
    return;
  }
  const go = (): void => {
    ui.toast(`Downloading ${fresh.length} ${fresh.length === 1 ? "song" : "songs"} from ${what}`, "info");
    for (const t of fresh) void startDownload(t);
  };
  if (fresh.length <= DOWNLOAD_ALL_CONFIRM) return go();
  ui.openDialog({
    title: `Download ${fresh.length} songs?`,
    body: `That's roughly ${Math.max(0.1, Math.round(fresh.length * 0.04 * 10) / 10)} GB. They download two at a time; you can cancel any of them in Downloads.`,
    confirmLabel: "Download all",
    onConfirm: go,
  });
}
