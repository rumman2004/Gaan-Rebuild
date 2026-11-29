/**
 * Personalized Home Feed Screen — ported from SOURCE src/views/HomeView.tsx.
 * Features StreakChip, Pull-to-Refresh (`reloadHomeFeed`), Quick-Resume Tiles (`tiles`),
 * Moods (`moods`), Mixes, Radios, Sides, Artist Circles, Eyebrow Sections, Record Crates,
 * TrackColumns (`list`), and YT Shelves (`yt-shelf`).
 */
import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Play } from "lucide-react-native";
import { AlbumCard, ArtistCard, HomeShelfView, TrackCard } from "../components/Cards";
import { Crate } from "../components/Crate";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { EyebrowHeader, homeTrackMenu, MixCard, RadioCard, SideCard, TrackColumns } from "../components/recCards";
import { StreakChip } from "../components/Streak";
import { Artwork, Shelf, ShelfScroller, ShelfSkeleton } from "../components/primitives";
import { historyMenuItems } from "../services/actions";
import { reloadHomeFeed, useHomeFeed } from "../services/recs/feed";
import type { HomeSection } from "../services/recs/sections";
import { useHomeEngagement } from "../store/homeEngagement";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { shortTitle } from "../utils/format";

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function QuickTile({ track, tileWidth, onTap }: { track: Track; tileWidth: number; onTap: () => void }) {
  const theme = useTheme();
  const playQueue = usePlayer((s) => s.playQueue);
  const open = () => {
    onTap();
    playQueue([track], 0);
  };

  return (
    <Pressable
      onPress={open}
      onLongPress={() => useUI.getState().openContextMenu(0, 0, historyMenuItems(track))}
      accessibilityRole="button"
      accessibilityLabel={`${track.title} by ${track.artist}`}
      style={({ pressed }) => [
        styles.tile,
        {
          width: tileWidth,
          backgroundColor: theme.elevated,
          opacity: pressed ? 0.84 : 1,
        },
      ]}
    >
      <Artwork src={track.thumb} size={60} radius={0} iconSize={20} />
      <View style={styles.tileText}>
        <Text style={[styles.tileTitle, { color: theme.inkHi }]} numberOfLines={2}>
          {shortTitle(track.title)}
        </Text>
        <Text style={[styles.tileArtist, { color: theme.inkFaint }]} numberOfLines={1}>
          {track.artist}
        </Text>
      </View>
      <View style={[styles.tilePlay, { backgroundColor: theme.primary }]}>
        <Play size={14} color={theme.onPrimary} fill={theme.onPrimary} />
      </View>
    </Pressable>
  );
}

