/**
 * Time-Synced Karaoke & Plain Lyrics View — ported from SOURCE src/components/SyncedLyrics.tsx.
 * Features active-line auto-centering, 12fps word-by-word highlighting when active, depth falloff,
 * backing vocals & romanized subtitles, gap breathing dots, and tap-to-seek.
 */
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Animated,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { useTheme } from "../theme";
import type { LyricsResult, SyncedLyricWord } from "../types";
import { LYRICS_LOADING_LINES, pickLyricsLine, visibleLyricLines } from "../utils/lyricsLines";
import { romanize } from "../utils/romanize";

type LyricsVariant = "compact" | "large" | "hero";

function resolveWordSpans(
  words: SyncedLyricWord[],
  t0: number,
  t1: number
): Array<{ start: number; end: number }> {
  const n = words.length || 1;
  const sane =
    words.length > 0 &&
    words.every((w) => w.end > w.start && w.start >= t0 - 0.25 && w.end <= t1 + 0.5);
  if (sane) {
    return words.map((w) => ({
      start: Math.max(t0, w.start),
      end: Math.min(t1, Math.max(w.start + 0.04, w.end)),
    }));
  }
  return words.map((_, i) => ({
    start: t0 + ((t1 - t0) * i) / n,
    end: t0 + ((t1 - t0) * (i + 1)) / n,
  }));
}

function lineTypography(variant: LyricsVariant) {
  switch (variant) {
    case "hero":
      return { fontSize: 30, lineHeight: 38, subFontSize: 16, subLineHeight: 22 };
    case "large":
      return { fontSize: 27, lineHeight: 35, subFontSize: 15, subLineHeight: 21 };
    default:
      return { fontSize: 21, lineHeight: 28, subFontSize: 13.5, subLineHeight: 19 };
  }
}

function WordLine({
  words,
  spans,
  variant,
  offset,
  activeColor,
  dimColor,
}: {
  words: SyncedLyricWord[];
  spans: Array<{ start: number; end: number }>;
  variant: LyricsVariant;
  offset: number;
  activeColor: string;
  dimColor: string;
}) {
  const playing = usePlayer((s) => s.playing);
  const storePos = usePlayer((s) => s.position);
  const [livePos, setLivePos] = useState(storePos);
  const lastSyncRef = useRef({ pos: storePos, at: Date.now() });
  const [appState, setAppState] = useState(AppState.currentState);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => setAppState(next));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    lastSyncRef.current = { pos: storePos, at: Date.now() };
    setLivePos(storePos);
  }, [storePos]);

  useEffect(() => {
    if (!playing || appState !== "active") return;
    const rate = useSettings.getState().playbackSpeed || 1;
    const id = setInterval(() => {
      const elapsed = ((Date.now() - lastSyncRef.current.at) / 1000) * rate;
      setLivePos(lastSyncRef.current.pos + elapsed);
    }, 80);
    return () => clearInterval(id);
  }, [playing, appState]);

  const pos = livePos - offset;
  const typo = lineTypography(variant);

  return (
    <Text style={[styles.lineText, { fontSize: typo.fontSize, lineHeight: typo.lineHeight }]}>
      {words.map((w, i) => {
        const span = spans[i] ?? { start: w.start, end: w.end };
        const lit = pos >= span.start + (span.end - span.start) * 0.25;
        return (
          <Text key={i} style={{ color: lit ? activeColor : dimColor }}>
            {i > 0 ? " " : ""}
            {w.text}
          </Text>
        );
      })}
    </Text>
  );
}

function GapDots({ active, color }: { active: boolean; color: string }) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    if (!active) {
      pulse.setValue(0.45);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 600, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);

  return (
    <View style={styles.dotsRow}>
      {[0, 1, 2].map((d) => (
        <Animated.View
          key={d}
          style={[styles.dot, { backgroundColor: color, opacity: active ? pulse : 0.4 }]}
        />
      ))}
    </View>
  );
}

