/**
 * Replay Wrapped Analytics Screen — ported from SOURCE src/views/ReplayView.tsx.
 * Features Week / This month / Last month / Year / All time views, Minutes hero, Top Artist & Peak Hour
 * Steffen monotone cubic DayCurve, Top 10 Songs with duration bars, Top Artists circles,
 * Activity Heatmap Calendar (clickable day tooltip), and Shareable 9:16 Story Card capture & export.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import { ChevronLeft, ChevronRight, Clock3, Download, Play, Share2, X } from "lucide-react-native";
import Svg, { Defs, LinearGradient as SvgGradient, Path, Stop } from "react-native-svg";
import type { ViewShotRef } from "react-native-view-shot";
import { ReplayStoryCard } from "../components/ReplayStoryCard";
import { Artwork, Btn, EmptyState, Pills } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import * as statsSvc from "../services/stats";
import { useSyncRevision } from "../services/syncRestore";
import { peekArtistMeta, resolveArtistMeta } from "../store/artistMeta";
import { useJournal } from "../store/journal";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { shortTitle } from "../utils/format";
import { tripletToRgb, useCoverRead } from "../utils/palette";
import { coverPalette } from "../utils/coverColor";
import {
  activityDays,
  biggestDay,
  calendarWeeks,
  creditArtists,
  creditNames,
  fmtHours,
  isoDay,
  journalReplay,
  mergeWeeklyReplay,
  peakHour,
  periodRange,
  streaks,
  vividRgb,
  type ReplayData,
  type ReplayPeriod,
} from "../utils/replayFormat";

const PERIODS: { key: ReplayPeriod; label: string }[] = [
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "year", label: "This year" },
  { key: "all", label: "All time" },
];

const hourLabel = (h: number): string =>
  new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });

const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, opts);

function periodLabel(period: ReplayPeriod, data: ReplayData | null, now = new Date()): string {
  const month = (d: Date): string => d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  if (period === "week") return "The last seven days";
  if (period === "month") return month(now);
  if (period === "lastMonth") return month(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  if (period === "year") return String(now.getFullYear());
  const first = data?.months[0];
  return first
    ? `Since ${new Date(`${first}-01T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" })}`
    : "All time";
}

const REPLAY_ROW = "__replay__";

function monotonePath(pts: readonly (readonly [number, number])[], low: number, high: number): string {
  const n = pts.length;
  const h = pts[1][0] - pts[0][0];
  const s = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / h);
  const m = pts.map((_, i) =>
    i === 0
      ? s[0]
      : i === n - 1
      ? s[n - 2]
      : (Math.sign(s[i - 1]) + Math.sign(s[i])) *
        Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), Math.abs(s[i - 1] + s[i]) / 4)
  );
  const y = (v: number): number => Math.min(high, Math.max(low, v));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    d += `C${x0 + h / 3},${y(y0 + (m[i] * h) / 3)} ${x1 - h / 3},${y(y1 - (m[i + 1] * h) / 3)} ${x1},${y1}`;
  }
  return d;
}

function DayCurve({ hours }: { hours: number[] }) {
  const W = 260;
  const H = 68;
  const max = Math.max(1, ...hours);
  const pts = hours.map((ms, h) => [((h + 0.5) / 24) * W, H - 2 - (ms / max) * (H - 12)] as const);
  const line = `M0,${pts[0][1]}L${monotonePath(pts, 2, H - 2).slice(1)}L${W},${pts[23][1]}`;
  return (
    <View style={{ marginTop: 14 }}>
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
        <Defs>
          <SvgGradient id="dayGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.35" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </SvgGradient>
        </Defs>
        <Path d={`${line}L${W},${H}L0,${H}Z`} fill="url(#dayGrad)" />
        <Path d={line} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={2} />
      </Svg>
      <View style={styles.hourAxis}>
        {[0, 6, 12, 18].map((h) => (
          <Text key={h} style={styles.hourTick}>
            {hourLabel(h)}
          </Text>
        ))}
      </View>
    </View>
  );
}

const skyAt = (h: number): string =>
  h < 5 ? "84 80 214" : h < 11 ? "38 158 168" : h < 17 ? "58 132 226" : h < 21 ? "222 84 124" : "104 78 206";

export function ReplayScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { contentBottomPadding } = useFloatingInsets();
  const journal = useJournal((s) => s.entries);
  const { history, liked, playlists } = useLibrary();
  const playQueue = usePlayer((s) => s.playQueue);
  const currentPlayingId = usePlayer((s) => (s.playing ? s.queue[s.index]?.id ?? null : null));

  const [period, setPeriod] = useState<ReplayPeriod>("month");
  const [artistThumbs, setArtistThumbs] = useState<Record<string, string>>({});
  const [calMonthOffset, setCalMonthOffset] = useState(0);
  const [selectedDayTip, setSelectedDayTip] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const statsVersion = useSyncRevision((s) => s.statsVersion);
  const cardRef = useRef<ViewShotRef>(null);

  useEffect(() => {
    setCalMonthOffset(period === "lastMonth" ? 1 : 0);
    setSelectedDayTip(null);
  }, [period]);

  const allTimeSummary = useMemo<ReplayData | null>(() => {
    try {
      statsSvc.initStats();
      return statsSvc.summary("all");
    } catch {
      return null;
    }
  }, [statsVersion]);

  const statsSummary = useMemo<ReplayData | null>(() => {
    if (period === "week") {
      return mergeWeeklyReplay(journalReplay(journal, Date.now()), allTimeSummary, Date.now());
    }
    try {
      statsSvc.initStats();
      return statsSvc.summary(period);
    } catch {
      return null;
    }
  }, [period, journal, allTimeSummary, statsVersion]);

  const allTimeDays = useMemo(() => {
    return allTimeSummary?.days ?? statsSummary?.days ?? [];
  }, [allTimeSummary, statsSummary]);

  const creditedArtists = useMemo(() => creditArtists(statsSummary?.artists ?? []), [statsSummary]);

  useEffect(() => {
    let alive = true;
    void Promise.all(
      creditedArtists.slice(0, 8).map(async (a) => {
        if (a.thumb || peekArtistMeta(a.name)?.thumb) return;
        const meta = await resolveArtistMeta(a.name);
        if (alive && meta?.thumb) {
          setArtistThumbs((prev) => ({ ...prev, [a.name]: meta.thumb! }));
        }
      })
    );
    return () => {
      alive = false;
    };
  }, [creditedArtists]);

  const artistThumb = (a: ReplayData["artists"][number]): string =>
    a.thumb || artistThumbs[a.name] || peekArtistMeta(a.name)?.thumb || "";

  const topTracks: Track[] = useMemo(() => {
    const known = new Map<string, Track>();
    for (const t of [...playlists.flatMap((p) => p.tracks), ...liked, ...history]) known.set(t.id, t);
    for (const e of journal) if (!known.has(e.track.id)) known.set(e.track.id, e.track);
    return (statsSummary?.tracks ?? []).slice(0, 50).map(
      (t) =>
        known.get(t.id) ?? {
          id: t.id,
          title: t.title,
          artist: t.artist,
          thumb: t.thumb,
          duration: 0,
        }
    );
  }, [statsSummary, history, liked, playlists, journal]);

  const topSong = statsSummary?.tracks[0];
  const topAlbum = statsSummary?.albums[0];
  const coverRead = useCoverRead(topSong?.thumb);
  const colors: [string, string] = useMemo(() => {
    if (!coverRead) return ["68 68 74", "168 168 176"];
    const p = coverPalette(coverRead);
    const toTriplet = (rgb: readonly [number, number, number]) => `${rgb[0]} ${rgb[1]} ${rgb[2]}`;
    return [vividRgb(toTriplet(p.wash), 0.5, 0.36), vividRgb(toTriplet(p.accent), 0.55, 0.48)];
  }, [coverRead]);

  const label = periodLabel(period, statsSummary);
  const hasData = !!statsSummary && statsSummary.totalMs > 0;
  const minutes = Math.round((statsSummary?.totalMs ?? 0) / 60000);
  const peak = statsSummary ? peakHour(statsSummary.hours) : null;
  const totalHourMs = (statsSummary?.hours ?? []).reduce((a, b) => a + b, 0);

  const now = new Date();
  const today = isoDay(now);
  const wide = period === "year" || period === "all";
  const calDate = new Date(now.getFullYear(), now.getMonth() - calMonthOffset, 1, 12);
  const range = wide
    ? periodRange(period, now)
    : {
        from: isoDay(calDate),
        to: isoDay(new Date(calDate.getFullYear(), calDate.getMonth() + 1, 0, 12)),
      };
  const calWeeks = useMemo(
    () => calendarWeeks(range.from, range.to, wide ? statsSummary?.days ?? [] : allTimeDays, today, 1),
    [range.from, range.to, wide, statsSummary?.days, allTimeDays, today]
  );
  const calDays = calWeeks.flat().filter((d): d is NonNullable<typeof d> => !!d && !d.ahead);
  const calMax = Math.max(1, ...calDays.map((d) => d.ms));
  const bestDay = biggestDay(period === "all" ? statsSummary?.days ?? [] : calDays);
  const activeRun = streaks(statsSummary?.days ?? []);

  const captureAndShare = async (saveToPhotos: boolean) => {
    if (!cardRef.current || savingCard) return;
    setSavingCard(true);
    try {
      const uri = await cardRef.current.capture();
      if (saveToPhotos) {
        const perm = await MediaLibrary.requestPermissionsAsync();
        if (!perm.granted) {
          useUI.getState().toast("Photos permission is needed to save the card.", "error");
          return;
        }
        await MediaLibrary.Asset.create(uri);
        useUI.getState().toast("Saved Replay card to Photos", "success");
      } else {
        await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: `GAAN Replay — ${label}` });
      }
    } catch {
      useUI.getState().toast("Couldn't generate Replay card", "error");
    } finally {
      setSavingCard(false);
    }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <View style={styles.header}>
        <Text style={[styles.pageTitle, { color: theme.inkHi }]}>Replay</Text>
        <Text style={{ fontSize: 13.5, color: theme.inkDim, marginTop: 2 }}>{label}</Text>
      </View>

      <View style={{ marginBottom: 18 }}>
        <Pills items={PERIODS} active={period} onSelect={setPeriod} />
      </View>

      {!hasData ? (
        <EmptyState
          icon={Clock3}
          title="Nothing on this record yet"
          body={
            period === "week"
              ? "Your week fills in as you listen — every song counts here."
              : "Play something first — Replay fills in automatically."
          }
        />
      ) : (
        <View style={{ paddingHorizontal: 16, gap: 22 }}>
          {/* Hero Summary */}
          <View style={[styles.heroCard, { backgroundColor: tripletToRgb(colors[0], 0.92) }]}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.eyebrow}>MINUTES LISTENED</Text>
                <Text style={styles.bigMinutes}>{minutes.toLocaleString()}</Text>
                <Text style={styles.heroFacts}>
                  {statsSummary.plays.toLocaleString()} plays · {activeRun.active} {activeRun.active === 1 ? "day" : "days"}
                </Text>
              </View>
              {topSong?.thumb && <Artwork src={topSong.thumb} size={90} radius={12} />}
            </View>

            <View style={{ flexDirection: "row", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
              <Btn
                variant="white"
                icon={Play}
                onPress={() => topTracks.length && playQueue(topTracks, 0, REPLAY_ROW)}
              >
                Play Replay
              </Btn>
              <Btn variant="glass" icon={Share2} onPress={() => setShareOpen(true)}>
                Share Story Card
              </Btn>
            </View>
          </View>

          {/* Peak Artist + Listening Hour */}
          <View style={[styles.linerRow, { flexDirection: width >= 768 ? "row" : "column" }]}>
            {creditedArtists[0] && (
              <Pressable
                onPress={() => {
                  const meta = peekArtistMeta(creditedArtists[0].name);
                  if (meta?.id) useUI.getState().navigate({ name: "artist", param: meta.id });
                  else {
                    useUI.getState().setSearchQuery(creditedArtists[0].name);
                    useUI.getState().navigate({ name: "search" });
                  }
                }}
                style={[styles.linerCard, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}
              >
                <Text style={[styles.eyebrow, { color: theme.inkFaint }]}>TOP ARTIST</Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 }}>
                  <Artwork src={artistThumb(creditedArtists[0])} size={72} radius={36} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 19, fontWeight: "800", color: theme.inkHi }} numberOfLines={2}>
                      {creditedArtists[0].name}
                    </Text>
                    <Text style={{ fontSize: 13, color: theme.inkDim, marginTop: 2 }}>
                      {fmtHours(creditedArtists[0].ms)} · {creditedArtists[0].plays} plays
                    </Text>
                  </View>
                </View>
              </Pressable>
            )}

            {peak !== null && (
              <View style={[styles.linerCard, { backgroundColor: tripletToRgb(skyAt(peak), 0.92) }]}>
                <Text style={styles.eyebrow}>YOUR HOUR</Text>
                <Text style={{ fontSize: 24, fontWeight: "900", color: "#ffffff", marginTop: 6 }}>
                  {hourLabel(peak)}
                </Text>
                <Text style={{ fontSize: 13, color: "rgba(255,255,255,0.78)", marginTop: 2 }}>
                  {Math.max(1, Math.round((statsSummary.hours[peak] / Math.max(1, totalHourMs)) * 100))}% of your listening
                </Text>
                <DayCurve hours={statsSummary.hours} />
              </View>
            )}
          </View>

          {/* Top 10 Songs */}
          <View>
            <Text style={[styles.secHead, { color: theme.inkHi }]}>Top songs</Text>
            <View style={{ gap: 8 }}>
              {statsSummary.tracks.slice(0, 10).map((t, i) => {
                const topMs = Math.max(1, statsSummary.tracks[0]?.ms ?? 1);
                const pct = Math.max(6, Math.round((t.ms / topMs) * 100));
                const active = currentPlayingId === t.id;
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => topTracks.length && playQueue(topTracks, i, REPLAY_ROW)}
                    style={[styles.songRow, { backgroundColor: active ? theme.selectedTint : theme.elevated }]}
                  >
                    <Text style={[styles.rankText, { color: i === 0 ? theme.inkHi : theme.inkFaint }]}>
                      {String(i + 1).padStart(2, "0")}
                    </Text>
                    <Artwork src={t.thumb} size={46} radius={8} />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: active ? theme.accent : theme.inkHi }} numberOfLines={1}>
                        {shortTitle(t.title)}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.inkDim }} numberOfLines={1}>
                        {t.artist}
                      </Text>
                      <View style={[styles.meterTrack, { backgroundColor: theme.inkGhost }]}>
                        <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: tripletToRgb(colors[1]) }]} />
                      </View>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkHi }}>{fmtHours(t.ms)}</Text>
                      <Text style={{ fontSize: 11, color: theme.inkFaint }}>{t.plays} plays</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Top Artists Circles */}
          {creditedArtists.length > 0 && (
            <View>
              <Text style={[styles.secHead, { color: theme.inkHi }]}>Top artists</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
                {creditedArtists.slice(0, 8).map((ar, idx) => (
                  <Pressable
                    key={ar.name}
                    onPress={() => {
                      const meta = peekArtistMeta(ar.name);
                      if (meta?.id) useUI.getState().navigate({ name: "artist", param: meta.id });
                      else {
                        useUI.getState().setSearchQuery(ar.name);
                        useUI.getState().navigate({ name: "search" });
                      }
                    }}
                    style={{ width: 116, alignItems: "center", gap: 6 }}
                  >
                    <Artwork src={artistThumb(ar)} size={104} radius={52} />
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.inkHi, textAlign: "center" }} numberOfLines={1}>
                      {idx + 1}. {ar.name}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.inkFaint }}>{fmtHours(ar.ms)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Counts + Calendar */}
          <View style={[styles.calCard, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
            <View style={styles.countsStrip}>
              <View style={styles.countCell}>
                <Text style={[styles.countNum, { color: theme.inkHi }]}>{statsSummary.counts?.tracks ?? statsSummary.tracks.length}</Text>
                <Text style={{ fontSize: 12, color: theme.inkDim }}>Songs</Text>
              </View>
              <View style={styles.countCell}>
                <Text style={[styles.countNum, { color: theme.inkHi }]}>{statsSummary.counts?.artists ?? creditedArtists.length}</Text>
                <Text style={{ fontSize: 12, color: theme.inkDim }}>Artists</Text>
              </View>
              <View style={styles.countCell}>
                <Text style={[styles.countNum, { color: theme.inkHi }]}>{statsSummary.counts?.albums ?? statsSummary.albums.length}</Text>
                <Text style={{ fontSize: 12, color: theme.inkDim }}>Albums</Text>
              </View>
            </View>

            {bestDay && (
              <Text style={{ fontSize: 13.5, color: theme.inkHi, fontWeight: "700", marginTop: 10 }}>
                Biggest day: {dayLabel(bestDay.date, { weekday: "short", month: "short", day: "numeric" })} ({fmtHours(bestDay.ms)})
              </Text>
            )}

            {!wide && (
              <View style={styles.calNav}>
                <Pressable onPress={() => setCalMonthOffset((o) => o + 1)} hitSlop={8} style={styles.navIconBtn}>
                  <ChevronLeft size={18} color={theme.inkHi} />
                </Pressable>
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.inkHi }}>
                  {calDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                </Text>
                <Pressable
                  disabled={calMonthOffset === 0}
                  onPress={() => setCalMonthOffset((o) => Math.max(0, o - 1))}
                  hitSlop={8}
                  style={[styles.navIconBtn, { opacity: calMonthOffset === 0 ? 0.3 : 1 }]}
                >
                  <ChevronRight size={18} color={theme.inkHi} />
                </Pressable>
              </View>
            )}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 8 }}>
              <View style={{ flexDirection: "row", gap: 4 }}>
                {calWeeks.map((week, wi) => (
                  <View key={wi} style={{ gap: 4 }}>
                    {week.map((d, di) => {
                      if (!d) return <View key={di} style={styles.heatCellEmpty} />;
                      const intensity = d.ahead ? 0 : d.ms > 0 ? Math.min(4, Math.ceil((d.ms / calMax) * 4)) : 0;
                      const bg = d.ahead
                        ? "transparent"
                        : intensity === 0
                        ? theme.panel
                        : intensity === 1
                        ? tripletToRgb(colors[1], 0.25)
                        : intensity === 2
                        ? tripletToRgb(colors[1], 0.5)
                        : intensity === 3
                        ? tripletToRgb(colors[1], 0.78)
                        : tripletToRgb(colors[1], 1);
                      return (
                        <Pressable
                          key={d.date}
                          onPress={() =>
                            setSelectedDayTip(
                              `${dayLabel(d.date, { weekday: "short", month: "short", day: "numeric" })} · ${
                                d.ms > 0 ? fmtHours(d.ms) : "no listening"
                              }`
                            )
                          }
                          style={[
                            styles.heatCell,
                            {
                              backgroundColor: bg,
                              borderColor: d.date === bestDay?.date ? "#ffffff" : "transparent",
                              borderWidth: d.date === bestDay?.date ? 1 : 0,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>

            {!!selectedDayTip && (
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.accent, marginTop: 4 }}>
                {selectedDayTip}
              </Text>
            )}
          </View>
        </View>
      )}

      {/* Share Story Card Preview & Save Modal */}
      {shareOpen && statsSummary && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setShareOpen(false)}>
          <SafeAreaView style={[styles.shareRoot, { backgroundColor: theme.base }]}>
            <View style={styles.shareHead}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: theme.inkHi }}>Share your Replay</Text>
              <Pressable onPress={() => setShareOpen(false)} style={styles.navIconBtn}>
                <X size={22} color={theme.inkHi} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.shareBody}>
              <View style={styles.cardShadow}>
                <ReplayStoryCard
                  ref={cardRef}
                  periodLabel={label}
                  colors={colors}
                  sleeve={topAlbum?.thumb}
                  label={topSong?.thumb}
                  minutes={minutes}
                  plays={statsSummary.plays}
                  activeDays={activeRun.active}
                  streak={activeRun.longest}
                  songs={statsSummary.tracks.slice(0, 5).map((t) => ({
                    title: shortTitle(t.title),
                    artist: t.artist,
                    thumb: t.thumb,
                  }))}
                  artists={creditedArtists.slice(0, 5).map((a) => ({
                    name: a.name,
                    thumb: artistThumb(a),
                    detail: fmtHours(a.ms),
                  }))}
                />
              </View>

              <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
                <Btn variant="white" icon={Share2} loading={savingCard} onPress={() => void captureAndShare(false)}>
                  Share Image
                </Btn>
                <Btn variant="glass" icon={Download} loading={savingCard} onPress={() => void captureAndShare(true)}>
                  Save to Photos
                </Btn>
              </View>
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 120,
  },
  header: {
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -0.9,
  },
  heroCard: {
    borderRadius: RADII.xl,
    padding: 20,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.5,
    color: "rgba(255,255,255,0.72)",
  },
  bigMinutes: {
    fontSize: 48,
    fontWeight: "900",
    letterSpacing: -2,
    color: "#ffffff",
    marginTop: 2,
  },
  heroFacts: {
    fontSize: 14,
    fontWeight: "600",
    color: "rgba(255,255,255,0.84)",
  },
  linerRow: {
    gap: 12,
  },
  linerCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
  },
  hourAxis: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  hourTick: {
    fontSize: 10.5,
    color: "rgba(255,255,255,0.62)",
  },
  secHead: {
    fontSize: 20,
    fontWeight: "800",
    marginBottom: 10,
  },
  songRow: {
    borderRadius: RADII.md,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rankText: {
    width: 24,
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  meterTrack: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
    marginTop: 3,
  },
  meterFill: {
    height: "100%",
    borderRadius: 2,
  },
  calCard: {
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 6,
  },
  countsStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  countCell: {
    flex: 1,
    alignItems: "center",
  },
  countNum: {
    fontSize: 26,
    fontWeight: "900",
  },
  calNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  navIconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  heatCell: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  heatCellEmpty: {
    width: 14,
    height: 14,
  },
  shareRoot: {
    flex: 1,
  },
  shareHead: {
    paddingHorizontal: 18,
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shareBody: {
    alignItems: "center",
    paddingVertical: 14,
    paddingBottom: 40,
  },
  cardShadow: {
    borderRadius: RADII.lg,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 12,
  },
});
