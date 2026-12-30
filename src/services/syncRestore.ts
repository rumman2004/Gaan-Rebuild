/**
 * Cloud Sync & Restore Bridge — ported from SOURCE src/lib/syncRestore.ts + background write hooks.
 * Connects storage/stats writes to sync.noteLocalWrite, rehydrates live Zustand stores after
 * sync:restored, drives Realtime sync lifecycle on foreground/auth, and bumps stats/library
 * revision counters so Streak, Replay, and Home update live.
 */
import { AppState } from "react-native";
import { useLibrary } from "../store/library";
import { useListening } from "../store/listening";
import { useRecents } from "../store/recents";
import { useSettings } from "../store/settings";
import { useSyncRevision } from "../store/syncRevision";
import {
  authenticatedUserId,
  onAuthChanged,
  onAuthTokenEvent,
  onSessionReady,
  setAuthForeground,
  syncDisplayName,
} from "./auth";

export { useSyncRevision };
import { invalidateStatsCache } from "./recs/profile";
import * as stats from "./stats";
import { flushAllPendingWrites, onStoreWritten } from "./storage";
import { HISTORY_STORE } from "./stats";
import {
  STATS_BACKGROUND_DEBOUNCE_MS,
  flushPending,
  noteLocalWrite,
  onSyncRestored,
  refreshRealtimeAuth,
  startRealtimeSync,
  stopRealtimeSync,
  syncIfRemoteNewer,
  syncNow,
  syncStatus,
  triggerFocusSync,
} from "./sync";

const LIVE_SYNC_POLL_MS = 30_000;

const STORE_PERSIST: Record<string, { rehydrate: () => void | Promise<void> }> = {
  library: useLibrary.persist,
  settings: useSettings.persist,
  "recent-searches": useRecents.persist,
  "listening-signals": useListening.persist,
};

let appliedSeq = 0;

function apply(stores: string[], seq: number): void {
  if (seq <= appliedSeq) return;
  appliedSeq = seq;
  if (stores.includes(HISTORY_STORE)) {
    invalidateStatsCache();
    useSyncRevision.getState().bumpStats();
  }
  for (const name of stores) {
    void STORE_PERSIST[name]?.rehydrate();
  }
  if (stores.includes("library")) {
    useSyncRevision.getState().bumpLibrary();
  }
}

const isAppActive = (): boolean =>
  AppState.currentState !== "background" && AppState.currentState !== "inactive";

export function watchSyncRestores(): () => void {
  const offWritten = onStoreWritten((name) => noteLocalWrite(name));
  stats.onStoreWrite((reason) => {
    noteLocalWrite(HISTORY_STORE, reason === "explicit" ? undefined : STATS_BACKGROUND_DEBOUNCE_MS);
    if (reason === "explicit") {
      useSyncRevision.getState().bumpStats();
    }
  });
  const offRestored = onSyncRestored((info) => apply(info.stores ?? [], info.seq ?? 0));
  const runAccountSync = (): void => {
    void syncNow().catch(() => undefined);
    void syncDisplayName().catch(() => undefined);
    if (isAppActive()) {
      void startRealtimeSync?.();
    }
  };
  const offAuth = onAuthChanged((info) => {
    if (info.mode === "account") runAccountSync();
    else void stopRealtimeSync?.();
  });
  const offSessionReady = onSessionReady(() => {
    runAccountSync();
  });
  const offToken = onAuthTokenEvent?.((event, session) => {
    if (event === "TOKEN_REFRESHED") {
      void refreshRealtimeAuth?.(session?.access_token ?? null);
    } else if (event === "SIGNED_IN") {
      if (isAppActive()) void startRealtimeSync?.();
    } else if (event === "SIGNED_OUT") {
      void stopRealtimeSync?.();
    }
  });
  if (authenticatedUserId()) runAccountSync();

  const t = setTimeout(() => {
    const s = syncStatus();
    if (s.restoreSeq && s.restoreSeq > appliedSeq) {
      apply(s.restoredStores ?? [], s.restoreSeq);
    }
    runAccountSync();
  }, 3000);

  let liveTimer: ReturnType<typeof setInterval> | null = null;
  const startPolling = (): void => {
    if (liveTimer) return;
    liveTimer = setInterval(() => {
      if (isAppActive()) {
        void syncIfRemoteNewer();
      }
    }, LIVE_SYNC_POLL_MS);
  };
  const stopPolling = (): void => {
    if (!liveTimer) return;
    clearInterval(liveTimer);
    liveTimer = null;
  };
  if (isAppActive()) startPolling();

  const appStateSub = AppState.addEventListener("change", (next) => {
    if (next === "active") {
      setAuthForeground(true);
      startPolling();
      void startRealtimeSync?.();
      triggerFocusSync();
    } else if (next === "background" || next === "inactive") {
      setAuthForeground(false);
      stopPolling();
      void stopRealtimeSync?.();
      flushAllPendingWrites();
      void flushPending().catch(() => undefined);
    }
  });

  return () => {
    offWritten();
    offRestored();
    offAuth();
    offSessionReady();
    offToken?.();
    clearTimeout(t);
    stopPolling();
    void stopRealtimeSync?.();
    appStateSub.remove();
  };
}