export function SyncedLyricsView({
  lyrics,
  loading,
  large = false,
  hero = false,
  offset = 0,
  trackKey,
  lightOnDark = false,
}: {
  lyrics: LyricsResult | null;
  loading: boolean;
  large?: boolean;
  hero?: boolean;
  offset?: number;
  trackKey?: string;
  lightOnDark?: boolean;
}) {
  const theme = useTheme();
  const variant: LyricsVariant = hero ? "hero" : large ? "large" : "compact";
  const typo = lineTypography(variant);
  const position = usePlayer((s) => s.position);
  const seek = usePlayer((s) => s.seek);
  const syncedOn = useSettings((s) => s.syncedLyrics);
  const romanOn = useSettings((s) => s.romanizeLyrics);
  const reduceMotion = useSettings((s) => s.reduceAnimation);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const lineOffsetsRef = useRef<Record<number, number>>({});
  const viewportHeightRef = useRef(360);
  const userScrolledUntilRef = useRef(0);

  const loadingPhrase = useMemo(() => pickLyricsLine(LYRICS_LOADING_LINES), [trackKey]);
  const synced = lyrics?.synced ?? null;
  const lines = useMemo(() => (synced ? visibleLyricLines(synced) : null), [synced]);

  const staticText = useMemo(() => {
    if (lyrics?.plain && lyrics.plain.trim()) return lyrics.plain.trim();
    const fromSynced = (lines ?? [])
      .map((l) => l.text.trim())
      .filter((t) => t.length > 0)
      .join("\n")
      .trim();
    return fromSynced || null;
  }, [lyrics, lines]);

  const lyricPos = position - offset;

  const activeIndex = useMemo(() => {
    if (!lines) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= lyricPos + 0.35) idx = i;
      else break;
    }
    return idx;
  }, [lines, lyricPos]);

  useEffect(() => {
    lineOffsetsRef.current = {};
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [trackKey, lyrics]);

  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < userScrolledUntilRef.current) return;
    const y = lineOffsetsRef.current[activeIndex];
    if (y == null) return;
    const target = Math.max(0, y - viewportHeightRef.current * 0.36);
    scrollRef.current?.scrollTo({ y: target, animated: !reduceMotion });
  }, [activeIndex, reduceMotion]);

  const fgActive = lightOnDark ? "#ffffff" : theme.inkHi;
  const fgDim = lightOnDark ? "rgba(255,255,255,0.34)" : theme.inkFaint;

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <Text style={[styles.loadingPhrase, { color: fgActive, opacity: 0.65 }]}>{loadingPhrase}</Text>
      </View>
    );
  }

  if (!lyrics || !staticText) {
    return (
      <View style={styles.centerBox}>
        <Text style={{ fontSize: 15, color: fgDim, textAlign: "center" }}>
          No lyrics available for this track.
        </Text>
      </View>
    );
  }

  if (synced && syncedOn && lines?.length) {
    return (
      <ScrollView
        ref={scrollRef}
        onLayout={(e) => {
          viewportHeightRef.current = Math.max(200, e.nativeEvent.layout.height);
        }}
        onScrollBeginDrag={() => {
          userScrolledUntilRef.current = Date.now() + 4500;
        }}
        onMomentumScrollEnd={(_e: NativeSyntheticEvent<NativeScrollEvent>) => {
          userScrolledUntilRef.current = Date.now() + 3500;
        }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.syncedList}
      >
        {lines.map((line, i) => {
          const active = i === activeIndex;
          const dist = Math.min(4, Math.abs(i - activeIndex));
          const past = i < activeIndex;
          const opacity = active ? 1 : [1, 0.52, 0.34, 0.22, 0.14][dist] * (past ? 0.72 : 1);

          if (line.gap) {
            return (
              <View
                key={`${line.time}-${i}`}
                onLayout={(e) => {
                  lineOffsetsRef.current[i] = e.nativeEvent.layout.y;
                }}
                style={{ paddingVertical: 8, opacity: Math.max(0.18, opacity) }}
              >
                <GapDots active={active} color={fgActive} />
              </View>
            );
          }

          const wordSynced = active && (line.words?.length ?? 0) > 0;
          let spans: Array<{ start: number; end: number }> = [];
          if (wordSynced && line.words) {
            const ws = line.words;
            const nextTime = lines[i + 1]?.time;
            let t1 = nextTime ?? line.time + 4;
            const lastEnd = ws[ws.length - 1].end;
            if (lastEnd > line.time) t1 = Math.min(t1, Math.max(lastEnd, line.time + 1));
            if (t1 <= line.time) t1 = line.time + 3;
            spans = resolveWordSpans(ws, line.time, t1);
          }

          const roman = romanOn ? line.roman ?? romanize(line.text) : null;

          return (
            <Pressable
              key={`${line.time}-${i}`}
              onLayout={(e) => {
                lineOffsetsRef.current[i] = e.nativeEvent.layout.y;
              }}
              onPress={() => {
                userScrolledUntilRef.current = 0;
                seek(Math.max(0, line.time + offset - 0.15));
              }}
              accessibilityRole="button"
              accessibilityLabel={`Seek to ${line.text}`}
              style={{ opacity, paddingVertical: 6 }}
            >
              {wordSynced && line.words ? (
                <WordLine
                  words={line.words}
                  spans={spans}
                  variant={variant}
                  offset={offset}
                  activeColor={fgActive}
                  dimColor={fgDim}
                />
              ) : (
                <Text
                  style={[
                    styles.lineText,
                    {
                      color: active ? fgActive : lightOnDark ? "rgba(255,255,255,0.72)" : theme.ink,
                      fontSize: typo.fontSize,
                      lineHeight: typo.lineHeight,
                    },
                  ]}
                >
                  {line.text}
                </Text>
              )}
              {!!line.bg && (
                <Text
                  style={[
                    styles.subLine,
                    { color: lightOnDark ? "rgba(255,255,255,0.62)" : theme.inkDim, fontSize: typo.subFontSize, lineHeight: typo.subLineHeight },
                  ]}
                >
                  {line.bg.text}
                </Text>
              )}
              {!!roman && (
                <Text
                  style={[
                    styles.subLine,
                    { color: lightOnDark ? "rgba(255,255,255,0.56)" : theme.inkFaint, fontSize: typo.subFontSize, lineHeight: typo.subLineHeight },
                  ]}
                >
                  {roman}
                </Text>
              )}
            </Pressable>
          );
        })}
        {!!lyrics.source && (
          <Text style={{ paddingTop: 18, fontSize: 12, fontWeight: "600", color: fgDim }}>
            Lyrics from {lyrics.source}
          </Text>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.plainBox}>
      <Text style={[styles.plainText, { color: lightOnDark ? "rgba(255,255,255,0.86)" : theme.ink }]}>
        {staticText}
      </Text>
      {!!lyrics.source && (
        <Text style={{ paddingTop: 18, fontSize: 12, fontWeight: "600", color: fgDim }}>
          Lyrics from {lyrics.source}
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  loadingPhrase: {
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  syncedList: {
    paddingHorizontal: 22,
    paddingTop: 32,
    paddingBottom: 140,
    gap: 10,
  },
  lineText: {
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  subLine: {
    marginTop: 4,
    fontWeight: "700",
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  plainBox: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 80,
  },
  plainText: {
    fontSize: 16,
    lineHeight: 28,
  },
});
