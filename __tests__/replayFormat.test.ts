import {
  activityDays,
  biggestDay,
  creditArtists,
  creditNames,
  fmtHours,
  journalReplay,
  mergeWeeklyReplay,
  peakHour,
  streaks,
  vividRgb,
} from "../src/utils/replayFormat";
import { fmtTotal, fmtTime, shortTitle, titleSource, plural } from "../src/utils/format";

describe("replayFormat & format", () => {
  test("listening time reads naturally", () => {
    expect(fmtHours(42 * 60_000)).toBe("42 min");
    expect(fmtHours(3_600_000)).toBe("1 hr");
    expect(fmtHours(2.5 * 3_600_000)).toBe("2.5 hrs");
    expect(fmtHours(1204 * 3_600_000)).toBe(`${(1204).toLocaleString()} hrs`);
  });

  test("the activity chart keeps quiet days at zero", () => {
    const today = new Date(2026, 10, 5, 15, 0);
    const days = [{ date: "2026-11-02", ms: 600_000 }];
    expect(activityDays("month", days, today).map((d) => [d.date, d.ms])).toEqual([
      ["2026-11-01", 0],
      ["2026-11-02", 600_000],
      ["2026-11-03", 0],
      ["2026-11-04", 0],
      ["2026-11-05", 0],
    ]);
    const last = activityDays("lastMonth", [], today);
    expect(last.length).toBe(31);
    expect(last[0].date).toBe("2026-10-01");
    expect(last.at(-1)?.date).toBe("2026-10-31");
    const year = activityDays("year", [], today);
    expect(year.length).toBe(28);
    expect(year.at(-1)?.date).toBe("2026-11-05");
  });

  test("total length reads in words, not as a clock", () => {
    expect(fmtTotal(45 * 60)).toBe("45 min");
    expect(fmtTotal(62 * 60 + 20)).toBe("1 hr 2 min");
    expect(fmtTotal(3 * 3600 + 10)).toBe("3 hr");
    expect(fmtTotal(20)).toBe("1 min");
  });

  test("fmtTime, plural, shortTitle and titleSource behave identically to desktop", () => {
    expect(fmtTime(125)).toBe("2:05");
    expect(fmtTime(3661)).toBe("1:01:01");
    expect(plural(1, "song", "songs")).toBe("1 song");
    expect(plural(3, "song", "songs")).toBe("3 songs");
    expect(shortTitle('Chuttamalle (From "Devara") [Official Video]')).toBe("Chuttamalle");
    expect(titleSource('Chuttamalle (From "Devara")')).toBe("Devara");
  });

  test("a week from the journal aggregates minutes and real plays", () => {
    const now = new Date(2026, 10, 5, 15, 0).getTime();
    const song = (id: string, artist: string, album?: string) => ({
      id,
      title: id,
      artist,
      ...(album ? { album } : {}),
      duration: 200,
      thumb: `t/${id}`,
    });
    const at = (daysAgo: number, hour: number) => new Date(2026, 10, 5 - daysAgo, hour, 0).getTime();
    const a = song("a", "Sid Sriram", "Album A");
    const b = song("b", "Arijit Singh");
    const r = journalReplay(
      [
        { track: a, at: at(8, 10), heard: 200, out: "done" },
        { track: a, at: at(6, 9), heard: 200, out: "done" },
        { track: a, at: at(1, 21), heard: 180, out: "done" },
        { track: b, at: at(0, 14), heard: 12, out: "skip" },
        { track: b, at: at(0, 14) + 60_000, heard: 150, out: "part" },
      ],
      now
    );
    expect(r.plays).toBe(3);
    expect(r.totalMs).toBe((200 + 180 + 12 + 150) * 1000);
    expect(r.tracks.map((t) => [t.id, t.plays])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
    expect(r.artists.map((x) => x.name)).toEqual(["Sid Sriram", "Arijit Singh"]);
    expect(r.albums.map((x) => x.name)).toEqual(["Album A"]);
    expect(r.counts).toEqual({ tracks: 2, artists: 2, albums: 1 });
    expect(r.days.map((d) => d.date)).toEqual(["2026-10-30", "2026-11-04", "2026-11-05"]);
    expect(peakHour(r.hours)).toBe(8);
    expect(biggestDay(r.days)).toEqual({ date: "2026-10-30", ms: 200_000 });
    expect(streaks(r.days)).toEqual({ active: 3, longest: 2 });
    expect(activityDays("week", r.days, new Date(now)).length).toBe(7);
  });

  test("streaks run across month ends & daylight-saving changes", () => {
    const day = (date: string, ms = 60_000) => ({ date, ms });
    expect(streaks([day("2026-10-30"), day("2026-10-31"), day("2026-11-01"), day("2026-11-03")])).toEqual({
      active: 4,
      longest: 3,
    });
    expect(streaks([day("2026-03-07"), day("2026-03-08"), day("2026-03-09")])).toEqual({ active: 3, longest: 3 });
    expect(streaks([day("2026-11-01", 0)])).toEqual({ active: 0, longest: 0 });
    expect(peakHour(new Array(24).fill(0))).toBeNull();
    expect(biggestDay([])).toBeNull();
  });

  test("cover colours turn poster-bright while greys stay grey", () => {
    expect(vividRgb("128 128 128", 0.5, 0.4)).toBe("102 102 102");
    expect(vividRgb("255 0 0", 0.5, 0.5)).toBe("255 0 0");
    const [r, g, b] = vividRgb("120 100 90", 0.55, 0.38).split(" ").map(Number);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r - b).toBeGreaterThanOrEqual(70);
    expect(vividRgb("not a colour", 0.5, 0.4)).toBe("102 102 102");
  });

  test("shared credits split per artist unless catalog marks them whole", () => {
    expect(creditNames("Luis Fonsi & Daddy Yankee")).toEqual(["Luis Fonsi", "Daddy Yankee"]);
    expect(creditNames("Drake feat. Rihanna")).toEqual(["Drake", "Rihanna"]);
    expect(creditNames("Daft Punk")).toEqual(["Daft Punk"]);
    const credited = creditArtists(
      [
        { name: "Luis Fonsi & Daddy Yankee", thumb: "t/dy", ms: 600_000, plays: 5 },
        { name: "Daddy Yankee", ms: 180_000, plays: 1 },
        { name: "Mumford & Sons", ms: 120_000, plays: 1 },
      ],
      new Set(["mumford & sons"])
    );
    expect(credited.map((a) => a.name)).toEqual(["Daddy Yankee", "Luis Fonsi", "Mumford & Sons"]);
  });

  test("mergeWeeklyReplay combines local 7-day journal with synced stats without double-counting", () => {
    const now = new Date(2026, 10, 5, 15, 0).getTime();
    const song = (id: string, artist: string) => ({ id, title: `Song ${id}`, artist, duration: 200, thumb: `t/${id}` });
    const localWeek = journalReplay(
      [
        { track: song("local1", "Artist A"), at: new Date(2026, 10, 5, 12, 0).getTime(), heard: 180, out: "done" },
        { track: song("shared1", "Artist B"), at: new Date(2026, 10, 4, 18, 0).getTime(), heard: 120, out: "done" },
      ],
      now
    );
    const statsAll = {
      totalMs: 9_000_000,
      plays: 30,
      tracks: [
        { id: "local1", title: "Song local1", artist: "Artist A", thumb: "", ms: 180_000, plays: 1, lastAt: new Date(2026, 10, 5, 12, 0).getTime() },
        { id: "shared1", title: "Song shared1", artist: "Artist B", thumb: "t/shared1", ms: 300_000, plays: 2, lastAt: new Date(2026, 10, 5, 13, 0).getTime() },
        { id: "android1", title: "Android Track", artist: "Artist C", thumb: "t/and1", ms: 240_000, plays: 2, lastAt: new Date(2026, 10, 3, 20, 0).getTime() },
        { id: "old1", title: "Old Track", artist: "Artist Old", thumb: "", ms: 5_000_000, plays: 20, lastAt: new Date(2026, 9, 10, 10, 0).getTime() },
      ],
      artists: [
        { name: "Artist A", ms: 180_000, plays: 1 },
        { name: "Artist B", ms: 300_000, plays: 2 },
        { name: "Artist C", thumb: "t/artist-c", ms: 240_000, plays: 2 },
      ],
      albums: [],
      hours: new Array(24).fill(0),
      days: [
        { date: "2026-10-10", ms: 5_000_000 },
        { date: "2026-11-03", ms: 240_000 },
        { date: "2026-11-04", ms: 120_000 },
        { date: "2026-11-05", ms: 360_000 },
      ],
      period: "all",
      months: ["2026-10", "2026-11"],
    };

    const merged = mergeWeeklyReplay(localWeek, statsAll, now);
    expect(merged.totalMs).toBe(720_000);
    expect(merged.tracks.map((t) => [t.id, t.ms, t.plays])).toEqual([
      ["shared1", 300_000, 2],
      ["android1", 240_000, 2],
      ["local1", 180_000, 1],
    ]);
    expect(merged.plays).toBe(5);
    expect(merged.artists.map((a) => [a.name, a.ms])).toEqual([
      ["Artist B", 300_000],
      ["Artist C", 240_000],
      ["Artist A", 180_000],
    ]);
  });
});
