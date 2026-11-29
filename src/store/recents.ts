/**
 * Recent Searches Store — ported from SOURCE src/stores/recents.ts.
 * Syncs with Supabase `user_data` using deletion tombstones + case-insensitive dedupe.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import {
  readDeletionSync,
  recordDeletionChanges,
  searchKey,
  type DeletionChange,
  type DeletionSync,
} from "../utils/deletionSync";

const MAX_SEARCHES = 8;

type SearchAction = { kind: "push"; q: string } | { kind: "remove"; q: string } | { kind: "clear" };
let hydrationActions: SearchAction[] | null = null;

function applySearchList(searches: string[], action: SearchAction): { next: string[]; changes: DeletionChange[] } {
  if (action.kind === "clear") {
    return { next: [], changes: [{ kind: "clear", group: "searches" }] };
  }
  const key = searchKey(action.q);
  if (!key) return { next: searches, changes: [] };
  if (action.kind === "remove") {
    const filtered = searches.filter((item) => searchKey(item) !== key);
    return {
      next: filtered,
      changes: [{ kind: "delete", group: "searches", id: action.q }],
    };
  }
  const q = action.q.trim();
  if (!q) return { next: searches, changes: [] };
  const next = [q, ...searches.filter((item) => searchKey(item) !== key)].slice(0, MAX_SEARCHES);
  return { next, changes: [{ kind: "add", group: "searches", id: q }] };
}

export interface RecentsState {
  searches: string[];
  deletionSync: DeletionSync;
  pushSearch(q: string): void;
  removeSearch(q: string): void;
  clearSearches(): void;
}

export const useRecents = create<RecentsState>()(
  persist(
    (set, get) => ({
      searches: [],
      deletionSync: readDeletionSync(null),

      pushSearch(raw) {
        const q = raw.trim();
        if (!q) return;
        const action: SearchAction = { kind: "push", q };
        hydrationActions?.push(action);
        const { next, changes } = applySearchList(get().searches, action);
        const deletionSync = recordDeletionChanges(get(), { searches: next }, changes);
        set({ searches: next, deletionSync });
      },

      removeSearch(q) {
        const action: SearchAction = { kind: "remove", q };
        hydrationActions?.push(action);
        const { next, changes } = applySearchList(get().searches, action);
        const deletionSync = recordDeletionChanges(get(), { searches: next }, changes);
        set({ searches: next, deletionSync });
      },

      clearSearches() {
        const action: SearchAction = { kind: "clear" };
        hydrationActions?.push(action);
        const { next, changes } = applySearchList(get().searches, action);
        const deletionSync = recordDeletionChanges(get(), { searches: next }, changes);
        set({ searches: next, deletionSync });
      },
    }),
    {
      name: "recent-searches",
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => {
        const pending = hydrationActions ?? [];
        hydrationActions = pending;
        return (state) => {
          if (hydrationActions !== pending) return;
          hydrationActions = null;
          if (!state || pending.length === 0) return;
          let replay = state;
          for (const action of pending) {
            const { next, changes } = applySearchList(replay.searches, action);
            replay = {
              ...replay,
              searches: next,
              deletionSync: recordDeletionChanges(replay, { searches: next }, changes),
            };
          }
          useRecents.setState({ searches: replay.searches, deletionSync: replay.deletionSync });
        };
      },
    }
  )
);
