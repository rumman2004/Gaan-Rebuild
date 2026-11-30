/**
 * YtmDiscoverSection — preserves any live YTM crates, recommended stations,
 * and extra YTM home shelves from useHomeFeed() not duplicated above.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useHomeFeed } from "../../services/recs/feed";
import { useHomeEngagement } from "../../store/homeEngagement";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import { ErrorBoundary } from "../ErrorBoundary";
import { AlbumCard, ArtistCard, PlaylistCard, SongCard } from "../cards/index";
import { Crate } from "../Crate";
import { SectionHeader } from "../layout/SectionHeader";
import { RadioCard } from "../recCards";
import { HorizontalShelf } from "./HorizontalShelf";

export function YtmDiscoverSection() {
  const { sections } = useHomeFeed();
  const navigate = useUI((s) => s.navigate);

  const extra = useMemo(
    () =>
      sections.filter(
        (s) => s.id === "playlists-for-you" || s.id === "stations" || s.layout === "yt-shelf"
      ),
    [sections]
  );

  if (extra.length === 0) return null;

  return (
    <ErrorBoundary>
      <>
        {extra.map((sec) => {
          if (sec.layout === "crate" && sec.playlists?.length) {
            return (
              <View key={sec.id} style={styles.section} onTouchStart={() => useHomeEngagement.getState().tap(sec.kind)}>
                <Crate title={sec.title} playlists={sec.playlists} />
              </View>
            );
          }

          if (sec.id === "stations" && sec.items.length > 0) {
            return (
              <View key={sec.id} style={styles.section} onTouchStart={() => useHomeEngagement.getState().tap(sec.kind)}>
                <SectionHeader title={sec.title} subtitle={sec.subtitle} onSeeAll={() => navigate({ name: "explore" })} />
                <HorizontalShelf
                  data={sec.items}
                  itemWidth={152}
                  keyExtractor={(it, i) => `st-${it.style}-${i}`}
                  renderItem={({ item }) => (item.style === "radio" ? <RadioCard item={item} /> : null)}
                />
              </View>
            );
          }

          if (sec.layout === "yt-shelf" && sec.shelf && sec.shelf.items.length > 0) {
            return (
              <View key={sec.id} style={styles.section} onTouchStart={() => useHomeEngagement.getState().tap(sec.kind)}>
                <SectionHeader title={sec.shelf.title} onSeeAll={() => navigate({ name: "explore" })} />
                <HorizontalShelf
                  data={sec.shelf.items}
                  itemWidth={152}
                  keyExtractor={(it, i) => `${sec.id}-${it.kind}-${i}`}
                  renderItem={({ item }) => {
                    if (item.kind === "track" && item.track) return <SongCard track={item.track} />;
                    if (item.kind === "album" && item.album) return <AlbumCard album={item.album} />;
                    if (item.kind === "artist" && item.artist) return <ArtistCard artist={item.artist} />;
                    if (item.kind === "playlist" && item.playlist) return <PlaylistCard playlist={item.playlist} />;
                    return null;
                  }}
                />
              </View>
            );
          }

          return null;
        })}
      </>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
