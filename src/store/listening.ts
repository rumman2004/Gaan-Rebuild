/**
 * Listening Signals Store — ported from SOURCE src/stores/listening.ts.
 * Tracks early skip counts per artist for recommendation penalties & cloud sync.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import type { Track } from "../types";
import { artistKeyOf } from "../utils/taste";

export interface SkipEntry {
  count: number;
  updatedAt: number;
}

export interface ListeningState {
  skips: Record<string, SkipEntry>;
  version: number;
  recordSkip(track: Track): void;
  clearSignals(): void;
}

export const useListening = create<ListeningState>()(
  persist(
    (set, get) => ({
      skips: {},
      version: 0,

      recordSkip(track) {
        if (track.episode) return;
        const key = artistKeyOf(track.artist);
        if (!key || key === "unknown artist") return;
        const prev = get().skips[key];
        set({
          skips: {
            ...get().skips,
            [key]: { count: (prev?.count ?? 0) + 1, updatedAt: Date.now() },
          },
          version: get().version + 1,
        });
      },

      clearSignals() {
        set({ skips: {}, version: get().version + 1 });
      },
    }),
    {
      name: "listening-signals",
      storage: createJSONStorage(() => storage),
    }
  )
);