function MoodChips({ moods, onTap }: { moods: string[]; onTap: () => void }) {
  const theme = useTheme();
  const setQuery = useUI((s) => s.setSearchQuery);
  const navigate = useUI((s) => s.navigate);

  return (
    <View style={styles.moodWrap}>
      {moods.map((mood) => (
        <Pressable
          key={mood}
          onPress={() => {
            onTap();
            setQuery(mood);
            navigate({ name: "search" });
          }}
          accessibilityRole="button"
          accessibilityLabel={mood}
          style={({ pressed }) => [
            styles.moodChip,
            { backgroundColor: theme.elevated, opacity: pressed ? 0.78 : 1 },
          ]}
        >
          <Text style={[styles.moodLabel, { color: theme.inkHi }]}>{mood}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function SectionView({ section, containerWidth }: { section: HomeSection; containerWidth: number }) {
  const navigate = useUI((s) => s.navigate);
  const recordTap = () => useHomeEngagement.getState().tap(section.kind);

  if (section.layout === "yt-shelf" && section.shelf) {
    return (
      <ErrorBoundary>
        <Pressable onPressIn={recordTap}>
          <HomeShelfView shelf={section.shelf} />
        </Pressable>
      </ErrorBoundary>
    );
  }

  if (section.layout === "crate" && section.playlists?.length) {
    return (
      <ErrorBoundary>
        <Pressable onPressIn={recordTap}>
          <Crate title={section.title} playlists={section.playlists} />
        </Pressable>
      </ErrorBoundary>
    );
  }

  const renderBody = () => {
    if (section.layout === "tiles") {
      const tileTracks = section.items.flatMap((it) => (it.style === "track" ? [it.track] : []));
      const cols = containerWidth >= 768 ? 3 : 2;
      const gap = 10;
      const tileWidth = Math.max(140, Math.floor((containerWidth - 32 - gap * (cols - 1)) / cols));
      return (
        <View style={[styles.tileGrid, { gap }]}>
          {tileTracks.map((t) => (
            <QuickTile key={t.id} track={t} tileWidth={tileWidth} onTap={recordTap} />
          ))}
        </View>
      );
    }
    if (section.layout === "moods") {
      return <MoodChips moods={section.moods ?? []} onTap={recordTap} />;
    }
    if (section.layout === "list") {
      return (
        <TrackColumns
          items={section.items.flatMap((it) => (it.style === "track" ? [it] : []))}
        />
      );
    }
    return (
      <ShelfScroller>
        {section.items.map((item, i) => {
          const key = `${section.id}-${item.style}-${i}`;
          switch (item.style) {
            case "track":
              return <TrackCard key={key} track={item.track} menu={() => homeTrackMenu(item.track)} />;
            case "album":
              return <AlbumCard key={key} album={item.album} />;
            case "artist":
              return <ArtistCard key={key} artist={item.artist} />;
            case "mix":
              return <MixCard key={key} item={item} />;
            case "side":
              return <SideCard key={key} item={item} />;
            case "radio":
              return <RadioCard key={key} item={item} />;
            default:
              return null;
          }
        })}
      </ShelfScroller>
    );
  };

  const body = renderBody();

  return (
    <ErrorBoundary>
      <View style={styles.section} onTouchStart={recordTap}>
        {section.eyebrow ? (
          <>
            <EyebrowHeader
              eyebrow={section.eyebrow}
              onOpen={() => {
                recordTap();
                const id = section.eyebrow?.artistId;
                if (id) navigate({ name: "artist", param: id });
                else {
                  useUI.getState().setSearchQuery(section.eyebrow?.name ?? section.title);
                  navigate({ name: "search" });
                }
              }}
            />
            {body}
          </>
        ) : (
          <Shelf title={section.title} subtitle={section.subtitle}>
            {body}
          </Shelf>
        )}
      </View>
    </ErrorBoundary>
  );
}

export function HomeScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { sections, profile } = useHomeFeed();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = () => {
    setRefreshing(true);
    reloadHomeFeed();
    setTimeout(() => setRefreshing(false), 750);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} colors={[theme.primary]} />
      }
    >
      <View style={styles.heroRow}>
        <Text style={[styles.greeting, { color: theme.inkHi }]}>{greeting()}</Text>
        <StreakChip />
      </View>

      {sections.map((sec) => (
        <SectionView key={sec.id} section={sec} containerWidth={width} />
      ))}

      {!profile && (
        <>
          <ShelfSkeleton />
          <ShelfSkeleton />
          <ShelfSkeleton />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 120,
  },
  heroRow: {
    paddingHorizontal: 16,
    marginBottom: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 10,
  },
  greeting: {
    fontSize: 30,
    fontWeight: "900",
    letterSpacing: -0.9,
  },
  section: {
    marginBottom: 24,
  },
  tileGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 16,
  },
  tile: {
    height: 60,
    borderRadius: RADII.sm,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingRight: 10,
  },
  tileText: {
    flex: 1,
    minWidth: 0,
  },
  tileTitle: {
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 16,
  },
  tileArtist: {
    fontSize: 11.5,
    marginTop: 2,
  },
  tilePlay: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  moodWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingHorizontal: 16,
  },
  moodChip: {
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADII.pill,
    justifyContent: "center",
  },
  moodLabel: {
    fontSize: 13.5,
    fontWeight: "600",
  },
});
