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
  return activeId !== local.deviceId || local.state?.activeInstanceId !== local.instanceId;
}

export function activePlaybackDevice(local: PlaybackLocalState): PlaybackDevice | null {
  const activeId = local.state?.activeDeviceId;
  if (!activeId) return null;
  return local.devices.find((d) => d.deviceId === activeId) ?? null;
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
