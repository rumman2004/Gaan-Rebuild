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

export function getDownload(id: string): DownloadItem | undefined {
  return useLibrary.getState().downloads[id];
}

export function isDownloaded(id: string): boolean {
  return useLibrary.getState().downloads[id]?.status === "done";
}

export async function startDownload(track: Track, dirOverride?: string): Promise<void> {
  const lib = useLibrary.getState();
  const existing = lib.downloads[track.id];
  if (existing?.status === "downloading" || existing?.status === "queued") return;
  if (existing?.status === "done") {
    useUI.getState().toast("Already downloaded — see Downloads", "info");
    return;
  }

  // If the download service already has this track as completed, sync the
  // library store without re-downloading (idempotent across app restart).
  const svcSnapshot = dlSvc.queueSnapshot();
  const svcRow = svcSnapshot.find((r) => r.id === track.id);
  if (svcRow?.phase === "completed") {
    lib.setDownload(track.id, {
      track,
      path: existing?.path ?? null,
      status: "done",
      progress: 1,
      downloaded: svcRow.downloaded ?? 0,
      total: svcRow.total ?? 0,
    });
    return;
  }

  lib.setDownload(track.id, {
    track,
    path: existing?.path ?? null,
    status: "queued",
    progress: 0,
    downloaded: 0,
    total: 0,
  });

  try {
    const s = useSettings.getState();
    const dir = dirOverride ?? s.downloadDir ?? undefined;
    dlSvc.enqueueDownload(track, dir, DOWNLOAD_MAX_KBPS[s.downloadQuality], s.exportDownloads);
  } catch (err) {
    useLibrary.getState().patchDownload(track.id, { status: "failed", progress: 0 });
    useUI.getState().toast(`Download failed: ${err instanceof Error ? err.message : "unknown error"}`, "error");
  }
}

/**
 * Recover downloads on app start: resume any partial files still on disk and
 * clean up orphaned partials whose track is no longer in the queue.
 */
export function recoverDownloads(): void {
  const snapshot = dlSvc.queueSnapshot();
  const live = new Set(snapshot.map((r) => r.id));
  for (const [id, data] of dlSvc.allResumeData()) {
    if (!live.has(id)) {
      // Orphaned partial file — clean it up.
      try {
        const f = new File(data.partUri);
        if (f.exists) f.delete();
      } catch {
        /* ignore */
      }
      dlSvc.clearResumeData(id);
    }
  }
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
    const live = snapshot.map((row) => row.id).filter(Boolean);
    const lib = useLibrary.getState();
    for (const id of staleDownloadIds(lib.downloads, live)) {
      lib.patchDownload(id, { status: "failed", progress: 0 });
    }
  } catch {
    /* ignore */
  }
}

export function listenForDownloadProgress(): () => void {
  reconcileStaleDownloads();
  const applyProgress = (id: string, downloaded: number, total: number): void => {
    useLibrary.getState().patchDownload(id, {
      status: "downloading",
      progress: total > 0 ? Math.min(1, downloaded / total) : 0,
      downloaded,
      total,
    });
  };
  const buffer = createProgressBuffer(applyProgress, 500);
  const offEvent = dlSvc.addDownloadListener((e) => {
    const lib = useLibrary.getState();
    if (e.type === "start") {
      buffer.flush(e.id);
      applyProgress(e.id, 0, 0);
    } else if (e.type === "progress") {
      buffer.push(e.id, e.downloaded ?? 0, e.total ?? 0);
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
      });
      const busy = Object.values(useLibrary.getState().downloads).some(
        (d) => d.status === "queued" || d.status === "downloading" || d.status === "finalizing"
      );
      if (!busy) useUI.getState().toast("Downloads finished", "success");
    } else if (e.type === "failed") {
      buffer.flush(e.id);
      lib.patchDownload(e.id, { status: "failed", progress: 0 });
      useUI.getState().toast(`Download failed: ${e.reason ?? "unknown error"}`, "error");
    } else if (e.type === "cancelled") {
      buffer.flush(e.id);
      lib.removeDownload(e.id);
    }
  });
  return offEvent;
}

const DOWNLOAD_ALL_CONFIRM = 25;

export function downloadAll(tracks: Track[], what: string): void {
  const lib = useLibrary.getState();
  const seen = new Set<string>();
  const fresh = tracks.filter((t) => {
    if (seen.has(t.id) || t.localPath || t.id.startsWith("local:")) return false;
    seen.add(t.id);
    const status = lib.downloads[t.id]?.status;
    return status !== "done" && status !== "downloading" && status !== "queued";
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
