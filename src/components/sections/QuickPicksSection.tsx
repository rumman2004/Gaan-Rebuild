/**
 * QuickPicksSection — 2-column grid (3 on tablet) of the user's most-played or pinned songs for 1-tap play.
 */
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { useHomeFeed } from "../../services/recs/feed";
import { useHomeEngagement } from "../../store/homeEngagement";
import { useLibrary } from "../../store/library";
import { usePlayer, useTrackPlayback } from "../../store/player";
import { tintHoverHandlers, useUI } from "../../store/ui";
import { RADII, SPACING, useTheme } from "../../theme";
import type { Track } from "../../types";
import { shortTitle } from "../../utils/format";
import { ErrorBoundary } from "../ErrorBoundary";
import { SectionHeader } from "../layout/SectionHeader";
import { Artwork, EqBars } from "../primitives";
import { homeTrackMenu } from "../recCards";
import { RowSkeleton } from "../ui/Skeleton";

function QuickPickTile({ track, tileWidth }: { track: Track; tileWidth: number }) {
  const theme = useTheme();
  const playTrack = usePlayer((s) => s.playTrack);
  const state = useTrackPlayback(track.id);
  const tint = tintHoverHandlers(track.thumb);

  return (
    <Pressable
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        useHomeEngagement.getState().tap("quick-picks");
        void playTrack(track);
      }}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        useUI.getState().openContextMenu(0, 0, homeTrackMenu(track));
      }}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      style={({ pressed }) => [
        styles.tile,
        {
          width: tileWidth,
          backgroundColor: state !== null ? theme.selectedTint : theme.panel,
          borderColor: theme.hairlineColor,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Artwork src={track.thumb} size={46} radius={RADII.sm} iconSize={16} />
      <View style={styles.meta}>
        <Text style={[styles.title, { color: state !== null ? theme.accent : theme.inkHi }]} numberOfLines={1}>
          {shortTitle(track.title)}
        </Text>
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {track.artist}
        </Text>
      </View>
      {state === "playing" ? (
        <View style={{ paddingRight: 6 }}>
          <EqBars size={13} />
        </View>
      ) : null}
    </Pressable>
  );
}

export function QuickPicksSection() {
  const { width } = useWindowDimensions();
  const { sections, profile } = useHomeFeed();
  const liked = useLibrary((s) => s.liked);
  const history = useLibrary((s) => s.history);
  const navigate = useUI((s) => s.navigate);

  const tracks = useMemo<Track[]>(() => {
    const out: Track[] = [];
    const seen = new Set<string>();
    const add = (t: Track) => {
      if (seen.has(t.id)) return;
      seen.add(t.id);
      out.push(t);
    };
    const heavy = profile?.heavyRotation ?? [];
    for (const h of heavy) {
      add(h.track);
      if (out.length >= 6) return out;
    }
    const jump = sections.find((s) => s.id === "jump-back-in");
    if (jump) {
      for (const it of jump.items) {
        if (it.style === "track") add(it.track);
        if (out.length >= 6) return out;
      }
    }
    for (const t of [...history, ...liked]) {
      add(t);
      if (out.length >= 6) return out;
    }
    return out;
  }, [profile, sections, history, liked]);

  const loading = !profile && sections.length === 0 && tracks.length === 0;
  if (!loading && tracks.length < 2) return null;

  const cols = width >= 768 ? 3 : 2;
  const gap = 10;
  const tileWidth = Math.max(140, Math.floor((width - SPACING.lg * 2 - gap * (cols - 1)) / cols));

  return (
    <ErrorBoundary>
      <View style={styles.section}>
        <SectionHeader
          title="Quick picks"
          subtitle="Instant playback from your top rotation"
          onSeeAll={() => navigate({ name: "replay" })}
        />
        {loading ? (
          <RowSkeleton count={3} />
        ) : (
          <View style={[styles.grid, { gap }]}>
            {tracks.map((t) => (
              <QuickPickTile key={t.id} track={t} tileWidth={tileWidth} />
            ))}
          </View>
        )}
      </View>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: SPACING.lg,
  },
  tile: {
    minHeight: 60,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 7,
    paddingRight: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  meta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  sub: {
    fontSize: 11.5,
  },
});
