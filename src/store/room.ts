/**
 * Listen-Together Room Store — ported from SOURCE src/stores/room.ts.
 * Tracks room membership view, busy flag, and device-local stop overrides.
 */
import { create } from "zustand";
import type { RoomView } from "../types";

export type LocalStop = { until: "play" } | { until: "next song"; song: string };

let localStopReason: LocalStop | null = null;

interface RoomStoreState {
  view: RoomView;
  busy: boolean;
}

export const useRoom = create<RoomStoreState>(() => ({
  view: { state: null, me: null, offsetMs: 0 },
  busy: false,
}));

export function inRoom(): boolean {
  return useRoom.getState().view.state !== null;
}

export function stoppingHere(): LocalStop | null {
  return localStopReason;
}

export function stopHere(reason: LocalStop, pauseLocal: () => void): void {
  if (!inRoom()) {
    pauseLocal();
    return;
  }
  localStopReason = reason;
  try {
    pauseLocal();
  } finally {
    localStopReason = null;
  }
}
