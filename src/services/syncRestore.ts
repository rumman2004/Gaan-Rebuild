/**
 * Cloud Sync & Restore Bridge — ported from SOURCE src/lib/syncRestore.ts + background write hooks.
 * Connects storage/stats writes to sync.noteLocalWrite and rehydrates live Zustand stores after sync:restored.
 */
import { useLibrary } from "../store/library";
import { useListening } from "../store/listening";
import { useRecents } from "../store/recents";
import { useSettings } from "../store/settings";
import { onAuthChanged, syncDisplayName } from "./auth";
import { invalidateStatsCache } from "./recs/profile";
import * as stats from "./stats";
import { onStoreWritten } from "./storage";
import { HISTORY_STORE } from "./stats";
import { noteLocalWrite, onSyncRestored, syncNow, syncStatus } from "./sync";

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
  const offAuth = onAuthChanged((info) => {
    if (info.mode === "account") {
      void syncNow().catch(() => undefined);
      void syncDisplayName().catch(() => undefined);
    }
  });

  const t = setTimeout(() => {
    const s = syncStatus();
    if (s.restoreSeq && s.restoreSeq > appliedSeq) {
      apply(s.restoredStores ?? [], s.restoreSeq);
    }
    void syncNow().catch(() => undefined);
    void syncDisplayName().catch(() => undefined);
  }, 3000);

  return () => {
    offWritten();
    offRestored();
    offAuth();
    clearTimeout(t);
  };
}
