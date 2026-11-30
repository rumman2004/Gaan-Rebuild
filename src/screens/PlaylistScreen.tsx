/**
 * User Playlist Screen — ported from SOURCE src/views/PlaylistView.tsx.
 * Features CollectionHero, Play/Shuffle/More options (Queue, Download All, Export JSON/M3U8, Rename, Delete),
 * PlaylistFilterBar, TrackList with Move/Remove menu items, and AI Recommended Songs section with one-tap add.
 */
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  Download,
  FileDown,
  HardDrive,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
} from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { PlaylistFilterBar } from "../components/PlaylistFilterBar";
import { Artwork, Btn, EmptyState, ListSkeleton } from "../components/primitives";
import { TrackList } from "../components/TrackList";
import { usePlaylistFilter } from "../hooks/usePlaylistFilter";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { playlistHeaderItems, playlistMenuItems, trackMenuItems } from "../services/actions";
import { getPlaylistRecommendations } from "../services/aiRecs";
import { downloadAll } from "../services/downloadsOrchestrator";
import { exportPlaylistFile } from "../services/playlistShare";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { collectionFacts } from "../utils/collection";
import { isLocalSong, staysOnDevice } from "../utils/devicePlaylists";
import { shortTitle } from "../utils/format";

export function PlaylistScreen({ playlistId }: { playlistId: string }) {
  const theme = useTheme();
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === playlistId));
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const playQueue = usePlayer((s) => s.playQueue);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const toast = useUI((s) => s.toast);

  const tracks = playlist?.tracks ?? [];
  const filter = usePlaylistFilter(tracks, { allowCustom: true, defaultSort: "custom" });
  const displayTracks = filter.filteredTracks;

  const [recs, setRecs] = useState<Track[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const seenIds = useRef(new Set<string>());

  useEffect(() => {
    if (!playlist) return;
    let cancelled = false;
    seenIds.current = new Set(playlist.tracks.map((t) => t.id));
    setRecsLoading(true);
    void getPlaylistRecommendations(playlist, 5, seenIds.current)
      .then((found) => {
        if (cancelled) return;
        setRecs(found);
        found.forEach((r) => seenIds.current.add(r.id));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRecsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [playlistId]);

  if (!playlist) {
    return (
      <EmptyState
        icon={ListMusic}
        title="Playlist not found"
        body="It may have been deleted."
        action={
          <Btn variant="white" onPress={() => navigate({ name: "library" })}>
            Open Your Library
          </Btn>
        }
      />
    );
  }

  const onDevice = staysOnDevice(playlist);
  const localCount = tracks.filter(isLocalSong).length;
  const facts = collectionFacts(tracks);

  const play = (shuffle: boolean) => {
    if (!displayTracks.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    playQueue(
      displayTracks,
      shuffle ? Math.floor(Math.random() * displayTracks.length) : 0,
      playlistId
    );
  };

  const refreshRecs = async () => {
    if (recsLoading) return;
    setRecsLoading(true);
    recs.forEach((r) => seenIds.current.add(r.id));
    playlist.tracks.forEach((t) => seenIds.current.add(t.id));
    try {
      const fresh = await getPlaylistRecommendations(playlist, 5, seenIds.current);
      if (fresh.length) {
        setRecs(fresh);
        fresh.forEach((r) => seenIds.current.add(r.id));
      } else {
        toast("Couldn't find new suggestions right now.");
      }
    } finally {
      setRecsLoading(false);
    }
  };

  const openHeaderMenu = () => {
    const [renameItem, deleteItem, subject] = playlistHeaderItems(playlist);
    useUI.getState().openContextMenu(0, 0, [
      subject,
      {
        label: "Add all to queue",
        icon: ListPlus,
        disabled: !tracks.length,
        action: () => {
          usePlayer.getState().addToQueue(tracks);
          toast("Playlist added to queue");
        },
      },
      {
        label: "Download all",
        icon: Download,
        disabled: !tracks.length,
        action: () => downloadAll(tracks, `"${playlist.name}"`),
      },
      {
        label: "Export M3U8 playlist",
        icon: FileDown,
        disabled: !tracks.length,
        action: () => void exportPlaylistFile(playlist.name, tracks, "m3u8"),
      },
      {
        label: "Export GAAN JSON",
        icon: FileDown,
        disabled: !tracks.length,
        action: () => void exportPlaylistFile(playlist.name, tracks, "json"),
      },
      { ...renameItem, separatorBefore: true },
      deleteItem,
    ]);
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <CollectionHero
        icon={onDevice ? HardDrive : ListMusic}
        kind={onDevice ? "On this device" : "Your playlist"}
        title={playlist.name}
        covers={[playlist.artistThumb, ...tracks.map((t) => t.thumb)]}
        facts={
          <View style={{ gap: 4 }}>
            <Text style={styles.factsText}>
              {tracks.length ? [facts.songs, facts.length].filter(Boolean).join(" · ") : "No songs yet"}
              {facts.topArtist ? ` · Top artist: ${facts.topArtist.name}` : ""}
            </Text>
            {localCount > 0 && (
              <Text style={{ fontSize: 12.5, color: "rgba(255,255,255,0.62)" }}>
                {onDevice
                  ? "Local files stay on this device and don't sync."
                  : `${localCount} local file(s) stay on this device; the rest syncs.`}
              </Text>
            )}
          </View>
        }
      >
        <Btn variant="white" icon={Play} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} onPress={() => play(true)}>
          Shuffle
        </Btn>
        <Btn variant="glass" icon={MoreHorizontal} onPress={openHeaderMenu}>
          Options
        </Btn>
      </CollectionHero>

      <View style={styles.body}>
        {tracks.length > 0 && (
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
            allowCustom={filter.allowCustom}
          />
        )}

        {tracks.length === 0 ? (
          <EmptyState
            icon={ListMusic}
            title="Let's find something for your playlist"
            body="Search for songs or browse Explore, then long-press any song or tap + to add it here."
            action={
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Btn variant="primary" size="sm" onPress={() => navigate({ name: "search" })}>
                  Search songs
                </Btn>
                <Btn variant="glass" size="sm" onPress={() => navigate({ name: "explore" })}>
                  Explore
                </Btn>
              </View>
            }
          />
        ) : displayTracks.length === 0 ? (
          <EmptyState
            icon={Search}
            title={`No songs match “${filter.searchQuery || filter.activeChip}”`}
            body="Try clearing the search or filter chips."
            action={
              <Btn variant="glass" onPress={filter.resetFilters}>
                Clear filters
              </Btn>
            }
          />
        ) : (
          <TrackList
            tracks={displayTracks}
            from={playlistId}
            menuFor={(t) => playlistMenuItems(playlist, t)}
          />
        )}

        {/* AI Recommended Songs Footer */}
        <View style={styles.recsSection}>
          <View style={styles.recsHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Sparkles size={18} color={theme.accent} />
              <Text style={[styles.recsTitle, { color: theme.inkHi }]}>Recommended Songs</Text>
            </View>
            <Btn variant="glass" size="sm" icon={RefreshCw} loading={recsLoading} onPress={() => void refreshRecs()}>
              Refresh
            </Btn>
          </View>

          {recsLoading && recs.length === 0 ? (
            <ListSkeleton rows={4} />
          ) : (
            recs.map((rec, idx) => (
              <Pressable
                key={`${rec.id}-${idx}`}
                onPress={() => playQueue(recs, idx)}
                onLongPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(rec))}
                style={[styles.recRow, { borderBottomColor: theme.hairlineColor }]}
              >
                <Artwork src={rec.thumb} size={46} radius={8} iconSize={16} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                    {shortTitle(rec.title)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: theme.inkDim }} numberOfLines={1}>
                    {rec.artist}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    const ok = addToPlaylist(playlist.id, rec);
                    toast(ok ? `Added "${shortTitle(rec.title)}"` : "Already in playlist", ok ? "success" : "info");
                    setRecs((prev) => prev.filter((x) => x.id !== rec.id));
                  }}
                  style={[styles.addBtn, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}
                >
                  <Plus size={15} color={theme.inkHi} />
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.inkHi }}>Add</Text>
                </Pressable>
              </Pressable>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  factsText: {
    fontSize: 13.5,
    color: "rgba(255,255,255,0.82)",
  },
  body: {
    paddingTop: 12,
  },
  recsSection: {
    marginTop: 28,
    paddingHorizontal: 16,
  },
  recsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  recsTitle: {
    fontSize: 18,
    fontWeight: "800",
  },
  recRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  addBtn: {
    minHeight: 36,
    minWidth: TOUCH_TARGET_MIN,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
});
