/**
 * Playback Event Bus — mobile port of SOURCE src/lib/playEvents.ts + main playback listener.
 * Feeds listening deltas directly to services/stats and per-device recommendation
 * play-outcome logging with client_event_id idempotency.
 */
import type { Track } from "../types";
import * as stats from "./stats";
import { onDiscordPlaybackEvent } from "./discord";

export type PlayEventType = "start" | "pause" | "resume" | "stop" | "progress";

export type PlayOutcome = "completed" | "skipped_early";

export interface PlayEvent {
  type: PlayEventType;
  track?: Track;
  positionSec: number;
  playedSec: number;
  deltaMs: number;
}

export interface PlayOutcomeEvent {
  clientEventId: string;
  trackId: string;
  outcome: PlayOutcome;
  playedSec: number;
  durationSec: number;
  completionRatio: number;
  recordedAt: string;
}

const MAX_SEEN_OUTCOME_IDS = 500;
const seenOutcomeIds = new Set<string>();
const outcomeListeners = new Set<(event: PlayOutcomeEvent) => void>();

export function createClientEventId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    /* ignore */
  }
  return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Classifies a finished listening span for recommendation logging:
 * - ignored (< 5 s) -> null
 * - completed (>= 80% of duration) -> "completed"
 * - skipped_early (< 30 s) -> "skipped_early"
 */
export function classifyPlayOutcome(playedSec: number, durationSec: number): PlayOutcome | null {
  if (!Number.isFinite(playedSec) || playedSec < 5) return null;
  if (Number.isFinite(durationSec) && durationSec > 0 && playedSec / durationSec >= 0.8) {
    return "completed";
  }
  if (playedSec < 30) return "skipped_early";
  return null;
}

export function onPlayOutcome(listener: (event: PlayOutcomeEvent) => void): () => void {
  outcomeListeners.add(listener);
  return () => {
    outcomeListeners.delete(listener);
  };
}

export function resetPlayOutcomeDedupeForTests(): void {
  seenOutcomeIds.clear();
}

export function emitPlayOutcome(
  track: Track | null | undefined,
  playedSec: number,
  clientEventId: string
): PlayOutcomeEvent | null {
  if (!track || !clientEventId) return null;
  const outcome = classifyPlayOutcome(playedSec, track.duration);
  if (!outcome) return null;
  if (seenOutcomeIds.has(clientEventId)) return null;
  seenOutcomeIds.add(clientEventId);
  if (seenOutcomeIds.size > MAX_SEEN_OUTCOME_IDS) {
    const oldest = seenOutcomeIds.values().next().value;
    if (oldest !== undefined) seenOutcomeIds.delete(oldest);
  }
  const durationSec = Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0;
  const completionRatio = durationSec > 0 ? Math.min(1, playedSec / durationSec) : 0;
  const event: PlayOutcomeEvent = {
    clientEventId,
    trackId: track.id,
    outcome,
    playedSec,
    durationSec,
    completionRatio,
    recordedAt: new Date().toISOString(),
  };
  for (const listener of outcomeListeners) {
    try {
      listener(event);
    } catch {
      /* never let telemetry listeners break playback */
    }
  }
  return event;
}

export function emitPlayEvent(
  type: PlayEventType,
  track: Track | null | undefined,
  _positionSec: number,
  _playedSec: number,
  deltaMs = 0
): void {
  try {
    onDiscordPlaybackEvent(type, track, _positionSec);
    stats.initStats();
    if (type === "start" && track?.id) {
      stats.flushSync();
      stats.noteTrackStart(track.id);
    }
    if (track?.id && !track.episode && deltaMs > 0 && deltaMs < 30_000) {
      stats.recordListening(track, deltaMs);
    }
    if (type === "stop" || type === "pause") {
      stats.flushSync();
    }
  } catch {
    /* never let telemetry break playback */
  }
}
