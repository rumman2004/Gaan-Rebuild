/**
 * Taste Profile Computation — ported from SOURCE src/lib/recs/profile.ts.
 * Combines stats summary, library history/likes/playlists, search terms, skip tallies,
 * listening journal, and home hidden entries into a deterministic TasteProfile.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { peekArtistMeta } from "../../store/artistMeta";
import { useHomeEngagement } from "../../store/homeEngagement";
import { useJournal } from "../../store/journal";
import { useLibrary, type Playlist } from "../../store/library";
import { useListening, type SkipEntry } from "../../store/listening";
import { usePlayer } from "../../store/player";
import { useRecents } from "../../store/recents";
import { useUI } from "../../store/ui";
import { useSyncRevision } from "../../store/syncRevision";
import type { Track } from "../../types";
import { dayBucket } from "../../utils/seeded";
import {
  backToBack,
  DAY_MS,
  dustOff as pickDustOff,
  fade,
  fadedCount,
  heavyRotation as pickHeavyRotation,
  latelyByArtist,
  type JournalEntry,
  type Rotation,
} from "../../utils/taste";
import * as statsSvc from "../stats";
import type { ReplaySummary } from "../stats";

export type { ReplaySummary };

const STATS_TTL_MS = 60_000;
const STATS_REFRESH_MS = 120_000;

function emptySummary(period: ReplaySummary["period"]): ReplaySummary {
  return {
    totalMs: 0,
    plays: 0,
    tracks: [],
    artists: [],
    albums: [],
    hours: new Array(24).fill(0),
    days: [],
    period,
    months: [],
    counts: { tracks: 0, artists: 0, albums: 0 },
  };
}

interface StatsPair {
  all: ReplaySummary;
  month: ReplaySummary;
  at: number;
}

let statsCache: StatsPair | null = null;
let statsInflight: Promise<StatsPair> | null = null;

async function loadStats(force = false): Promise<StatsPair> {
  if (!force && statsCache && Date.now() - statsCache.at < STATS_TTL_MS) return statsCache;
  if (!statsInflight) {
    statsInflight = (async () => {
      try {
        statsSvc.initStats();
        const all = statsSvc.summary("all");
        const month = statsSvc.summary("month");
        statsCache = {
          all: all ?? emptySummary("all"),
          month: month ?? emptySummary("month"),
          at: Date.now(),
        };
      } catch {
        /* keep fallback */
      } finally {
        statsInflight = null;
      }
      return statsCache ?? { all: emptySummary("all"), month: emptySummary("month"), at: Date.now() };
    })();
  }
  return statsInflight;
}

export function invalidateStatsCache(): void {
  statsCache = null;
}

