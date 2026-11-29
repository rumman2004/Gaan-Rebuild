/**
 * Home Engagement Store — ported from SOURCE src/stores/homeEngagement.ts.
 * Tracks row taps (so frequently used Home shelves rise) and "Not interested" hides.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import type { Track } from "../types";
import { artistKeyOf, DAY_MS, fade } from "../utils/taste";

const TAP_HALF_LIFE_MS = 10 * DAY_MS;
const HIDE_TTL_MS = 30 * DAY_MS;

export interface TapEntry {
  n: number;
  at: number;
}

export function tapsNow(taps: Readonly<Record<string, TapEntry>>, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(taps)) {
    const score = v.n * fade(now - v.at, TAP_HALF_LIFE_MS);
    if (score >= 0.05) out[k] = score;
  }
  return out;
}

export function hiddenNow(hiddenTracks: Readonly<Record<string, number>>, now: number): Set<string> {
  const out = new Set<string>();
  for (const [id, at] of Object.entries(hiddenTracks)) {
    if (now - at < HIDE_TTL_MS) out.add(id);
  }
  return out;
}

export interface HomeEngagementState {
  taps: Record<string, TapEntry>;
  hiddenTracks: Record<string, number>;
  hiddenArtists: Record<string, { n: number; at: number }>;
  hiddenVersion: number;
  tap(kind: string): void;
  notInterested(track: Track): void;
  clear(): void;
}

export const useHomeEngagement = create<HomeEngagementState>()(
  persist(
    (set, get) => ({
      taps: {},
      hiddenTracks: {},
      hiddenArtists: {},
      hiddenVersion: 0,

      tap(kind) {
        if (!kind) return;
        const now = Date.now();
        const prev = get().taps[kind];
        const decayed = prev ? prev.n * fade(now - prev.at, TAP_HALF_LIFE_MS) : 0;
        set({
          taps: { ...get().taps, [kind]: { n: decayed + 1, at: now } },
        });
      },

      notInterested(track) {
        const now = Date.now();
        const key = artistKeyOf(track.artist);
        const hiddenTracks = { ...get().hiddenTracks, [track.id]: now };
        const hiddenArtists = { ...get().hiddenArtists };
        if (key && key !== "unknown artist") {
          const prev = hiddenArtists[key];
          const decayed = prev ? prev.n * fade(now - prev.at, 30 * DAY_MS) : 0;
          hiddenArtists[key] = { n: decayed + 1, at: now };
        }
        set({
          hiddenTracks,
          hiddenArtists,
          hiddenVersion: get().hiddenVersion + 1,
        });
      },

      clear() {
        set({ taps: {}, hiddenTracks: {}, hiddenArtists: {}, hiddenVersion: get().hiddenVersion + 1 });
      },
    }),
    {
      name: "home-engagement",
      storage: createJSONStorage(() => storage),
    }
  )
);
