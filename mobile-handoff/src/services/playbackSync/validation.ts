import type { Track } from "../../types";
import type { PlaybackAction, PlaybackCommandReceipt, PlaybackDevice, PlaybackQueuePage, PlaybackResponse, PlaybackState, PlaybackSnapshot } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YOUTUBE = /^[A-Za-z0-9_-]{11}$/;
const LOCAL = /^local:[0-9a-f]{16}$/i;
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const finite = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

export function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function validAction(v: unknown): v is PlaybackAction {
  return v === "register" || v === "heartbeat" || v === "get" || v === "queue" || v === "rename" ||
    v === "claim" || v === "transfer" || v === "command" || v === "publish" || v === "lease" ||
    v === "stop_ack" || v === "ack" || v === "disconnect" || v === "remove" || v === "remove_others";
}

function validCommandType(v: unknown): boolean {
  return v === "play" || v === "pause" || v === "resume" || v === "next" || v === "previous" ||
    v === "seek" || v === "volume" || v === "volume_up" || v === "volume_down" || v === "mute" ||
    v === "shuffle" || v === "repeat" || v === "play_track" || v === "play_queue" || v === "queue_add" ||
    v === "queue_move" || v === "queue_remove" || v === "queue_clear";
}

export function validTrack(v: unknown): v is Track {
  if (!object(v) || !text(v.id, 100) || (!YOUTUBE.test(v.id) && !LOCAL.test(v.id)) ||
      !text(v.title, 300) || v.title.length === 0 || !text(v.artist, 300) ||
      !finite(v.duration, 0, 86400) || !text(v.thumb, 2048) ||
      (v.thumb !== "" && !/^https:\/\/[^/\s]+/.test(v.thumb)) || "localPath" in v) return false;
  if (LOCAL.test(v.id) && (!text(v.originDeviceId, 64) || !UUID.test(v.originDeviceId))) return false;
  for (const key of ["artistId", "album", "albumId", "artistImage"]) if (key in v && !text(v[key], 2048)) return false;
  return (!("explicit" in v) || typeof v.explicit === "boolean") && (!(("episode" in v)) || typeof v.episode === "boolean");
}

export function validSnapshot(v: unknown): v is PlaybackSnapshot {
  if (!object(v) || !Array.isArray(v.queue) || v.queue.length > 5000 || !v.queue.every(validTrack) ||
      !finite(v.index, 0, Math.max(0, v.queue.length - 1)) ||
      (v.queue.length === 0 && v.index !== 0) || !finite(v.positionMs, 0, 86400000) ||
      typeof v.playing !== "boolean" || !finite(v.volume, 0, 1) || typeof v.muted !== "boolean" ||
      typeof v.shuffle !== "boolean" || (v.repeat !== "off" && v.repeat !== "all" && v.repeat !== "one") ||
      !finite(v.playbackRate, 0.5, 2)) return false;
  if (v.autoplayCount !== undefined && !finite(v.autoplayCount, 0, Math.max(0, v.queue.length - v.index - 1))) return false;
  if (v.unshuffled !== undefined && v.unshuffled !== null && (!Array.isArray(v.unshuffled) || v.unshuffled.some((id) => typeof id !== "string"))) return false;
  return v.playingFrom === undefined || v.playingFrom === null || (text(v.playingFrom, 200) && /^[A-Za-z0-9_:-]+$/.test(v.playingFrom));
}

