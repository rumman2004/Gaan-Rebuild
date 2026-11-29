/**
 * Playback Event Bus — mobile port of SOURCE src/lib/playEvents.ts + main playback listener.
 * Feeds listening deltas directly to services/stats (one-play threshold rule + 36mo history).
 */
import type { Track } from "../types";
import * as stats from "./stats";

export type PlayEventType = "start" | "pause" | "resume" | "stop" | "progress";

export interface PlayEvent {
  type: PlayEventType;
  track?: Track;
  positionSec: number;
  playedSec: number;
  deltaMs: number;
}

export function emitPlayEvent(
  type: PlayEventType,
  track: Track | null | undefined,
  _positionSec: number,
  _playedSec: number,
  deltaMs = 0
): void {
  try {
    stats.initStats();
    if (type === "start" && track?.id) {
      stats.noteTrackStart(track.id);
    }
    if (track?.id && deltaMs > 0 && deltaMs < 30_000) {
      stats.recordListening(track, deltaMs);
    }
  } catch {
    /* never let telemetry break playback */
  }
}
