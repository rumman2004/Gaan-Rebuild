/**
 * Cloud Sync & Restore Bridge — ported from SOURCE src/lib/syncRestore.ts + background write hooks.
 * Connects storage/stats writes to sync.noteLocalWrite and rehydrates live Zustand stores after sync:restored.
 */
import { AppState } from "react-native";
import { useLibrary } from "../store/library";
import { useListening } from "../store/listening";
import { useRecents } from "../store/recents";
import { useSettings } from "../store/settings";
import { authenticatedUserId, onAuthChanged, onSessionReady, setAuthForeground, syncDisplayName } from "./auth";
import { invalidateStatsCache } from "./recs/profile";
import * as stats from "./stats";
import { flushAllPendingWrites, onStoreWritten } from "./storage";
import { HISTORY_STORE } from "./stats";
import {
  flushPending,
  noteLocalWrite,
  onSyncRestored,
  syncIfRemoteNewer,
  syncNow,
  syncStatus,
  triggerFocusSync,
} from "./sync";

const LIVE_SYNC_POLL_MS = 15_000;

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
  if (stores.includes(HISTORY_STORE)) invalidateStatsCache();
  for (const name of stores) {
    void STORE_PERSIST[name]?.rehydrate();
  }
}

export function watchSyncRestores(): () => void {
  const offWritten = onStoreWritten((name) => noteLocalWrite(name));
  stats.onStoreWrite(() => noteLocalWrite(HISTORY_STORE));
  const offRestored = onSyncRestored((info) => apply(info.stores ?? [], info.seq ?? 0));
  const runAccountSync = (): void => {
    void syncNow().catch(() => undefined);
    void syncDisplayName().catch(() => undefined);
  };
  const offAuth = onAuthChanged((info) => {
    if (info.mode === "account") runAccountSync();
  });
  const offSessionReady = onSessionReady(() => {
    runAccountSync();
  });
  if (authenticatedUserId()) runAccountSync();

  const t = setTimeout(() => {
    const s = syncStatus();
    if (s.restoreSeq && s.restoreSeq > appliedSeq) {
      apply(s.restoredStores ?? [], s.restoreSeq);
    }
    runAccountSync();
  }, 3000);

  const appStateSub = AppState.addEventListener("change", (next) => {
    if (next === "active") {
      setAuthForeground(true);
      triggerFocusSync();
    } else if (next === "background" || next === "inactive") {
      setAuthForeground(false);
      flushAllPendingWrites();
      void flushPending().catch(() => undefined);
    }
  });

  const liveTimer = setInterval(() => {
    if (AppState.currentState === "active") {
      void syncIfRemoteNewer();
    }
  }, LIVE_SYNC_POLL_MS);

  return () => {
    offWritten();
    offRestored();
    offAuth();
    offSessionReady();
    clearTimeout(t);
    clearInterval(liveTimer);
    appStateSub.remove();
  };
}
