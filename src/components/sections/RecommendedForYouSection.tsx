/**
 * RecommendedForYouSection — personalized tracks & mixes computed from real listening history,
 * likes, and artist/genre affinity in useHomeFeed().
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { reloadHomeFeed, useHomeFeed } from "../../services/recs/feed";
import type { SectionItem } from "../../services/recs/sections";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import { AlbumCard, ArtistCard, PlaylistCard, SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { homeTrackMenu, MixCard, RadioCard, SideCard } from "../recCards";
import { HorizontalShelf } from "./HorizontalShelf";

type RecShelfEntry =
  | SectionItem
  | { style: "yt-playlist"; id: string; playlist: NonNullable<import("../../types").HomeItem["playlist"]> };

export function RecommendedForYouSection() {
  const { sections, profile } = useHomeFeed();
  const navigate = useUI((s) => s.navigate);

  const todaySec = useMemo(() => sections.find((s) => s.id === "recommended-today"), [sections]);
  const mixesSec = useMemo(() => sections.find((s) => s.id === "your-mixes"), [sections]);
  const dustSec = useMemo(() => sections.find((s) => s.id === "dust-off"), [sections]);

  const items = useMemo<RecShelfEntry[]>(() => {
    const base: RecShelfEntry[] = [
      ...(todaySec?.items ?? []),
      ...(mixesSec?.items ?? []),
      ...(dustSec?.items ?? []),
    ];
    if (base.length > 0) return base.slice(0, 18);

    // Cold-start fallback from real YTM home feed items
    const ytFallback: RecShelfEntry[] = [];
    for (const s of sections) {
      if (s.layout === "yt-shelf" && s.shelf) {
        for (const it of s.shelf.items) {
          if (it.kind === "track" && it.track) ytFallback.push({ style: "track", track: it.track });
          else if (it.kind === "album" && it.album) ytFallback.push({ style: "album", album: it.album });
          else if (it.kind === "playlist" && it.playlist) {
            ytFallback.push({ style: "yt-playlist", id: it.playlist.id, playlist: it.playlist });
          }
          if (ytFallback.length >= 16) break;
        }
      }
      if (ytFallback.length >= 16) break;
    }
    return ytFallback;
  }, [todaySec, mixesSec, dustSec, sections]);

  const loading = !profile && sections.length === 0;
  if (!loading && items.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={todaySec?.title ?? "Recommended for you"}
        subtitle={todaySec?.subtitle ?? "Tailored to your listening taste"}
        onSeeAll={() => navigate({ name: "explore" })}
      />
      <HorizontalShelf
        data={items}
        loading={loading}
        itemWidth={152}
        onRetry={() => reloadHomeFeed()}
        keyExtractor={(item, i) => {
          if (item.style === "track") return `rec-t-${item.track.id}-${i}`;
          if (item.style === "album") return `rec-al-${item.album.id}-${i}`;
          if (item.style === "artist") return `rec-ar-${item.artist.id}-${i}`;
          return `rec-${item.style}-${item.id}-${i}`;
        }}
        renderItem={({ item }) => {
          switch (item.style) {
            case "track":
              return <SongCard track={item.track} menu={() => homeTrackMenu(item.track)} />;
            case "album":
              return <AlbumCard album={item.album} />;
            case "artist":
              return <ArtistCard artist={item.artist} />;
            case "mix":
              return <MixCard item={item} />;
            case "side":
              return <SideCard item={item} />;
            case "radio":
              return <RadioCard item={item} />;
            case "yt-playlist":
              return <PlaylistCard playlist={item.playlist} />;
            default:
              return null;
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
