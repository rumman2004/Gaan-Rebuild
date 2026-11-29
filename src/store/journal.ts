/**
 * Listening Journal Store — ported from SOURCE src/stores/journal.ts.
 * Records outcomes ("done" | "part" | "skip") on track switch to drive Home's "lately" signal,
 * Heavy Rotation, back-to-back artist clustering, and Replay fallbacks.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import type { Track } from "../types";
import { outcomeOf, type JournalEntry } from "../utils/taste";

const MAX_JOURNAL = 600;

export interface JournalState {
  entries: JournalEntry[];
  record(track: Track, heardSec: number, at?: number): void;
  clear(): void;
}

export const useJournal = create<JournalState>()(
  persist(
    (set, get) => ({
      entries: [],

      record(track, heardSec, at = Date.now()) {
        if (track.episode) return;
        const out = outcomeOf(heardSec, track.duration);
        if (!out) return;
        const entry: JournalEntry = {
          track,
          at,
          heard: Math.round(heardSec * 10) / 10,
          out,
        };
        set({ entries: [...get().entries, entry].slice(-MAX_JOURNAL) });
      },

      clear() {
        set({ entries: [] });
      },
    }),
    {
      name: "listening-journal",
      storage: createJSONStorage(() => storage),
    }
  )
);
