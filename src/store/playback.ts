import { create } from "zustand";
import type { PlaybackDevice, PlaybackLocalState } from "../services/playbackSync/types";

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
  deviceName: null,
};

export const usePlayback = create<PlaybackStore>(() => initialState);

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
  return (
    local.devices.find(
      (d) =>
        d.deviceId === activeId &&
        (!local.state?.activeInstanceId || d.instanceId === local.state.activeInstanceId)
    ) ??
    local.devices.find((d) => d.deviceId === activeId) ??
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
  return local.devices.filter((d) => d.online).length;
}

export function isPlaybackDisconnected(local: PlaybackLocalState, accountMode: boolean): boolean {
  if (!accountMode) return false;
  return local.phase === "reconnecting" || local.phase === "error";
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

