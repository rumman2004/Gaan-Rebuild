/**
 * Sleep Timer Store — mobile port of SOURCE src/lib/sleepTimer.ts.
 * Supports duration timers up to 720m and "End of this song" mode with a 10s smooth fade-out.
 */
import { create } from "zustand";
import { AppState } from "react-native";
import { usePlayer } from "./player";
import { stopHere } from "./room";

export const SLEEP_FADE_MS = 10_000;
export const SLEEP_MAX_MINUTES = 12 * 60;

const nowMs = (): number => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());

export function sleepFadeLevel(remainingMs: number): number {
  return Math.min(1, Math.max(0, remainingMs / SLEEP_FADE_MS));
}

export function formatSleepLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function parseSleepMinutes(input: string): number | null {
  const t = input.trim().toLowerCase();
  const clock = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  if (/^\d{1,4}$/.test(t)) return Number(t);
  const hm = /^(?:(\d{1,2})\s*h)?\s*(?:(\d{1,3})\s*m(?:in)?)?$/.exec(t);
  if (hm && (hm[1] || hm[2])) return Number(hm[1] ?? 0) * 60 + Number(hm[2] ?? 0);
  return null;
}

interface SleepState {
  endsAt: number | null;
  endOfSong: boolean;
  level: number;
  start(minutes: number): void;
  startEndOfSong(): void;
  cancel(): void;
}

let ticker: ReturnType<typeof setInterval> | null = null;
let tickerActive = true;

AppState.addEventListener("change", (next) => {
  tickerActive = next === "active";
});

function stopTicker(): void {
  if (ticker != null) clearInterval(ticker);
  ticker = null;
}

function tick(): void {
  if (!tickerActive) return;
  const s = useSleepTimer.getState();
  let level = 1;
  if (s.endsAt != null) {
    const left = s.endsAt - nowMs();
    if (left <= 0) {
      stopTicker();
      stopHere({ until: "play" }, () => usePlayer.getState().setPlaying(false));
      useSleepTimer.setState({ endsAt: null });
      setTimeout(() => useSleepTimer.setState({ level: 1 }), 500);
      return;
    }
    level = sleepFadeLevel(left);
  } else if (s.endOfSong) {
    const { position, duration } = usePlayer.getState();
    if (duration > 0) level = sleepFadeLevel((duration - position) * 1000);
  }
  if (level !== s.level) useSleepTimer.setState({ level });
}

export const useSleepTimer = create<SleepState>()((set) => ({
  endsAt: null,
  endOfSong: false,
  level: 1,

  start(minutes) {
    const m = Math.min(SLEEP_MAX_MINUTES, Math.max(1, Math.round(minutes)));
    stopTicker();
    set({ endsAt: nowMs() + m * 60_000, endOfSong: false, level: 1 });
    ticker = setInterval(tick, 250);
  },

  startEndOfSong() {
    stopTicker();
    set({ endsAt: null, endOfSong: true, level: 1 });
    ticker = setInterval(tick, 250);
  },

  cancel() {
    stopTicker();
    set({ endsAt: null, endOfSong: false, level: 1 });
  },
}));
