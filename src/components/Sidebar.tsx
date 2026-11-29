/**
 * Sidebar — mobile/tablet port of SOURCE src/components/Sidebar.tsx.
 *
 * "Your Library" glass pill listing:
 *   Liked Songs · Spotify · Replay · Downloads · Local Music · playlists · folders · artists
 *
 * On tablet (width ≥ 768) the sidebar is always visible.
 * On phone it is never shown; library browsing goes through LibraryScreen.
 *
 * Drag-and-drop is replaced with long-press action sheet for reordering on mobile (not implemented
 * here as drag-reorder; kept as MIGRATION_NOTES entry).
 */
import React, { useCallback } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Download,
  Folder,
  Heart,
  Library,
  Music2,
  User,
} from "lucide-react-native";
import { useLibrary, isPinned, type PinnedSingleKey } from "../store/library";
import { usePlayer } from "../store/player";
import { useSpotify } from "../store/spotify";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { DOWNLOADS_COVER, LIKED_COVER, LOCAL_COVER, REPLAY_COVER } from "../utils/libraryCovers";
import { shortTitle } from "../utils/format";
import { rowIsOpen } from "../utils/collection";
import { CreateMenuButton } from "./CreateMenuButton";
import { folderMenuItems } from "../utils/collection";
import { playlistHeaderItems } from "../services/actions";

const SPOTIFY_ROW = "__spotify__";

interface LibRow {
  id: string;
  title: string;
  subtitle: string;
  thumb?: string;
  kind: "playlist" | "artist" | "folder" | "local" | "downloads" | "replay" | "spotify";
  artistId?: string;
  folderId?: string;
  pinned?: boolean;
  singleKey?: PinnedSingleKey;
}

function RowIcon({ kind, thumb, size = 20 }: { kind: LibRow["kind"]; thumb?: string; size?: number }) {
  const theme = useTheme();
  switch (kind) {
    case "artist":    return <User size={size} color={theme.inkDim} />;
    case "folder":    return <Folder size={size} color={theme.inkDim} />;
    case "local":     return <Music2 size={size} color={theme.inkDim} />;
    case "downloads": return <Download size={size} color={theme.inkDim} />;
    case "replay":    return <Library size={size} color={theme.inkDim} />;
    case "spotify":   return <Music2 size={size} color="#1DB954" />;
    default:          return <Heart size={size} color={theme.inkDim} />;
  }
}

function LibRowItem({ row, onPress, onLongPress, active, playing }: {
  row: LibRow;
  onPress: () => void;
  onLongPress: () => void;
  active: boolean;
  playing: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: active
            ? theme.selectedTint
            : pressed
            ? theme.selectedTint
            : "transparent",
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={row.title}
      accessibilityState={{ selected: active }}
    >
      <View style={[styles.rowThumb, { backgroundColor: theme.elevated }]}>
        <RowIcon kind={row.kind} thumb={row.thumb} />
      </View>
      <View style={styles.rowText}>
        <Text
          style={[
            styles.rowTitle,
            { color: active || playing ? theme.accent : theme.inkHi },
          ]}
          numberOfLines={1}
        >
          {shortTitle(row.title)}
        </Text>
        <Text style={[styles.rowSub, { color: theme.inkDim }]} numberOfLines={1}>
          {row.subtitle}
        </Text>
      </View>
    </Pressable>
  );
}

