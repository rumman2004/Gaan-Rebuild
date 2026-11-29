/** Short-term taste & listening outcome model — ported verbatim from SOURCE src/lib/recs/taste.ts. */
import type { Track } from "../types";

export const DAY_MS = 86_400_000;

export type ListenOutcome = "done" | "part" | "skip";

export interface JournalEntry {
  track: Track;
  at: number;
  heard: number;
  out: ListenOutcome;
}

export function fade(ageMs: number, halfLifeMs: number): number {
  return ageMs <= 0 ? 1 : Math.pow(0.5, ageMs / halfLifeMs);
}

export function artistKeyOf(name: string): string {
  return name.trim().toLowerCase();
}

export function isEarlyExit(playedSec: number, durationSec: number): boolean {
  if (playedSec < 4) return false;
  if (!(durationSec > 30)) return false;
  const exitWindow = Math.min(durationSec * 0.4, 120);
  return playedSec < exitWindow && playedSec < durationSec * 0.9;
}

export function outcomeOf(heardSec: number, durationSec: number): ListenOutcome | null {
  if (!(heardSec >= 4)) return null;
  if (isEarlyExit(heardSec, durationSec)) return "skip";
  const full = durationSec > 30 ? heardSec >= durationSec * 0.7 : heardSec >= 120;
  return full ? "done" : "part";
}

const VOTE: Record<ListenOutcome, number> = { done: 1, part: 0.5, skip: -1 };
export const LATELY_HALF_LIFE = 3 * DAY_MS;

export function latelyByArtist(
  entries: readonly JournalEntry[],
  now: number,
  halfLifeMs = LATELY_HALF_LIFE
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    const key = artistKeyOf(e.track.artist);
    if (!key || key === "unknown artist") continue;
    out.set(key, (out.get(key) ?? 0) + VOTE[e.out] * fade(now - e.at, halfLifeMs));
  }
  return out;
}

export interface Rotation {
  track: Track;
  listens: number;
  score: number;
}

export function heavyRotation(
  entries: readonly JournalEntry[],
  now: number,
  opts: { windowMs?: number; halfLifeMs?: number; minListens?: number; max?: number } = {}
): Rotation[] {
  const { windowMs = 21 * DAY_MS, halfLifeMs = 5 * DAY_MS, minListens = 2, max = 20 } = opts;
  const byId = new Map<string, Rotation & { latest: number }>();
  for (const e of entries) {
    if (now - e.at > windowMs) continue;
    const cur = byId.get(e.track.id) ?? { track: e.track, listens: 0, score: 0, latest: 0 };
    if (e.out !== "skip") cur.listens += 1;
    cur.score += VOTE[e.out] * fade(now - e.at, halfLifeMs);
    if (e.at >= cur.latest) {
      cur.latest = e.at;
      cur.track = e.track;
    }
    byId.set(e.track.id, cur);
  }
  return [...byId.values()]
    .filter((r) => r.listens >= minListens && r.score > 0)
    .sort((a, b) => b.score - a.score || b.listens - a.listens)
    .slice(0, max)
    .map(({ track, listens, score }) => ({ track, listens, score }));
}

export function fadedCount(entry: { n: number; at: number } | undefined, now: number, halfLifeMs: number): number {
  return entry ? entry.n * fade(now - entry.at, halfLifeMs) : 0;
}

export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function backToBack(entries: readonly JournalEntry[], gapMs = 30 * 60_000): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = [...entries].sort((x, y) => x.at - y.at);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (a.out === "skip" || b.out === "skip" || b.at - a.at > gapMs) continue;
    const ka = artistKeyOf(a.track.artist);
    const kb = artistKeyOf(b.track.artist);
    if (!ka || !kb || ka === kb || ka === "unknown artist" || kb === "unknown artist") continue;
    const key = pairKey(ka, kb);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

export interface StatTrack {
  id: string;
  title: string;
  artist: string;
  thumb: string;
  plays: number;
  lastAt: number;
}

export function dustOff(
  tracks: readonly StatTrack[],
  recent: { played: ReadonlySet<string>; skipped: ReadonlySet<string> },
  now: number,
  opts: { restMs?: number; minPlays?: number; max?: number } = {}
): StatTrack[] {
  const { restMs = 21 * DAY_MS, minPlays = 3, max = 20 } = opts;
  return tracks
    .filter((t) => t.plays >= minPlays && now - t.lastAt >= restMs && !recent.played.has(t.id) && !recent.skipped.has(t.id))
    .sort((a, b) => b.plays - a.plays || b.lastAt - a.lastAt)
    .slice(0, max);
}

export function artistsInLine(line: string): string[] {
  return line
    .replace(/\s+(?:and|&)\s+more\s*$/i, "")
    .split(/,|&|•|\s+x\s+|\bfeat\.?\s|\bft\.?\s/i)
    .map(artistKeyOf)
    .filter(
      (k) =>
        k &&
        k !== "unknown artist" &&
        !/^\d[\d.,]*\s*[kmb]?\s*(views|plays|songs|tracks|subscribers|listeners)$/.test(k)
    );
}

export function rankByTaste<T extends { subtitle?: string }>(items: readonly T[], affinity: ReadonlyMap<string, number>): T[] {
  if (!affinity.size) return [...items];
  const scored = items.map((item, i) => {
    let match = 0;
    for (const key of artistsInLine(item.subtitle ?? "")) match += affinity.get(key) ?? 0;
    return { item, i, match };
  });
  return scored.sort((a, b) => b.match - a.match || a.i - b.i).map((s) => s.item);
}
