/**
 * Listen-Together Rooms — mobile port of SOURCE electron/rooms.ts.
 * Wraps Supabase RPCs (room_clock, room_create, room_join, room_leave, room_update,
 * room_ping, room_set_host_only, room_make_host, room_remove), Realtime channel
 * "room:<id>", 30s heartbeat ping, exponential reconnect backoff, and queue stash/unstash.
 */
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { RoomChange, RoomState, RoomView, Track } from "../types";
import { utf8ByteLength } from "../utils/crypto";
import { clockOffset, MAX_ROOM_QUEUE, roomState, roomTrack, type ClockSample } from "../utils/roomSync";
import { authenticatedUserId, getSupabaseClient, sessionInfoSync } from "./auth";
import { readData, writeData } from "./storage";

const STASH = "room-stash";
const PING_MS = 30_000;
const QUEUE_BYTES = 120_000;
const OLD_MAX_QUEUE = 25;
const AWAY_MS = 2 * 60_000;

let state: RoomState | null = null;
let problem: string | undefined;
let channel: RealtimeChannel | null = null;
let samples: ClockSample[] = [];
let offsetMs = 0;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryMs = 1000;
let lastHeard = 0;
let pendingInviteCode: string | null = null;
const roomListeners = new Set<(view: RoomView) => void>();
const inviteListeners = new Set<() => void>();

const outOfRoom = (otherwise: string): string =>
  Date.now() - lastHeard > AWAY_MS ? "You were away too long and left the room." : otherwise;

export function onRoomChange(cb: (view: RoomView) => void): () => void {
  roomListeners.add(cb);
  return () => roomListeners.delete(cb);
}

export function onRoomInvite(cb: () => void): () => void {
  inviteListeners.add(cb);
  return () => inviteListeners.delete(cb);
}

export function queueRoomInvite(code: string): void {
  pendingInviteCode = code;
  for (const cb of inviteListeners) {
    try {
      cb();
    } catch {
      /* ignore */
    }
  }
}

export function takeRoomInvite(): string | null {
  const c = pendingInviteCode;
  pendingInviteCode = null;
  return c;
}

function publish(): void {
  const view = roomView();
  for (const cb of roomListeners) {
    try {
      cb(view);
    } catch {
      /* ignore */
    }
  }
}

export function roomView(): RoomView {
  return { state, me: sessionInfoSync().userId, offsetMs, ...(problem ? { problem } : {}) };
}

function client(): SupabaseClient {
  const c = getSupabaseClient();
  if (!c || !authenticatedUserId()) throw new Error("Rooms need a GAAN account: sign in first.");
  return c;
}

const errMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function rpc(fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client().rpc(fn, args);
  if (!error) return data;
  if (/schema cache|could not find the function|does not exist/i.test(error.message)) {
    throw new Error("Rooms aren't set up on GAAN's server yet.");
  }
  throw new Error(error.message);
}

function addSample(sentAt: number, receivedAt: number, serverMs: unknown): void {
  if (typeof serverMs !== "number" && typeof serverMs !== "string") return;
  samples = [...samples, { sentAt, receivedAt, serverMs: Number(serverMs) }].slice(-12);
  offsetMs = clockOffset(samples) ?? offsetMs;
}

async function measureClock(): Promise<void> {
  samples = [];
  for (let i = 0; i < 5; i++) {
    const sentAt = Date.now();
    const serverMs = await rpc("room_clock");
    addSample(sentAt, Date.now(), serverMs);
  }
}

function take(raw: unknown, timing?: { sentAt: number; receivedAt: number }): void {
  const next = roomState(raw);
  if (!next) return;
  if (timing) addSample(timing.sentAt, timing.receivedAt, (raw as { serverMs?: unknown }).serverMs);
  if (state && next.id === state.id && next.seq < state.seq) return;
  const me = sessionInfoSync().userId;
  if (!next.members.some((m) => m.userId === me)) {
    end(outOfRoom("You were removed from the room."));
    return;
  }
  state = next;
  lastHeard = Date.now();
  problem = undefined;
  publish();
}

async function listen(roomId: string): Promise<void> {
  const c = client();
  await stopListening();
  await c.realtime.setAuth();
  const ch = c.channel(`room:${roomId}`, { config: { private: true } });
  ch.on("broadcast", { event: "state" }, (msg) => take(msg.payload));
  channel = ch;
  ch.subscribe((status) => {
    if (channel !== ch) return;
    if (status === "SUBSCRIBED") {
      retryMs = 1000;
      void ping();
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      reconnect();
    }
  });
}

function reconnect(): void {
  if (!state || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (state) void listen(state.id).catch(() => reconnect());
  }, retryMs);
  retryMs = Math.min(retryMs * 2, 30_000);
}

