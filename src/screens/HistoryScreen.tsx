/**
 * Listening History Screen — displays genuinely played tracks across Desktop, Android, and iOS
 * synced in real time via `useLibrary.history` and `useSyncRevision`.
 */
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { History, Play, Search, Shuffle, Trash2 } from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { PlaylistFilterBar } from "../components/PlaylistFilterBar";
import { TrackList } from "../components/TrackList";
import { Btn, EmptyState } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { usePlaylistFilter } from "../hooks/usePlaylistFilter";
import { confirmClearHistory, historyMenuItems } from "../services/actions";
import { useSyncRevision } from "../services/syncRestore";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { collectionFacts } from "../utils/collection";

export function HistoryScreen() {
  const history = useLibrary((s) => s.history);
  // Subscribe to cloud-restore bumps so cross-device history updates repaint immediately.
  useSyncRevision((s) => s.libraryVersion);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const facts = collectionFacts(history);
  const filter = usePlaylistFilter(history, { allowCustom: false, defaultSort: "recent" });
  const displayTracks = filter.filteredTracks;

  const play = (shuffle: boolean) => {
    if (!displayTracks.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    usePlayer.getState().playQueue(
      displayTracks,
      shuffle ? Math.floor(Math.random() * displayTracks.length) : 0,
      "__history__"
    );
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}
    >
      <CollectionHero
        icon={History}
        kind="Listening history"
        title="History"
        covers={history.map((t) => t.thumb)}
        facts={
          <Text style={styles.factsText}>
            {[facts.songs, facts.length].filter(Boolean).join(" · ")}
            {facts.topArtist ? ` · Most played here: ${facts.topArtist.name}` : ""}
          </Text>
        }
      >
        <Btn variant="white" icon={Play} disabled={!displayTracks.length} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!displayTracks.length} onPress={() => play(true)}>
          Shuffle
        </Btn>
        {history.length > 0 && (
          <Btn variant="glass" icon={Trash2} onPress={confirmClearHistory}>
            Clear
          </Btn>
        )}
      </CollectionHero>

      <View style={styles.body}>
        {history.length > 0 && (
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
            hasLiked={filter.hasLiked}
            allowCustom={false}
          />
        )}

        {history.length === 0 ? (
          <EmptyState
            icon={History}
            title="Nothing played yet"
            body="Songs you play on iOS, Android, or Desktop will appear here in real time."
            action={
              <Btn variant="white" onPress={() => navigate({ name: "home" })}>
                Explore music
              </Btn>
            }
          />
        ) : displayTracks.length === 0 ? (
          <EmptyState
            icon={Search}
            title={`No played songs match “${filter.searchQuery || filter.activeChip}”`}
            body="Try clearing the search or filter chips."
            action={
              <Btn variant="glass" onPress={filter.resetFilters}>
                Clear filters
              </Btn>
            }
          />
        ) : (
          <TrackList tracks={displayTracks} from="__history__" menuFor={historyMenuItems} />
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
