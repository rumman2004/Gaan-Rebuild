/** Replay formatting & statistics helpers — ported verbatim from SOURCE src/lib/replayFormat.ts. */
import type { JournalEntry } from "./taste";

export type ReplayPeriod = "week" | "month" | "lastMonth" | "year" | "all";

export interface ReplayData {
  totalMs: number;
  plays: number;
  tracks: { id: string; title: string; artist: string; thumb: string; ms: number; plays: number; lastAt?: number }[];
  artists: { name: string; thumb?: string; ms: number; plays: number }[];
  albums: { name: string; artist?: string; thumb?: string; ms: number; plays: number }[];
  hours: number[];
  days: { date: string; ms: number }[];
  period: string;
  months: string[];
  counts?: { tracks: number; artists: number; albums: number };
}

export function fmtHours(ms: number): string {
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.round(ms / 60000)} min`;
  const v = h < 10 ? Math.round(h * 10) / 10 : Math.round(h);
  return `${v.toLocaleString()} ${v === 1 ? "hr" : "hrs"}`;
}

export const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function activityDays(
  period: ReplayPeriod,
  days: { date: string; ms: number }[],
  today = new Date()
): { date: string; ms: number }[] {
  const byDate = new Map(days.map((d) => [d.date, d.ms]));
  const y = today.getFullYear();
  const m = today.getMonth();
  const [start, end] =
    period === "week"
      ? [new Date(y, m, today.getDate() - 6), today]
      : period === "month"
        ? [new Date(y, m, 1), today]
        : period === "lastMonth"
          ? [new Date(y, m - 1, 1), new Date(y, m, 0)]
          : [new Date(y, m, today.getDate() - 27), today];
  const out: { date: string; ms: number }[] = [];
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const date = isoDay(d);
    out.push({ date, ms: byDate.get(date) ?? 0 });
  }
  return out;
}

export function vividRgb(triplet: string, minS: number, l: number): string {
  const [r, g, b] = triplet
    .trim()
    .split(/\s+/)
    .map((v) => Math.min(255, Math.max(0, Number(v) || 0)) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.02) {
    const v = Math.round(l * 255);
    return `${v} ${v} ${v}`;
  }
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const s = Math.max(minS, Math.min(1, d / (1 - Math.abs(max + min - 1))));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r1, g1, b1] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r1, g1, b1].map((v) => Math.round((v + m) * 255)).join(" ");
}

export function creditNames(line: string): string[] {
  const names = line
    .split(/\s*(?:,|&|\bfeat\.?(?=\s)|\bft\.?(?=\s)|\bfeaturing\b)\s*/i)
    .map((n) => n.trim())
    .filter(Boolean);
  return names.length ? names : [line.trim()];
}

type ArtistRow = ReplayData["artists"][number];

export function creditArtists(lines: readonly ArtistRow[], whole: ReadonlySet<string> = new Set()): ArtistRow[] {
  const out = new Map<string, ArtistRow>();
  for (const line of lines) {
    const names = whole.has(line.name.trim().toLowerCase()) ? [line.name.trim()] : creditNames(line.name);
    for (const name of names) {
      const key = name.toLowerCase();
      const cur: ArtistRow = out.get(key) ?? { name, ms: 0, plays: 0 };
      cur.ms += line.ms;
      cur.plays += line.plays;
      if (!cur.thumb && line.thumb && names.length === 1) cur.thumb = line.thumb;
      out.set(key, cur);
    }
  }
  return [...out.values()].sort((x, y) => y.ms - x.ms || y.plays - x.plays);
}

export function peakHour(hours: readonly number[]): number | null {
  let best = -1;
  let at: number | null = null;
  hours.forEach((ms, h) => {
    if (ms > best && ms > 0) {
      best = ms;
      at = h;
    }
  });
  return at;
}

export function biggestDay(days: readonly { date: string; ms: number }[]): { date: string; ms: number } | null {
  let best: { date: string; ms: number } | null = null;
  for (const d of days) if (d.ms > 0 && (!best || d.ms > best.ms)) best = d;
  return best;
}

export function streaks(days: readonly { date: string; ms: number }[]): { active: number; longest: number } {
  const listened = [...new Set(days.filter((d) => d.ms > 0).map((d) => d.date))].sort();
  let longest = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const date of listened) {
    const day = new Date(`${date}T12:00:00`);
    const next = prev ? new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1, 12) : null;
    run = next && isoDay(next) === isoDay(day) ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = day;
  }
  return { active: listened.length, longest };
}

export function shiftDay(date: string, by: number): string {
  const d = new Date(`${date}T12:00:00`);
  return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + by, 12));
}

export function periodRange(period: ReplayPeriod, now = new Date()): { from: string; to: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = (yy: number, mm: number, dd: number): string => isoDay(new Date(yy, mm, dd, 12));
  const today = isoDay(now);
  if (period === "week") return { from: shiftDay(today, -6), to: today };
  if (period === "month") return { from: day(y, m, 1), to: day(y, m + 1, 0) };
  if (period === "lastMonth") return { from: day(y, m - 1, 1), to: day(y, m, 0) };
  if (period === "year") return { from: day(y, 0, 1), to: day(y, 11, 31) };
  return { from: shiftDay(today, -364), to: today };
}

export type CalendarDay = { date: string; ms: number; ahead: boolean } | null;

export function calendarWeeks(
  from: string,
  to: string,
  days: readonly { date: string; ms: number }[],
  today: string,
  firstDay: number
): CalendarDay[][] {
  const byDate = new Map(days.map((d) => [d.date, d.ms]));
  let start = from;
  while (new Date(`${start}T12:00:00`).getDay() !== firstDay) start = shiftDay(start, -1);
  const weeks: CalendarDay[][] = [];
  for (let d = start; d <= to; ) {
    const week: CalendarDay[] = [];
    for (let i = 0; i < 7; i++, d = shiftDay(d, 1)) {
      week.push(d < from || d > to ? null : { date: d, ms: byDate.get(d) ?? 0, ahead: d > today });
    }
    weeks.push(week);
  }
  return weeks;
}

export function streakNow(
  days: readonly { date: string; ms: number }[],
  today = new Date()
): { current: number; today: boolean; best: number; bestFrom: string | null; bestTo: string | null } {
  const listened = new Set(days.filter((d) => d.ms > 0).map((d) => d.date));
  let best = 0;
  let bestFrom: string | null = null;
  let bestTo: string | null = null;
  for (const start of [...listened].sort()) {
    if (listened.has(shiftDay(start, -1))) continue;
    let end = start;
    let len = 1;
    while (listened.has(shiftDay(end, 1))) {
      end = shiftDay(end, 1);
      len++;
    }
    if (len >= best) [best, bestFrom, bestTo] = [len, start, end];
  }
  const todayKey = isoDay(today);
  const heard = listened.has(todayKey);
  let current = 0;
  for (let d = heard ? todayKey : shiftDay(todayKey, -1); listened.has(d); d = shiftDay(d, -1)) current++;
  return { current, today: heard, best, bestFrom, bestTo };
}

export function journalReplay(entries: readonly JournalEntry[], now: number): ReplayData {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const since = start.getTime();

  const tracks = new Map<string, ReplayData["tracks"][number] & { lastAt: number }>();
  const artists = new Map<string, ReplayData["artists"][number]>();
  const albums = new Map<string, ReplayData["albums"][number]>();
  const hours = new Array<number>(24).fill(0);
  const days = new Map<string, number>();
  let totalMs = 0;
  let plays = 0;

  for (const e of entries) {
    if (e.at < since || e.at > now) continue;
    const ms = Math.max(0, e.heard) * 1000;
    const played = e.out === "skip" ? 0 : 1;
    const t = e.track;
    totalMs += ms;
    plays += played;

    const cur = tracks.get(t.id) ?? {
      id: t.id,
      title: t.title,
      artist: t.artist,
      thumb: t.thumb,
      ms: 0,
      plays: 0,
      lastAt: 0,
    };
    cur.ms += ms;
    cur.plays += played;
    if (e.at >= cur.lastAt) Object.assign(cur, { title: t.title, artist: t.artist, thumb: t.thumb || cur.thumb, lastAt: e.at });
    tracks.set(t.id, cur);

    const aKey = t.artist.trim().toLowerCase();
    if (aKey && aKey !== "unknown artist") {
      const a = artists.get(aKey) ?? { name: t.artist, ms: 0, plays: 0 };
      a.ms += ms;
      a.plays += played;
      artists.set(aKey, a);
    }
    if (t.album) {
      const key = `${t.album.toLowerCase()}|${aKey || "unknown artist"}`;
      const al = albums.get(key) ?? { name: t.album, artist: t.artist, thumb: t.thumb, ms: 0, plays: 0 };
      al.ms += ms;
      al.plays += played;
      albums.set(key, al);
    }

    const began = new Date(e.at - ms);
    hours[began.getHours()] += ms;
    const day = isoDay(began);
    days.set(day, (days.get(day) ?? 0) + ms);
  }

  const byTime = <T extends { ms: number }>(m: Map<string, T>): T[] =>
    [...m.values()].sort((x, y) => y.ms - x.ms).slice(0, 50);
  return {
    totalMs,
    plays,
    tracks: byTime(tracks).map(({ id, title, artist, thumb, ms, plays }) => ({ id, title, artist, thumb, ms, plays })),
    artists: byTime(artists),
    albums: byTime(albums),
    hours,
    days: [...days.entries()].sort((x, y) => x[0].localeCompare(y[0])).map(([date, ms]) => ({ date, ms })),
    period: "week",
    months: [],
    counts: { tracks: tracks.size, artists: new Set([...artists.keys()].flatMap(creditNames)).size, albums: albums.size },
  };
}

export function mergeWeeklyReplay(
  localWeek: ReplayData,
  statsAll: ReplayData | null | undefined,
  now = Date.now()
): ReplayData {
  if (!statsAll) return localWeek;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const since = start.getTime();
  const maxAt = now + 5 * 60_000;
  const fromKey = isoDay(start);
  const toKey = isoDay(new Date(now));

  const daysMap = new Map<string, number>();
  for (const d of localWeek.days) {
    if (d.date >= fromKey && d.date <= toKey && d.ms > 0) daysMap.set(d.date, d.ms);
  }
  for (const d of statsAll.days ?? []) {
    if (d.date >= fromKey && d.date <= toKey && d.ms > 0) {
      daysMap.set(d.date, Math.max(daysMap.get(d.date) ?? 0, d.ms));
    }
  }
  const days = [...daysMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, ms]) => ({ date, ms }));
  const dayTotalMs = days.reduce((sum, d) => sum + d.ms, 0);
  const totalMs = Math.max(localWeek.totalMs, dayTotalMs);

  const trackMap = new Map<string, ReplayData["tracks"][number]>();
  for (const t of localWeek.tracks) trackMap.set(t.id, { ...t });
  for (const st of statsAll.tracks ?? []) {
    const lastAt = st.lastAt ?? 0;
    if (lastAt < since || lastAt > maxAt) continue;
    const cappedMs = totalMs > 0 ? Math.min(st.ms, totalMs) : st.ms;
    const cappedPlays =
      st.ms > cappedMs && st.ms > 0 ? Math.max(1, Math.round((cappedMs / st.ms) * st.plays)) : st.plays;
    const cur = trackMap.get(st.id);
    if (!cur) {
      trackMap.set(st.id, { ...st, ms: cappedMs, plays: cappedPlays });
    } else {
      cur.ms = Math.max(cur.ms, cappedMs);
      cur.plays = Math.max(cur.plays, cappedPlays);
      if (!cur.thumb && st.thumb) cur.thumb = st.thumb;
      if (lastAt > (cur.lastAt ?? 0)) {
        cur.title = st.title || cur.title;
        cur.artist = st.artist || cur.artist;
        cur.lastAt = lastAt;
      }
    }
  }
  const mergedTracks = [...trackMap.values()].sort((a, b) => b.ms - a.ms || b.plays - a.plays);
  const tracks = mergedTracks.slice(0, 50);
  const plays = Math.max(localWeek.plays, mergedTracks.reduce((sum, t) => sum + t.plays, 0));

  const statsArtistThumbs = new Map<string, string>();
  for (const a of statsAll.artists ?? []) {
    if (a.thumb) statsArtistThumbs.set(a.name.trim().toLowerCase(), a.thumb);
  }
  const artistFromTracks = new Map<string, ReplayData["artists"][number]>();
  for (const t of mergedTracks) {
    const aKey = t.artist.trim().toLowerCase();
    if (!aKey || aKey === "unknown artist") continue;
    const cur = artistFromTracks.get(aKey) ?? { name: t.artist, ms: 0, plays: 0, thumb: statsArtistThumbs.get(aKey) };
    cur.ms += t.ms;
    cur.plays += t.plays;
    if (!cur.thumb) cur.thumb = statsArtistThumbs.get(aKey);
    artistFromTracks.set(aKey, cur);
  }
  const artistMap = new Map<string, ReplayData["artists"][number]>();
  for (const a of localWeek.artists) {
    const aKey = a.name.trim().toLowerCase();
    artistMap.set(aKey, { ...a, thumb: a.thumb || statsArtistThumbs.get(aKey) });
  }
  for (const [aKey, ta] of artistFromTracks) {
    const cur = artistMap.get(aKey);
    if (!cur) {
      artistMap.set(aKey, ta);
    } else {
      cur.ms = Math.max(cur.ms, ta.ms);
      cur.plays = Math.max(cur.plays, ta.plays);
      if (!cur.thumb && ta.thumb) cur.thumb = ta.thumb;
    }
  }
  const artists = [...artistMap.values()].sort((a, b) => b.ms - a.ms || b.plays - a.plays).slice(0, 50);

  const statsAlbumThumbs = new Map<string, string>();
  for (const al of statsAll.albums ?? []) {
    if (al.thumb) statsAlbumThumbs.set(`${al.name.toLowerCase()}|${(al.artist || "unknown artist").toLowerCase()}`, al.thumb);
  }
  const albums = localWeek.albums.map((al) => {
    const key = `${al.name.toLowerCase()}|${(al.artist || "unknown artist").toLowerCase()}`;
    return al.thumb ? al : { ...al, thumb: statsAlbumThumbs.get(key) ?? al.thumb };
  });

  const hasLocalHours = localWeek.hours.some((h) => h > 0);
  let hours = localWeek.hours;
  if (!hasLocalHours && totalMs > 0 && Array.isArray(statsAll.hours) && statsAll.hours.length === 24) {
    const allHourTotal = statsAll.hours.reduce((s, v) => s + v, 0);
    if (allHourTotal > 0) {
      const scale = Math.min(1, totalMs / allHourTotal);
      hours = statsAll.hours.map((v) => Math.round(v * scale));
    }
  }

  const artistCount = new Set([...artistMap.keys()].flatMap(creditNames)).size;
  return {
    totalMs,
    plays,
    tracks,
    artists,
    albums,
    hours,
    days,
    period: "week",
    months: [],
    counts: {
      tracks: Math.max(localWeek.counts?.tracks ?? 0, trackMap.size),
      artists: Math.max(localWeek.counts?.artists ?? 0, artistCount),
      albums: Math.max(localWeek.counts?.albums ?? 0, albums.length),
    },
  };
}
