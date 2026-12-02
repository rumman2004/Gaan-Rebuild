import type { PlaybackState } from "./types";

export interface ClockSample { sentAt: number; receivedAt: number; serverMs: number }

/** The shortest request gives the least asymmetric estimate of server time. */
export function clockOffset(samples: readonly ClockSample[]): number | null {
  let best: ClockSample | null = null;
  for (const sample of samples) {
    if (!Number.isFinite(sample.sentAt) || sample.receivedAt < sample.sentAt || !Number.isFinite(sample.serverMs)) continue;
    if (!best || sample.receivedAt - sample.sentAt < best.receivedAt - best.sentAt) best = sample;
  }
  return best ? Math.round(best.serverMs - (best.sentAt + best.receivedAt) / 2) : null;
}

export function positionAt(state: Pick<PlaybackState, "positionMs" | "anchorMs" | "playing" | "playbackRate">, serverNowMs: number, durationMs = 86400000): number {
  const elapsed = state.playing ? Math.max(0, serverNowMs - state.anchorMs) * state.playbackRate : 0;
  return Math.min(durationMs, Math.max(0, state.positionMs + elapsed));
}

export function leaseUsable(state: Pick<PlaybackState, "leaseUntilMs" | "blockedUntilMs">, nowMs: number, safetyMs = 1500): boolean {
  return state.leaseUntilMs !== null && state.leaseUntilMs - safetyMs > nowMs &&
    (state.blockedUntilMs === null || state.blockedUntilMs <= nowMs);
}

export function isNewerSequence(next: Pick<PlaybackState, "ownerEpoch" | "seq">, current: Pick<PlaybackState, "ownerEpoch" | "seq"> | null): boolean {
  return current === null || next.ownerEpoch > current.ownerEpoch || (next.ownerEpoch === current.ownerEpoch && next.seq > current.seq);
}
