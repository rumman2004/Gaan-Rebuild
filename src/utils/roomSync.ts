/** Pure room clock-offset & state parsing math — ported verbatim from SOURCE src/lib/roomSync.ts. */
import type { RoomState, Track } from "../types";

export const DRIFT_MS = 1200;
export const ROOM_CODE = /^[A-HJKMNP-Z2-9]{6}$/;
export const MAX_ROOM_QUEUE = 100;

export function roomCodeIn(text: string): string | null {
  const link = /^(?:GAAN|BYTUNE):\/\/room\/([A-Za-z0-9-]+)\/?$/i.exec(text.trim());
  const code = (link ? link[1] : text).replace(/[\s-]/g, "").toUpperCase();
  return ROOM_CODE.test(code) ? code : null;
}

export const inviteLink = (code: string): string => `gaan://room/${code}`;

export interface ClockSample {
  sentAt: number;
  receivedAt: number;
  serverMs: number;
}

export function clockOffset(samples: readonly ClockSample[]): number | null {
  let best: ClockSample | null = null;
  for (const s of samples) {
    if (s.receivedAt < s.sentAt || !Number.isFinite(s.serverMs)) continue;
    if (!best || s.receivedAt - s.sentAt < best.receivedAt - best.sentAt) best = s;
  }
  return best ? Math.round(best.serverMs - (best.sentAt + best.receivedAt) / 2) : null;
}

export function roomPosition(
  s: Pick<RoomState, "positionMs" | "anchorMs" | "playing">,
  serverNow: number
): { ms: number; startsInMs: number } {
  if (!s.playing) return { ms: s.positionMs, startsInMs: 0 };
  const since = serverNow - s.anchorMs;
  return since < 0 ? { ms: s.positionMs, startsInMs: -since } : { ms: s.positionMs + since, startsInMs: 0 };
}

export const offBy = (localMs: number, roomMs: number): boolean => Math.abs(localMs - roomMs) > DRIFT_MS;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);

export function roomTrack(v: unknown): Track | null {
  const t = v as Record<string, unknown> | null;
  if (!t || typeof t !== "object" || typeof t.id !== "string" || !YT_ID.test(t.id)) return null;
  const thumb = text(t.thumb, 2000) ?? "";
  const duration =
    typeof t.duration === "number" && Number.isFinite(t.duration) && t.duration >= 0 && t.duration < 86_400
      ? t.duration
      : 0;
  return {
    id: t.id,
    title: text(t.title, 300) || "Unknown title",
    artist: text(t.artist, 300) || "Unknown artist",
    duration,
    thumb: /^https:\/\//.test(thumb) ? thumb : "",
    ...(text(t.album, 300) ? { album: text(t.album, 300) } : {}),
    ...(text(t.artistId, 100) ? { artistId: text(t.artistId, 100) } : {}),
    ...(text(t.albumId, 100) ? { albumId: text(t.albumId, 100) } : {}),
    ...(t.explicit === true ? { explicit: true } : {}),
  };
}

const finite = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;

export function roomState(v: unknown): RoomState | null {
  const s = v as Record<string, unknown> | null;
  if (!s || typeof s !== "object") return null;
  const id = text(s.id, 64);
  const code = text(s.code, 6);
  const hostId = text(s.hostId, 64);
  const positionMs = finite(s.positionMs, 0, 86_400_000);
  const anchorMs = finite(s.anchorMs, 0, Number.MAX_SAFE_INTEGER);
  const seq = finite(s.seq, 0, Number.MAX_SAFE_INTEGER);
  if (!id || !code || !ROOM_CODE.test(code) || !hostId || positionMs === null || anchorMs === null || seq === null) {
    return null;
  }
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  return {
    id,
    code,
    hostId,
    hostOnly: s.hostOnly === true,
    track: s.track == null ? null : roomTrack(s.track),
    positionMs,
    anchorMs,
    playing: s.playing === true,
    queue: list(s.queue)
      .map(roomTrack)
      .filter((t): t is Track => !!t)
      .slice(0, MAX_ROOM_QUEUE),
    activity: list(s.activity)
      .flatMap((a) => {
        const e = a as Record<string, unknown>;
        const atMs = finite(e?.atMs, 0, Number.MAX_SAFE_INTEGER);
        const line = text(e?.text, 200);
        return atMs !== null && line ? [{ atMs, text: line }] : [];
      })
      .slice(0, 20),
    members: list(s.members)
      .flatMap((m) => {
        const e = m as Record<string, unknown>;
        const userId = text(e?.userId, 64);
        const name = text(e?.name, 40);
        const lastSeenMs = finite(e?.lastSeenMs, 0, Number.MAX_SAFE_INTEGER) ?? 0;
        const avatarPath = typeof e?.avatarPath === "string" && e.avatarPath.length <= 128 ? e.avatarPath : null;
        const avatarUpdatedAt = finite(e?.avatarUpdatedAt, 0, Number.MAX_SAFE_INTEGER);
        return userId && name ? [{ userId, name, lastSeenMs, avatarPath, avatarUpdatedAt }] : [];
      })
      .slice(0, 50),
    seq,
  };
}