async function stopListening(): Promise<void> {
  const ch = channel;
  channel = null;
  if (ch) await getSupabaseClient()?.removeChannel(ch).catch(() => undefined);
}

async function ping(): Promise<void> {
  if (!state) return;
  const sentAt = Date.now();
  try {
    take(await rpc("room_ping", { p_room: state.id }), { sentAt, receivedAt: Date.now() });
  } catch (err) {
    if (/not in this room/i.test(errMessage(err))) end(outOfRoom("The room has ended, or you were removed."));
  }
}

function end(why?: string): void {
  if (pingTimer) clearInterval(pingTimer);
  if (retryTimer) clearTimeout(retryTimer);
  pingTimer = null;
  retryTimer = null;
  void stopListening();
  state = null;
  problem = why;
  publish();
}

async function enter(raw: unknown): Promise<RoomView> {
  end();
  problem = undefined;
  const next = roomState(raw);
  if (!next) throw new Error("The server's answer didn't read as a room.");
  state = next;
  lastHeard = Date.now();
  const prevStash = (await readData(STASH)) as Record<string, unknown> | null;
  await writeData(STASH, { ...(prevStash ?? {}), roomId: next.id }).catch(() => undefined);
  await measureClock().catch(() => undefined);
  await listen(next.id).catch(() => undefined);
  pingTimer = setInterval(() => void ping(), PING_MS);
  publish();
  return roomView();
}

export async function createRoom(): Promise<RoomView> {
  return enter(await rpc("room_create"));
}

export async function joinRoom(code: string): Promise<RoomView> {
  return enter(await rpc("room_join", { p_code: code }));
}

export async function leaveRoom(): Promise<RoomView> {
  const id = state?.id;
  end();
  if (id) await rpc("room_leave", { p_room: id }).catch(() => undefined);
  return roomView();
}

function fitQueue(queue: Track[]): Track[] {
  const fit: Track[] = [];
  let bytes = 2;
  for (const song of queue.map(roomTrack)) {
    if (!song) continue;
    bytes += utf8ByteLength(JSON.stringify(song)) + 1;
    if (fit.length >= MAX_ROOM_QUEUE || bytes > QUEUE_BYTES) break;
    fit.push(song);
  }
  return fit;
}

export async function updateRoom(change: RoomChange): Promise<RoomView> {
  if (!state) throw new Error("You're not in a room.");
  const room = state.id;
  const send = (queue: Track[]): Promise<unknown> =>
    rpc("room_update", {
      p_room: room,
      p_seq: change.baseSeq,
      p_track: change.track ? roomTrack(change.track) : null,
      p_position_ms: Math.max(0, Math.round(change.positionMs)),
      p_playing: change.playing,
      p_queue: queue,
      p_lead: change.lead,
      p_note: change.note.slice(0, 100),
    });
  const queue = fitQueue(change.queue);
  let sentAt = Date.now();
  let raw: unknown;
  try {
    raw = await send(queue);
  } catch (err) {
    if (queue.length <= OLD_MAX_QUEUE || !/Not a queue/.test(errMessage(err))) throw err;
    sentAt = Date.now();
    raw = await send(queue.slice(0, OLD_MAX_QUEUE));
  }
  take(raw, { sentAt, receivedAt: Date.now() });
  return roomView();
}

export async function setHostOnly(on: boolean): Promise<RoomView> {
  if (!state) throw new Error("You're not in a room.");
  take(await rpc("room_set_host_only", { p_room: state.id, p_on: on }));
  return roomView();
}

export async function makeHost(userId: string): Promise<RoomView> {
  if (!state) throw new Error("You're not in a room.");
  take(await rpc("room_make_host", { p_room: state.id, p_user: userId }));
  return roomView();
}

export async function removeMember(userId: string): Promise<RoomView> {
  if (!state) throw new Error("You're not in a room.");
  take(await rpc("room_remove", { p_room: state.id, p_user: userId }));
  return roomView();
}

export function resyncRoom(): void {
  if (!state) return;
  void measureClock()
    .catch(() => undefined)
    .then(() => ping());
}

export async function roomStash(snapshot: unknown): Promise<void> {
  await writeData(STASH, { snapshot, ...(state ? { roomId: state.id } : {}) });
}

export async function roomUnstash(): Promise<unknown> {
  const kept = (await readData(STASH)) as { snapshot?: unknown } | null;
  await writeData(STASH, null).catch(() => undefined);
  return kept?.snapshot ?? null;
}

export async function recoverAbandonedRoom(): Promise<void> {
  const kept = (await readData(STASH)) as { roomId?: unknown; snapshot?: unknown } | null;
  if (typeof kept?.roomId !== "string" || state) return;
  if (authenticatedUserId()) await rpc("room_leave", { p_room: kept.roomId }).catch(() => undefined);
  await writeData(STASH, { snapshot: kept.snapshot ?? null }).catch(() => undefined);
}
