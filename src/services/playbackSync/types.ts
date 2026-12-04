import type { Track } from "../../types";

export type PlaybackAction =
  | "register" | "heartbeat" | "get" | "queue" | "rename" | "claim" | "transfer"
  | "command" | "publish" | "lease" | "stop_ack" | "ack" | "disconnect" | "remove" | "remove_others";

export type PlaybackCommandType =
  | "play" | "pause" | "resume" | "next" | "previous" | "seek" | "volume" | "volume_up"
  | "volume_down" | "mute" | "shuffle" | "repeat" | "play_track" | "play_queue"
  | "queue_add" | "queue_move" | "queue_remove" | "queue_clear";

export interface PlaybackSnapshot {
  queue: Track[];
  index: number;
  positionMs: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  playbackRate: number;
  autoplayCount?: number;
  unshuffled?: string[] | null;
  playingFrom?: string | null;
}

export interface PlaybackState {
  userId: string;
  activeDeviceId: string | null;
  activeInstanceId: string | null;
  ownerEpoch: number;
  seq: number;
  transportEpoch: string;
  topic: string;
  leaseUntilMs: number | null;
  blockedUntilMs: number | null;
  track: Track | null;
  queueRevision: number;
  queueLength: number;
  queuePreview: Track[];
  index: number;
  positionMs: number;
  anchorMs: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  playbackRate: number;
  autoplayCount: number;
  playingFrom: string | null;
  serverMs: number;
}

export interface PlaybackDevice {
  deviceId: string;
  instanceId: string;
  name: string;
  type: "desktop" | "mobile" | "web";
  platform: string;
  appVersion: string;
  lastSeenMs: number;
  online: boolean;
  active: boolean;
  volume: number;
  muted: boolean;
}

export interface PlaybackCommandReceipt {
  commandId: string;
  action: PlaybackAction;
  type: PlaybackCommandType | PlaybackAction;
  sourceDeviceId: string;
  targetDeviceId: string | null;
  targetInstanceId: string | null;
  ownerEpoch: number;
  seq: number;
  status: "pending" | "applied" | "failed" | "superseded";
  errorCode: string | null;
  createdMs: number;
  acknowledgedMs: number | null;
}

export interface PlaybackResponse {
  state: PlaybackState;
  devices: PlaybackDevice[];
  commands: PlaybackCommandReceipt[];
  serverMs: number;
  command?: PlaybackCommandReceipt;
}

export type PlaybackEvent =
  | { event: "state"; payload: PlaybackState }
  | { event: "command"; payload: PlaybackCommandReceipt }
  | { event: "connection"; payload: { phase: "connected" | "reconnecting" | "error"; error: string | null } };

export interface PlaybackQueuePage {
  queueRevision: number;
  offset: number;
  items: Track[];
  unshuffled: string[] | null;
  unshuffledLength: number;
  serverMs: number;
}

export type PlaybackChannelState =
  | "idle"
  | "subscribing"
  | "subscribed"
  | "error"
  | "timed_out"
  | "closed";

export interface PlaybackLocalState {
  phase: "signed-out" | "connecting" | "connected" | "reconnecting" | "error";
  deviceId: string | null;
  instanceId: string | null;
  devices: PlaybackDevice[];
  state: PlaybackState | null;
  hasLease: boolean;
  error: string | null;
  lastErrorCode?: string | null;
  lastHeartbeatMs?: number | null;
  channelState?: PlaybackChannelState;
  retryAttempt?: number;
}

export interface PlaybackRequestTransport {
  request(action: PlaybackAction, payload: Record<string, unknown>, requestId: string): Promise<unknown>;
  onEvent(listener: (event: PlaybackEvent) => void): () => void;
}

export const PLAYBACK_AUDIO_STOP_TIMEOUT_MS = 1500;

export interface PlaybackAudioAdapter {
  snapshot(): PlaybackSnapshot;
  /** Apply authoritative state to local player data; must not resolve remote audio. */
  applyState(state: PlaybackState, audible: boolean, snapshot: PlaybackSnapshot): Promise<void | false> | void | false;
  /**
   * Fence delayed playback immediately. Resolve only after every output is paused
   * and released/muted, so no further audio can be emitted until a fresh applyState.
   * Share overlapping stops. Reject with code PLAYBACK_AUDIO_TIMEOUT if stop is not
   * confirmed within 1500 ms (the lease safety margin, including native dispatch).
   */
  silence(): Promise<void>;
  /** Run after a state/command response has been applied to the active player. */
  publishSnapshot(): PlaybackSnapshot;
}
