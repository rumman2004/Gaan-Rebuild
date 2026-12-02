import type { Track } from "../src/types";
import type { PlaybackClock } from "../src/services/playbackSync/service";
import type { MobilePlaybackTransport } from "../src/services/playbackSync/transport";
import type { PlaybackAction, PlaybackAudioAdapter, PlaybackCommandReceipt, PlaybackEvent, PlaybackResponse, PlaybackSnapshot, PlaybackState } from "../src/services/playbackSync/types";

export const USER = "10000000-0000-4000-8000-000000000001";
export const DEVICE = "20000000-0000-4000-8000-000000000001";
export const OTHER = "20000000-0000-4000-8000-000000000002";
export const INSTANCE = "30000000-0000-4000-8000-000000000001";
export const OTHER_INSTANCE = "30000000-0000-4000-8000-000000000002";
export const COMMAND = "40000000-0000-4000-8000-000000000001";
export const EPOCH = "50000000-0000-4000-8000-000000000001";
export const TRACK: Track = { id: "abcdefghijk", title: "Offline transport test", artist: "Test artist", duration: 180, thumb: "" };

export const testClock: PlaybackClock = {
  now: () => Date.now(), schedule: (callback, delay) => setTimeout(callback, delay), cancel: (timer) => clearTimeout(timer),
};

export function snapshot(overrides: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot {
  return { queue: [TRACK], index: 0, positionMs: 12000, playing: false, volume: 0.7, muted: false, shuffle: false,
    repeat: "off", playbackRate: 1, autoplayCount: 0, unshuffled: null, playingFrom: null, ...overrides };
}

export function state(overrides: Partial<PlaybackState> = {}): PlaybackState {
  return { userId: USER, activeDeviceId: OTHER, activeInstanceId: OTHER_INSTANCE, ownerEpoch: 1, seq: 1,
    transportEpoch: EPOCH, topic: `playback:${USER}:${EPOCH}`, leaseUntilMs: null, blockedUntilMs: null,
    track: TRACK, queueRevision: 1, queueLength: 1, queuePreview: [], index: 0, positionMs: 12000,
    anchorMs: Date.now(), playing: false, volume: 0.7, muted: false, shuffle: false, repeat: "off", playbackRate: 1,
    autoplayCount: 0, playingFrom: null, serverMs: Date.now(), ...overrides };
}

export function receipt(overrides: Partial<PlaybackCommandReceipt> = {}): PlaybackCommandReceipt {
  return { commandId: COMMAND, action: "command", type: "pause", sourceDeviceId: OTHER, targetDeviceId: DEVICE,
    targetInstanceId: INSTANCE, ownerEpoch: 1, seq: 1, status: "pending", errorCode: null,
    createdMs: Date.now(), acknowledgedMs: null, ...overrides };
}

export function response(playback = state()): PlaybackResponse {
  return { state: playback, devices: [
    { deviceId: DEVICE, instanceId: INSTANCE, name: "This phone", type: "mobile", platform: "android", appVersion: "1.1.2",
      lastSeenMs: Date.now(), online: true, active: playback.activeDeviceId === DEVICE, volume: 0.7, muted: false },
    { deviceId: OTHER, instanceId: OTHER_INSTANCE, name: "Computer", type: "desktop", platform: "windows", appVersion: "1.1.2",
      lastSeenMs: Date.now(), online: true, active: playback.activeDeviceId === OTHER, volume: 0.7, muted: false },
  ], commands: [], serverMs: Date.now() };
}

export function audioAdapter() {
  return {
    snapshot: jest.fn(() => snapshot()),
    publishSnapshot: jest.fn(() => snapshot()),
    applyState: jest.fn<ReturnType<PlaybackAudioAdapter["applyState"]>, Parameters<PlaybackAudioAdapter["applyState"]>>(() => undefined),
    silence: jest.fn(async () => {}),
  } satisfies PlaybackAudioAdapter;
}

export class SimulatedPlaybackTransport implements MobilePlaybackTransport {
  value = response();
  queue = [TRACK];
  fail: string | null = null;
  calls: { action: PlaybackAction; payload: Record<string, unknown>; requestId: string }[] = [];
  listeners = new Set<(event: PlaybackEvent) => void>();
  subscribeTopic = jest.fn(async (_topic: string) => {});
  reauthenticate = jest.fn(async (_accessToken: string) => {});
  close = jest.fn(async () => { this.listeners.clear(); });

  async request(action: PlaybackAction, payload: Record<string, unknown>, requestId: string): Promise<unknown> {
    this.calls.push({ action, payload, requestId });
    if (this.fail) throw new Error(this.fail);
    if (action === "queue") return { queueRevision: this.value.state.queueRevision, offset: payload.offset,
      items: this.queue.slice(Number(payload.offset), Number(payload.offset) + Number(payload.limit)),
      unshuffled: null, unshuffledLength: 0, serverMs: Date.now() };
    if (action === "lease") this.value = { ...this.value, state: { ...this.value.state, leaseUntilMs: Date.now() + 12000 } };
    if (action === "ack") {
      const applied = receipt({ ...this.value.commands.find((item) => item.commandId === payload.commandId),
        status: payload.status === "failed" ? "failed" : "applied", errorCode: typeof payload.errorCode === "string" ? payload.errorCode : null,
        acknowledgedMs: Date.now() });
      return { ...this.value, command: applied, commands: [] };
    }
    return { ...this.value, state: { ...this.value.state, serverMs: Date.now() }, serverMs: Date.now() };
  }

  onEvent(listener: (event: PlaybackEvent) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  emit(event: PlaybackEvent): void { for (const listener of this.listeners) listener(event); }
  invalidate(error: string): void {
    this.emit({ event: "connection", payload: { phase: error === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error", error } });
  }
}