export function useStats(): StatsPair | null {
  const listenVersion = useListening((s) => s.version);
  const reloadNonce = useUI((s) => s.homeReloadNonce);
  const statsVersion = useSyncRevision((s) => s.statsVersion);
  const playingId = usePlayer((s) => s.queue[s.index]?.id ?? "");
  const [stats, setStats] = useState<StatsPair | null>(statsCache);
  const prevPlayingId = useRef(playingId);
  const prevNonce = useRef(reloadNonce);
  const prevStatsVersion = useRef(statsVersion);

  useEffect(() => {
    let alive = true;
    const trackChanged = playingId !== prevPlayingId.current;
    prevPlayingId.current = playingId;
    const manualReload = reloadNonce !== prevNonce.current;
    prevNonce.current = reloadNonce;
    const remoteRestored = statsVersion !== prevStatsVersion.current;
    prevStatsVersion.current = statsVersion;

    const forced = manualReload || trackChanged || remoteRestored;
    const cacheAge = statsCache === null ? Infinity : Date.now() - statsCache.at;
    const delay = manualReload || remoteRestored ? 0 : trackChanged ? 3_000 : cacheAge >= STATS_TTL_MS ? 0 : 15_000;
    const timer = setTimeout(() => {
      void loadStats(forced).then((s) => {
        if (alive) setStats(s);
      });
    }, delay);
    const clock = setInterval(() => {
      void loadStats().then((s) => {
        if (alive) setStats(s);
      });
    }, STATS_REFRESH_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [listenVersion, playingId, reloadNonce, statsVersion]);

  return stats;
}

export type Maturity = "cold" | "light" | "warmed" | "strong";

export interface ArtistSignal {
  key: string;
  name: string;
  artistId: string | null;
  thumb: string | null;
  msMonth: number;
  playsMonth: number;
  msAll: number;
  playsAll: number;
  lastPlayedAt: number | null;
  likedTracks: number;
  skips: number;
  searchHits: number;
  lately: number;
  score: number;
}

export interface DustTrack {
  track: Track;
  plays: number;
  lastAt: number;
}

export interface TasteProfile {
  signature: string;
  generatedAt: number;
  daySeed: number;
  totalPlays: number;
  maturity: Maturity;
  artists: ArtistSignal[];
  lately: ArtistSignal[];
  heavyRotation: Rotation[];
  dustOff: DustTrack[];
  pairs: Map<string, number>;
  topTracks: ReplaySummary["tracks"];
  playedTrackIds: Set<string>;
  recentlyPlayed: Track[];
  liked: Track[];
  searches: string[];
  hours: number[];
  hourEnergy: number;
}

const ASSUMED_PLAY_MS = 210_000;

export function maturityOf(totalPlays: number): Maturity {
  if (totalPlays < 1) return "cold";
  if (totalPlays < 25) return "light";
  if (totalPlays < 100) return "warmed";
  return "strong";
}

interface ComputeInput {
  all: ReplaySummary;
  month: ReplaySummary;
  history: Track[];
  liked: Track[];
  playlists: Playlist[];
  searches: string[];
  skips: Record<string, SkipEntry>;
  now: number;
  followed?: { id: string; name: string; thumb?: string }[];
  journal?: readonly JournalEntry[];
  hiddenArtists?: Readonly<Record<string, { n: number; at: number }>>;
}

const NEGATIVE_HALF_LIFE = 30 * DAY_MS;
const RECENT_MS = 21 * DAY_MS;

export function computeTasteProfile(input: ComputeInput): TasteProfile {
  const { all, month, history, liked, playlists, searches, skips, now, followed = [], journal = [], hiddenArtists = {} } = input;
  const lower = (s: string): string => s.trim().toLowerCase();

  interface Agg {
    name: string;
    msMonth: number;
    playsMonth: number;
    msAll: number;
    playsAll: number;
    lastAt: number | null;
  }
  const aggs = new Map<string, Agg>();
  const aggFor = (name: string): Agg => {
    const key = lower(name) || "unknown artist";
    let a = aggs.get(key);
    if (!a) {
      a = { name: name.trim() || "Unknown artist", msMonth: 0, playsMonth: 0, msAll: 0, playsAll: 0, lastAt: null };
      aggs.set(key, a);
    }
    return a;
  };

  for (const a of month.artists) {
    const agg = aggFor(a.name);
    agg.msMonth = a.ms;
    agg.playsMonth = a.plays;
  }
  for (const a of all.artists) {
    const agg = aggFor(a.name);
    agg.msAll = a.ms;
    agg.playsAll = a.plays;
  }

  const statsKnown = new Set<string>([...aggs.keys()]);
  const fromLibrary = new Map<string, { name: string; plays: number; ms: number }>();
  let libraryPlays = 0;
  let libraryLikes = 0;
  const creditFromLibrary = (track: Track, fromHistory: boolean): void => {
    const key = lower(track.artist) || "unknown artist";
    if (key === "unknown artist" || statsKnown.has(key)) return;
    if (!fromHistory) {
      libraryLikes += 1;
      if (!fromLibrary.has(key) && !aggs.has(key)) aggFor(track.artist);
      return;
    }
    libraryPlays += 1;
    const cur = fromLibrary.get(key) ?? { name: track.artist, plays: 0, ms: 0 };
    cur.plays += 1;
    cur.ms += track.duration > 0 ? track.duration * 1000 : ASSUMED_PLAY_MS;
    fromLibrary.set(key, cur);
  };
  for (const t of history) creditFromLibrary(t, true);
  for (const t of liked) creditFromLibrary(t, false);
  for (const a of followed) if (a.name.trim()) aggFor(a.name);
  for (const [key, credited] of fromLibrary) {
    const agg = aggFor(credited.name);
    agg.playsAll += credited.plays;
    agg.msAll += credited.ms;
  }
  for (const t of [...month.tracks, ...all.tracks]) {
    const agg = aggFor(t.artist);
    if (!agg.lastAt || t.lastAt > agg.lastAt) agg.lastAt = t.lastAt;
  }

  const idByKey = new Map<string, { artistId?: string; thumb?: string }>();
  for (const a of followed) {
    const key = lower(a.name);
    if (key) idByKey.set(key, { artistId: a.id, thumb: a.thumb });
  }
  for (const t of [...history, ...liked, ...playlists.flatMap((p) => p.tracks)]) {
    const key = lower(t.artist);
    if (!key || key === "unknown artist") continue;
    const cur = idByKey.get(key) ?? {};
    if (!cur.artistId && t.artistId) cur.artistId = t.artistId;
    if (!cur.thumb && t.artistImage) cur.thumb = t.artistImage;
    idByKey.set(key, cur);
  }
  for (const name of [...aggs.values()].map((a) => a.name)) {
    const key = lower(name);
    if (idByKey.has(key)) continue;
    const meta = peekArtistMeta(name);
    if (meta) idByKey.set(key, { artistId: meta.id, thumb: meta.thumb ?? undefined });
  }

  const likedByKey = new Map<string, number>();
  for (const t of liked) {
    const key = lower(t.artist);
    likedByKey.set(key, (likedByKey.get(key) ?? 0) + 1);
  }
  for (const a of followed) {
    const key = lower(a.name);
    if (key) likedByKey.set(key, (likedByKey.get(key) ?? 0) + 2);
  }
  const searchByKey = new Map<string, number>();
  for (const q of searches) {
    const key = lower(q);
    for (const [artistKey2] of aggs) {
      if (artistKey2.includes(key) || key.includes(artistKey2)) {
        searchByKey.set(artistKey2, (searchByKey.get(artistKey2) ?? 0) + 1);
      }
    }
  }

  const maxMsMonth = Math.max(1, ...month.artists.map((a) => a.ms), ...[...aggs.values()].map((a) => a.msMonth));
  const maxMsAll = Math.max(1, ...all.artists.map((a) => a.ms), ...[...aggs.values()].map((a) => a.msAll));
  const lately = latelyByArtist(journal, now);
  const maxLately = Math.max(0, ...lately.values());

  const artists: ArtistSignal[] = [];
  for (const [key, agg] of aggs) {
    if (key === "unknown artist") continue;
    const engagement = agg.playsMonth + agg.playsAll + (likedByKey.get(key) ?? 0);
    if (engagement === 0) continue;

    const ageDays = agg.lastAt ? (now - agg.lastAt) / DAY_MS : null;
    const recency = ageDays === null ? 0.4 : Math.exp((-ageDays / 5) * Math.LN2);

    const vote = lately.get(key) ?? 0;
    const monthTrend = (agg.msMonth / maxMsMonth) * (0.35 + 0.65 * recency);
    const trend = maxLately > 0 ? 0.5 * monthTrend + 0.5 * (Math.max(0, vote) / maxLately) : monthTrend;
    const longterm = agg.msAll / maxMsAll;
    const likedBoost = Math.min(12, (likedByKey.get(key) ?? 0) * 6);
    const searchBoost = Math.min(8, (searchByKey.get(key) ?? 0) * 4);
    const skipsNow = skips[key] ? skips[key].count * fade(now - skips[key].updatedAt, NEGATIVE_HALF_LIFE) : 0;
    const skipPenalty = Math.min(35, skipsNow * 9) + (vote < 0 ? Math.min(15, -vote * 5) : 0);
    const hidePenalty = Math.min(30, fadedCount(hiddenArtists[key], now, NEGATIVE_HALF_LIFE) * 12);
    const score = 60 * trend + 30 * longterm + likedBoost + searchBoost - skipPenalty - hidePenalty;

    const identity = idByKey.get(key);
    artists.push({
      key,
      name: agg.name,
      artistId: identity?.artistId ?? null,
      thumb: identity?.thumb ?? null,
      msMonth: agg.msMonth,
      playsMonth: agg.playsMonth,
      msAll: agg.msAll,
      playsAll: agg.playsAll,
      lastPlayedAt: agg.lastAt,
      likedTracks: likedByKey.get(key) ?? 0,
      skips: skips[key]?.count ?? 0,
      searchHits: searchByKey.get(key) ?? 0,
      lately: vote,
      score,
    });
  }
  artists.sort((a, b) => b.score - a.score);
  const latelyArtists = artists.filter((a) => a.lately > 0).sort((a, b) => b.lately - a.lately);

  const playedTrackIds = new Set<string>();
  for (const t of month.tracks) playedTrackIds.add(t.id);
  for (const t of history) playedTrackIds.add(t.id);
  for (const t of liked) playedTrackIds.add(t.id);
  for (const e of journal) if (e.out !== "skip") playedTrackIds.add(e.track.id);

  const known = new Map<string, Track>();
  for (const t of [...playlists.flatMap((p) => p.tracks), ...liked, ...history]) known.set(t.id, t);
  for (const e of journal) known.set(e.track.id, e.track);
  const songOf = (t: { id: string; title: string; artist: string; thumb: string }): Track =>
    known.get(t.id) ?? { id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, duration: 0 };

  let heavyRotation = pickHeavyRotation(journal, now);
  if (heavyRotation.length < 4) {
    const inJournal = new Set(heavyRotation.map((r) => r.track.id));
    heavyRotation = [
      ...heavyRotation,
      ...month.tracks
        .filter((t) => t.plays >= 3 && !inJournal.has(t.id))
        .sort((a, b) => b.plays - a.plays)
        .map((t) => ({ track: songOf(t), listens: t.plays, score: 0 })),
    ].slice(0, 20);
  }

  const recentPlayed = new Set<string>();
  const recentSkipped = new Set<string>();
  for (const e of journal) {
    if (now - e.at > RECENT_MS) continue;
    (e.out === "skip" ? recentSkipped : recentPlayed).add(e.track.id);
  }
  const dustOff: DustTrack[] = pickDustOff(all.tracks, { played: recentPlayed, skipped: recentSkipped }, now).map(
    (t) => ({
      track: songOf(t),
      plays: t.plays,
      lastAt: t.lastAt,
    })
  );

  const hours = month.hours.length === 24 ? month.hours : new Array(24).fill(0);
  const peakHour = Math.max(1, ...hours);
  const hourEnergy = hours[new Date().getHours()] / peakHour;

  const totalPlays = all.plays + libraryPlays + libraryLikes;
  const signature = [
    totalPlays,
    month.plays,
    all.tracks[0]?.id ?? "",
    history.length,
    history[0]?.id ?? "",
    liked.length,
    liked[0]?.id ?? "",
    playlists.length,
    searches[0] ?? "",
    Object.keys(skips).length,
    skips[artists[0]?.key ?? ""]?.count ?? 0,
    journal.length,
    journal[journal.length - 1]?.at ?? 0,
    Object.keys(hiddenArtists).length,
    dayBucket(now),
  ].join("|");

  return {
    signature,
    generatedAt: now,
    daySeed: dayBucket(now) * 2654435761,
    totalPlays,
    maturity: maturityOf(totalPlays),
    artists,
    lately: latelyArtists,
    heavyRotation,
    dustOff,
    pairs: backToBack(journal),
    topTracks: month.tracks,
    playedTrackIds,
    recentlyPlayed: history,
    liked,
    searches,
    hours,
    hourEnergy,
  };
}

export function useTasteProfile(): TasteProfile | null {
  const stats = useStats();
  const history = useLibrary((s) => s.history);
  const liked = useLibrary((s) => s.liked);
  const playlists = useLibrary((s) => s.playlists);
  const followed = useLibrary((s) => s.followedArtists);
  const searches = useRecents((s) => s.searches);
  const skips = useListening((s) => s.skips);
  const listenVersion = useListening((s) => s.version);
  const journal = useJournal((s) => s.entries);
  const hiddenArtists = useHomeEngagement((s) => s.hiddenArtists);

  return useMemo(() => {
    if (!stats) return null;
    return computeTasteProfile({
      all: stats.all,
      month: stats.month,
      history: history.filter((t) => !t.episode),
      liked: liked.filter((t) => !t.episode),
      playlists,
      searches,
      skips,
      now: Date.now(),
      followed,
      journal,
      hiddenArtists,
    });
  }, [stats, history, liked, playlists, searches, skips, listenVersion, followed, journal, hiddenArtists]);
}