export function validState(v: unknown): v is PlaybackState {
  if (!object(v) || !UUID.test(String(v.userId)) || (v.activeDeviceId !== null && !UUID.test(String(v.activeDeviceId))) ||
      (v.activeInstanceId !== null && !UUID.test(String(v.activeInstanceId))) || !finite(v.ownerEpoch, 0, Number.MAX_SAFE_INTEGER) ||
      !finite(v.seq, 0, Number.MAX_SAFE_INTEGER) || !UUID.test(String(v.transportEpoch)) || !text(v.topic, 200) ||
      (v.leaseUntilMs !== null && !finite(v.leaseUntilMs, 0, Number.MAX_SAFE_INTEGER)) ||
      (v.blockedUntilMs !== null && !finite(v.blockedUntilMs, 0, Number.MAX_SAFE_INTEGER)) ||
      (v.track !== null && !validTrack(v.track)) || !finite(v.queueRevision, 0, Number.MAX_SAFE_INTEGER) ||
      !finite(v.queueLength, 0, 5000) || !Array.isArray(v.queuePreview) || !v.queuePreview.every(validTrack) ||
      !finite(v.index, 0, 5000) || !finite(v.positionMs, 0, 86400000) || !finite(v.anchorMs, 0, Number.MAX_SAFE_INTEGER) ||
      typeof v.playing !== "boolean" || !finite(v.volume, 0, 1) || typeof v.muted !== "boolean" ||
      typeof v.shuffle !== "boolean" || (v.repeat !== "off" && v.repeat !== "all" && v.repeat !== "one") ||
      !finite(v.playbackRate, 0.5, 2) || !finite(v.autoplayCount, 0, 5000) ||
      (v.playingFrom !== null && !text(v.playingFrom, 200)) || !finite(v.serverMs, 0, Number.MAX_SAFE_INTEGER)) return false;
  return true;
}

function validDevice(v: unknown): v is PlaybackDevice {
  return object(v) && UUID.test(String(v.deviceId)) && UUID.test(String(v.instanceId)) && text(v.name, 64) &&
    (v.type === "desktop" || v.type === "mobile" || v.type === "web") && text(v.platform, 40) && text(v.appVersion, 40) &&
    finite(v.lastSeenMs, 0, Number.MAX_SAFE_INTEGER) && typeof v.online === "boolean" && typeof v.active === "boolean" &&
    finite(v.volume, 0, 1) && typeof v.muted === "boolean";
}

export function validReceipt(v: unknown): v is PlaybackCommandReceipt {
  return object(v) && !("payload" in v) && UUID.test(String(v.commandId)) && validAction(v.action) &&
    (v.action === "command" ? validCommandType(v.type) : v.type === v.action) && UUID.test(String(v.sourceDeviceId)) &&
    (v.targetDeviceId === null || UUID.test(String(v.targetDeviceId))) && (v.targetInstanceId === null || UUID.test(String(v.targetInstanceId))) &&
    finite(v.ownerEpoch, 0, Number.MAX_SAFE_INTEGER) && finite(v.seq, 0, Number.MAX_SAFE_INTEGER) &&
    (v.status === "pending" || v.status === "applied" || v.status === "failed" || v.status === "superseded") &&
    (v.errorCode === null || text(v.errorCode, 64)) && finite(v.createdMs, 0, Number.MAX_SAFE_INTEGER) &&
    (v.acknowledgedMs === null || finite(v.acknowledgedMs, 0, Number.MAX_SAFE_INTEGER));
}

export function assertQueuePage(v: unknown): PlaybackQueuePage {
  if (!object(v) || !finite(v.queueRevision, 0, Number.MAX_SAFE_INTEGER) || !finite(v.offset, 0, 5000) ||
      !Array.isArray(v.items) || v.items.length > 200 || !v.items.every(validTrack) ||
      (v.unshuffled !== null && (!Array.isArray(v.unshuffled) || !v.unshuffled.every((id) => typeof id === "string"))) ||
      !finite(v.unshuffledLength, 0, 5000) || !finite(v.serverMs, 0, Number.MAX_SAFE_INTEGER)) {
    throw new Error("PLAYBACK_INVALID_RESPONSE");
  }
  return {
    queueRevision: v.queueRevision,
    offset: v.offset,
    items: v.items,
    unshuffled: v.unshuffled,
    unshuffledLength: v.unshuffledLength,
    serverMs: v.serverMs,
  };
}

export function validResponse(v: unknown): v is PlaybackResponse {
  return object(v) && validState(v.state) && Array.isArray(v.devices) && v.devices.every(validDevice) &&
    Array.isArray(v.commands) && v.commands.every(validReceipt) && finite(v.serverMs, 0, Number.MAX_SAFE_INTEGER) &&
    (v.command === undefined || validReceipt(v.command));
}

export function assertResponse(v: unknown): PlaybackResponse {
  if (!validResponse(v)) throw new Error("PLAYBACK_INVALID_RESPONSE");
  return v;
}
