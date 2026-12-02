import type { Track } from "../../types";

export type PlaybackIntent =
  | { type: "play" | "pause" | "resume" | "next" | "previous" }
  | { type: "seek"; positionMs: number }
  | { type: "volume"; value: number }
  | { type: "volume_up" | "volume_down"; step?: number }
  | { type: "mute" | "shuffle"; value: boolean }
  | { type: "repeat"; value: "off" | "all" | "one" }
  | { type: "play_track"; track: Track }
  | { type: "play_queue"; queue: Track[]; index: number; playingFrom?: string | null }
  | { type: "queue_add"; tracks: Track[]; next: boolean }
  | { type: "queue_move"; from: number; to: number; expectedSeq: number }
  | { type: "queue_remove"; index: number; expectedSeq: number }
  | { type: "queue_clear"; expectedSeq: number };

let handler: ((intent: PlaybackIntent) => void) | null = null;
let internalDepth = 0;

export function setPlaybackIntentHandler(next: ((intent: PlaybackIntent) => void) | null): void { handler = next; }
export function isPlaybackInternal(): boolean { return internalDepth > 0; }
export function withPlaybackInternal<T>(fn: () => T): T { internalDepth += 1; try { return fn(); } finally { internalDepth -= 1; } }
export function routePlaybackIntent(intent: PlaybackIntent): boolean {
  if (internalDepth || !handler) return false;
  handler(intent);
  return true;
}
