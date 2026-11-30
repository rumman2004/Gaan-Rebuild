/**
 * Liked Songs Collection Screen — ported from SOURCE src/views/LikedView.tsx.
 */
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Heart, Play, Search, Shuffle } from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { PlaylistFilterBar } from "../components/PlaylistFilterBar";
import { TrackList } from "../components/TrackList";
import { Btn, EmptyState } from "../components/primitives";
import { usePlaylistFilter } from "../hooks/usePlaylistFilter";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { collectionFacts } from "../utils/collection";

export function LikedScreen() {
  const liked = useLibrary((s) => s.liked);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const facts = collectionFacts(liked);
  const filter = usePlaylistFilter(liked, { allowCustom: false, defaultSort: "recent" });
  const displayTracks = filter.filteredTracks;

  const play = (shuffle: boolean) => {
    if (!displayTracks.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    usePlayer.getState().playQueue(
      displayTracks,
      shuffle ? Math.floor(Math.random() * displayTracks.length) : 0,
      "__liked__"
    );
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <CollectionHero
        icon={Heart}
        kind="Liked by you"
        title="Liked Songs"
        covers={liked.map((t) => t.thumb)}
        facts={
          <Text style={styles.factsText}>
            {[facts.songs, facts.length].filter(Boolean).join(" · ")}
            {facts.topArtist ? ` · Your most liked: ${facts.topArtist.name}` : ""}
          </Text>
        }
      >
        <Btn variant="white" icon={Play} disabled={!displayTracks.length} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!displayTracks.length} onPress={() => play(true)}>
          Shuffle
        </Btn>
      </CollectionHero>

      <View style={styles.body}>
        {liked.length > 0 && (
          <PlaylistFilterBar
            searchQuery={filter.searchQuery}
            onSearchChange={filter.setSearchQuery}
            activeChip={filter.activeChip}
            onChipChange={filter.setActiveChip}
            sortOption={filter.sortOption}
            onSortChange={filter.setSortOption}
            totalCount={filter.totalCount}
            filteredCount={filter.filteredCount}
            hasLocal={filter.hasLocal}
            hasDownloads={filter.hasDownloads}
            hasLiked={false}
            allowCustom={false}
          />
        )}

        {liked.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Songs you like will show up here"
            body="Tap the heart on any song in the player, playlists, or search and it lands here."
            action={
              <Btn variant="white" onPress={() => navigate({ name: "search" })}>
                Find something to like
              </Btn>
            }
          />
        ) : displayTracks.length === 0 ? (
          <EmptyState
            icon={Search}
            title={`No liked songs match “${filter.searchQuery || filter.activeChip}”`}
            body="Try clearing the search or filter chips."
            action={
              <Btn variant="glass" onPress={filter.resetFilters}>
                Clear filters
              </Btn>
            }
          />
        ) : (
          <TrackList tracks={displayTracks} from="__liked__" />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  factsText: {
    marginTop: 8,
    fontSize: 13.5,
    color: "rgba(255,255,255,0.8)",
  },
  body: {
    paddingTop: 12,
  },
});
