/**
 * Recent Search Items Store — ported from SOURCE src/stores/recentItems.ts.
 * Tracks recently opened/played songs, albums, artists, and playlists in Search.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import type { BrowseItem, Track } from "../types";

export type RecentItem =
  | { kind: "track"; key: string; track: Track }
  | { kind: "browse"; key: string; item: BrowseItem };

const MAX_ITEMS = 8;

export interface RecentItemsState {
  items: RecentItem[];
  pushTrack(track: Track): void;
  pushBrowse(item: BrowseItem): void;
  removeItem(key: string): void;
  clearItems(): void;
}

export const useRecentItems = create<RecentItemsState>()(
  persist(
    (set, get) => ({
      items: [],

      pushTrack(track) {
        const key = `track:${track.id}`;
        const entry: RecentItem = { kind: "track", key, track };
        const next: RecentItem[] = [entry, ...get().items.filter((i) => i.key !== key)].slice(0, MAX_ITEMS);
        set({ items: next });
      },

      pushBrowse(item) {
        const key = `browse:${item.browseId}`;
        const entry: RecentItem = { kind: "browse", key, item };
        const next: RecentItem[] = [entry, ...get().items.filter((i) => i.key !== key)].slice(0, MAX_ITEMS);
        set({ items: next });
      },

      removeItem(key) {
        set({ items: get().items.filter((i) => i.key !== key) });
      },

      clearItems() {
        set({ items: [] });
      },
    }),
    {
      name: "recent-items",
      storage: createJSONStorage(() => storage),
    }
  )
);