export function Sidebar() {
  const theme = useTheme();
  const liked             = useLibrary((s) => s.liked);
  const playlists         = useLibrary((s) => s.playlists);
  const folders           = useLibrary((s) => s.folders);
  const followedArtists   = useLibrary((s) => s.followedArtists);
  const downloads         = useLibrary((s) => s.downloads);
  const pinnedSingles     = useLibrary((s) => s.pinnedSingles);
  const spotifyConnected  = useSpotify((s) => s.status.connected);
  const spotifyProblem    = useSpotify((s) => s.status.problem);
  const spotifyPlaylists  = useSpotify((s) => s.playlists);
  const navigate          = useUI((s) => s.navigate);
  const view              = useUI((s) => s.view);
  const playingFrom       = usePlayer((s) => s.playingFrom);
  const playing           = usePlayer((s) => s.playing);
  const openContextMenu   = useUI((s) => s.openContextMenu);

  const singlePinned = useCallback(
    (k: PinnedSingleKey) => isPinned(pinnedSingles, k),
    [pinnedSingles]
  );

  const doneDownloads = Object.values(downloads).filter((d) => d.status === "done");
  const spotifyLists = spotifyPlaylists.length;

  const singles: LibRow[] = [
    {
      id: "__liked__",
      title: "Liked Songs",
      subtitle: `Playlist · ${liked.length} ${liked.length === 1 ? "track" : "tracks"}`,
      thumb: LIKED_COVER,
      kind: "playlist",
      pinned: singlePinned("liked"),
      singleKey: "liked",
    },
    {
      id: SPOTIFY_ROW,
      title: "Spotify",
      subtitle: !spotifyConnected
        ? "Connect your playlists"
        : spotifyProblem
        ? "Needs reconnecting"
        : spotifyLists
        ? `Connected · ${spotifyLists} ${spotifyLists === 1 ? "playlist" : "playlists"}`
        : "Connected",
      kind: "spotify",
      pinned: singlePinned("spotify"),
      singleKey: "spotify",
    },
    {
      id: "__replay__",
      title: "Replay",
      subtitle: "Your listening stats",
      thumb: REPLAY_COVER,
      kind: "replay",
      pinned: singlePinned("replay"),
      singleKey: "replay",
    },
    {
      id: "__downloads__",
      title: "Downloads",
      subtitle: `Playlist · ${doneDownloads.length} ${doneDownloads.length === 1 ? "track" : "tracks"}`,
      thumb: DOWNLOADS_COVER,
      kind: "downloads",
      pinned: singlePinned("downloads"),
      singleKey: "downloads",
    },
    {
      id: "__local__",
      title: "Local Music",
      subtitle: "On this device",
      thumb: LOCAL_COVER,
      kind: "local",
      pinned: singlePinned("local"),
      singleKey: "local",
    },
  ];

  const pinnedSinglesRows = singles.filter((r) => r.pinned);
  const unpinnedSingles   = singles.filter((r) => !r.pinned);

  const getPlaylistRows = (): LibRow[] =>
    playlists
      .filter((p) => !p.folderId)
      .map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `Playlist · ${p.tracks.length} ${p.tracks.length === 1 ? "track" : "tracks"}`,
        thumb: p.tracks[0]?.thumb,
        kind: "playlist" as const,
        artistId: p.artistId,
      }));

  const getFolderRows = (): LibRow[] =>
    folders.flatMap((f) => {
      const fRows: LibRow[] = [
        {
          id: f.id,
          title: f.name,
          subtitle: `Folder · ${playlists.filter((p) => p.folderId === f.id).length} playlists`,
          kind: "folder" as const,
          folderId: f.id,
        },
      ];
      const inside = playlists
        .filter((p) => p.folderId === f.id)
        .map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: `Playlist · ${p.tracks.length} ${p.tracks.length === 1 ? "track" : "tracks"}`,
          thumb: p.tracks[0]?.thumb,
          kind: "playlist" as const,
          folderId: f.id,
          artistId: p.artistId,
        }));
      return [...fRows, ...inside];
    });

  const getArtistRows = (): LibRow[] =>
    followedArtists.map((a) => ({
      id: a.id,
      title: a.name,
      subtitle: "Artist",
      thumb: a.thumb,
      kind: "artist" as const,
    }));

  const handleRowPress = useCallback(
    (row: LibRow) => {
      switch (row.kind) {
        case "playlist":
          if (row.id === "__liked__") navigate({ name: "library", param: "liked" });
          else if (row.artistId) navigate({ name: "artist", param: row.artistId });
          else navigate({ name: "playlist", param: row.id });
          break;
        case "folder":    navigate({ name: "folder", param: row.id });     break;
        case "artist":    navigate({ name: "artist", param: row.id });     break;
        case "local":     navigate({ name: "local" });                      break;
        case "downloads": navigate({ name: "downloads" });                  break;
        case "replay":    navigate({ name: "replay" });                     break;
        case "spotify":   navigate({ name: "spotify" });                    break;
      }
    },
    [navigate]
  );

  const handleRowLongPress = useCallback(
    (row: LibRow) => {
      if (row.singleKey) {
        const key = row.singleKey;
        const pinned = isPinned(pinnedSingles, key);
        openContextMenu(0, 0, [
          {
            label: pinned ? "Unpin shortcut" : "Pin to top",
            action: () => useLibrary.getState().togglePinSingle(key),
          },
        ]);
        return;
      }
      if (row.kind === "folder") {
        const f = folders.find((x) => x.id === row.id) ?? { id: row.id, name: row.title, createdAt: 0 };
        openContextMenu(0, 0, folderMenuItems(f));
        return;
      }
      if (row.kind === "playlist") {
        const p = playlists.find((x) => x.id === row.id);
        if (p) openContextMenu(0, 0, playlistHeaderItems(p));
        return;
      }
      if (row.kind === "artist") {
        openContextMenu(0, 0, [
          {
            label: "Unfollow artist",
            danger: true,
            action: () => useLibrary.getState().unfollowArtist(row.id),
          },
        ]);
      }
    },
    [openContextMenu, pinnedSingles, folders, playlists]
  );

  const isActive = (row: LibRow): boolean =>
    rowIsOpen({ id: row.id, kind: row.kind, artistId: row.artistId }, view);

  const isPlaying = (row: LibRow): boolean => playing && playingFrom === row.id;

  const allRows: LibRow[] = [
    ...pinnedSinglesRows,
    ...getFolderRows(),
    ...getPlaylistRows(),
    ...getArtistRows(),
    ...unpinnedSingles,
  ];

  return (
    <View style={[styles.root, { borderRightColor: theme.hairlineColor }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.hairlineColor }]}>
        <Text style={[styles.headerTitle, { color: theme.inkHi }]}>Your Library</Text>
        <CreateMenuButton />
      </View>

      {/* Rows */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
      >
        {allRows.map((row) => (
          <LibRowItem
            key={row.id}
            row={row}
            onPress={() => handleRowPress(row)}
            onLongPress={() => handleRowLongPress(row)}
            active={isActive(row)}
            playing={isPlaying(row)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const styles = StyleSheet.create({
  root: {
    width: 240,
    borderRightWidth: StyleSheet.hairlineWidth,
    flexDirection: "column",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
  },
  list: {
    paddingVertical: 6,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: TOUCH_TARGET_MIN,
  },
  rowThumb: {
    width: 38,
    height: 38,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: "600",
  },
  rowSub: {
    fontSize: 11,
    marginTop: 1,
  },
});
