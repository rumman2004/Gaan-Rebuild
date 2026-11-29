/**
 * Per-Song Lyrics Timing Offset Store — ported from SOURCE src/lib/lyricsOffset.ts.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import { useSettings } from "./settings";

export const LYRICS_NUDGE_STEP = 0.25;
const NUDGE_LIMIT_SEC = 10;
const NUDGE_KEEP = 500;

export function nextNudges(nudges: Record<string, number>, id: string, delta: number): Record<string, number> {
  const value =
    Math.round(Math.min(NUDGE_LIMIT_SEC, Math.max(-NUDGE_LIMIT_SEC, (nudges[id] ?? 0) + delta)) * 100) / 100;
  const rest = Object.entries(nudges).filter(([key]) => key !== id);
  const kept = value === 0 ? rest : [...rest, [id, value] as [string, number]];
  return Object.fromEntries(kept.slice(-NUDGE_KEEP));
}

export function describeLyricsShift(seconds: number): string {
  if (!seconds) return "In sync";
  return `${Math.round(Math.abs(seconds) * 100) / 100} s ${seconds > 0 ? "later" : "earlier"}`;
}

interface LyricsNudgeState {
  nudges: Record<string, number>;
  nudge(id: string, delta: number): void;
  resetNudge(id: string): void;
}

export const useLyricsNudge = create<LyricsNudgeState>()(
  persist(
    (set, get) => ({
      nudges: {},
      nudge: (id, delta) => set({ nudges: nextNudges(get().nudges, id, delta) }),
      resetNudge: (id) => set({ nudges: nextNudges(get().nudges, id, -(get().nudges[id] ?? 0)) }),
    }),
    { name: "lyrics-nudges", storage: createJSONStorage(() => storage) }
  )
);

export function useLyricsOffset(id: string | null | undefined): number {
  const nudge = useLyricsNudge((s) => s.nudges[id ?? ""] ?? 0);
  const device = useSettings((s) => s.lyricsOffset);
  return nudge + device;
}
