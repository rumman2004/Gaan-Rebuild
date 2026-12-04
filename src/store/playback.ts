import { useEffect, useState } from "react";
import { create } from "zustand";
import type { PlaybackDevice, PlaybackLocalState } from "../services/playbackSync/types";
import { isFreshPlaybackDevice, PLAYBACK_PRESENCE_TIMEOUT_MS } from "../services/playbackSync/connectDevices";

export interface PlaybackStore extends PlaybackLocalState {
  deviceName: string | null;
}

const initialState: PlaybackStore = {
  phase: "signed-out",
  deviceId: null,
  instanceId: null,
  devices: [],
  state: null,
  hasLease: false,
  error: null,
  lastErrorCode: null,
  lastHeartbeatMs: null,
  channelState: "idle",
  retryAttempt: 0,
  deviceName: null,
};

export const usePlayback = create<PlaybackStore>(() => initialState);

export function usePlaybackPresence(): PlaybackStore {
  const playback = usePlayback();
  const [, setTick] = useState(0);
  const activeId = playback.state?.activeDeviceId;
  const activeInstance = playback.state?.activeInstanceId;
  const active = playback.devices.find((device) => device.deviceId === activeId && device.instanceId === activeInstance);
  const fresh = Boolean(active && isFreshPlaybackDevice(active, Date.now()));
  useEffect(() => {
    if (!active || !fresh) return;
    const timer = setTimeout(() => setTick((value) => (value + 1) % 100000),
      Math.max(1, active.lastSeenMs + PLAYBACK_PRESENCE_TIMEOUT_MS - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [active?.deviceId, active?.instanceId, active?.lastSeenMs, fresh, active]);
  return playback;
}

export function resetPlaybackStore(): void {
  usePlayback.setState(initialState);
}

export function isRemotePlayback(local: PlaybackLocalState): boolean {
  const activeId = local.state?.activeDeviceId;
  if (!activeId || local.hasLease) return false;
  if (activeId === local.deviceId && local.state?.activeInstanceId === local.instanceId) {
    return false;
  }
  const active = activePlaybackDevice(local);
  return Boolean(active && active.online);
}

export function activePlaybackDevice(local: PlaybackLocalState): PlaybackDevice | null {
  const activeId = local.state?.activeDeviceId;
  if (!activeId) return null;
  const now = Date.now();
  return (
    local.devices.find(
      (d) =>
        d.deviceId === activeId &&
        (!local.state?.activeInstanceId || d.instanceId === local.state.activeInstanceId) &&
        isFreshPlaybackDevice(d, now)
    ) ??
    local.devices.find((d) => d.deviceId === activeId && isFreshPlaybackDevice(d, now)) ??
    null
  );
}

export function remoteDeviceLabel(local: PlaybackLocalState): string | null {
  if (!isRemotePlayback(local)) return null;
  const active = activePlaybackDevice(local);
  if (active?.name) return active.name;
  return local.state?.activeDeviceId === local.deviceId ? "Another session" : "Another device";
}

export function onlinePlaybackDeviceCount(local: PlaybackLocalState): number {
  const now = Date.now();
  return local.devices.filter((d) => isFreshPlaybackDevice(d, now)).length;
}

export function isPlaybackBackendUnavailable(local: PlaybackLocalState): boolean {
  if (local.phase !== "error" || !local.error) return false;
  return (
    local.error === "PLAYBACK_SETUP_REQUIRED" ||
    local.error === "PLAYBACK_INVALID_RESPONSE" ||
    local.error.startsWith("PLAYBACK_RPC_FAILED")
  );
}

export function isPlaybackDisconnected(local: PlaybackLocalState, accountMode: boolean): boolean {
  if (!accountMode) return false;
  if (isPlaybackBackendUnavailable(local)) return false;
  return local.phase === "reconnecting" || local.phase === "error";
}

export function playbackSyncStateLabel(local: PlaybackLocalState): string {
  switch (local.phase) {
    case "connected":
      return "Connected";
    case "reconnecting":
      return "Reconnecting";
    case "connecting":
      return "Connecting";
    case "error":
      return "Failed";
    case "signed-out":
      return "Signed out";
  }
}

export function formatPlaybackHeartbeatTime(ms: number | null | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "Never";
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function playbackStatusSummary(local: PlaybackLocalState): string | null {
  if (local.phase === "reconnecting") {
    return "Offline — reconnecting playback sync…";
  }
  if (local.phase === "error") {
    if (local.error === "PLAYBACK_DEVICE_REVOKED") return "This phone was removed from playback devices";
    if (local.error === "PLAYBACK_INSTANCE_REPLACED") return "Session replaced by another instance";
    if (local.error === "PLAYBACK_SESSION_EXPIRED" || local.error === "PLAYBACK_AUTH_REQUIRED") {
      return "Session expired — sign in again to sync";
    }
    return "Playback sync unavailable";
  }
  return null;
}

