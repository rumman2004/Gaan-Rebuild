import { useEffect, useRef, useState } from "react";
import { usePlayer } from "../../store/player";
import { isRemotePlayback, usePlaybackPresence } from "../../store/playback";
import { positionAt } from "./math";
import type { PlaybackState } from "./types";

const REMOTE_TICK_MS = 250;

export function projectedRemotePositionSec(
  state: Pick<PlaybackState, "positionMs" | "anchorMs" | "playing" | "playbackRate" | "serverMs" | "track">,
  receivedAtMs: number,
  nowMs = Date.now(),
  durationFallbackSec = 0
): number {
  const durationSec = Math.max(state.track?.duration ?? 0, durationFallbackSec);
  const durationMs = durationSec > 0 ? durationSec * 1000 : 86400000;
  const elapsedSinceResponse = Math.max(0, nowMs - receivedAtMs);
  const serverNowMs = state.serverMs + elapsedSinceResponse;
  return positionAt(state, serverNowMs, durationMs) / 1000;
}

export function useDisplayedPlaybackPosition(): number {
  const localPosition = usePlayer((s) => s.position);
  const localDuration = usePlayer((s) => s.duration);
  const playback = usePlaybackPresence();
  const remote = isRemotePlayback(playback);
  const remoteState = playback.state;

  const anchorRef = useRef<{ key: string; receivedAt: number }>({
    key: "",
    receivedAt: Date.now(),
  });
  const key = remoteState
    ? `${remoteState.ownerEpoch}:${remoteState.seq}:${remoteState.positionMs}:${remoteState.anchorMs}:${remoteState.serverMs}:${remoteState.playing}:${remoteState.playbackRate}`
    : "";

  if (key && anchorRef.current.key !== key) {
    anchorRef.current = { key, receivedAt: Date.now() };
  }

  const [, setTick] = useState(0);
  const shouldTick = Boolean(
    remote &&
      remoteState?.playing &&
      playback.phase === "connected"
  );

  useEffect(() => {
    if (!shouldTick) return;
    const timer = setInterval(() => {
      setTick((n) => (n + 1) % 100000);
    }, REMOTE_TICK_MS);
    return () => clearInterval(timer);
  }, [shouldTick]);

  if (!remote || !remoteState) {
    return localPosition;
  }

  const frozenNow =
    playback.phase === "connected" ? Date.now() : anchorRef.current.receivedAt;
  return projectedRemotePositionSec(
    remoteState,
    anchorRef.current.receivedAt,
    frozenNow,
    localDuration
  );
}
