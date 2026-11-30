/**
 * Library Hub Screen — ported from SOURCE src/views/LibraryView.tsx + Sidebar pinned singles.
 * Houses quick-entry sleeves (Liked Songs, Downloads, Local Music, Replay, Spotify),
 * Followed Artists, Folders, and Playlists with Create (+) menu & filter pills.
 */
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import {
  BarChart3,
  Download,
  Folder,
  HardDrive,
  Heart,
  Library,
  MoreHorizontal,
  Play,
} from "lucide-react-native";
import { SpotifyIcon } from "../components/BrandMark";
import { CreateMenuButton } from "../components/CreateMenuButton";
import { PlaylistStack } from "../components/PlaylistStack";
import { Artwork, CollectionSleeveArt, EmptyState, Pills } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useSpotify } from "../store/spotify";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { folderMenuItems } from "../utils/collection";
import { plural } from "../utils/format";

type LibFilter = "all" | "playlists" | "folders" | "artists";

export function LibraryScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();

  const liked = useLibrary((s) => s.liked);
  const playlists = useLibrary((s) => s.playlists);
  const folders = useLibrary((s) => s.folders);
  const followedArtists = useLibrary((s) => s.followedArtists);
  const downloads = useLibrary((s) => s.downloads);
  const spotifyConnected = useSpotify((s) => s.status.connected);

  const [tab, setTab] = useState<LibFilter>("all");
  const doneDownloads = useMemo(
    () => Object.values(downloads).filter((d) => d.status === "done"),
    [downloads]
  );
  const unfiledPlaylists = useMemo(() => playlists.filter((p) => !p.folderId), [playlists]);

  const cardSize = width >= 768 ? 168 : Math.floor((width - 44) / 2);

  const quickRow = (
    key: string,
    title: string,
    sub: string,
    art: React.ReactNode,
    onPress: () => void,
    onPlay?: () => void
  ) => (
    <Pressable
      key={key}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickTile,
        { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {art}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
          {title}
        </Text>
        <Text style={{ fontSize: 12.5, color: theme.inkDim, marginTop: 1 }} numberOfLines={1}>
          {sub}
        </Text>
      </View>
      {onPlay && (
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          hitSlop={6}
          style={[styles.miniPlay, { backgroundColor: theme.primary }]}
          accessibilityLabel={`Play ${title}`}
        >
          <Play size={15} color={theme.onPrimary} fill={theme.onPrimary} style={{ marginLeft: 1 }} />
        </Pressable>
      )}
    </Pressable>
  );

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Library size={24} color={theme.inkHi} />
          <Text style={[styles.title, { color: theme.inkHi }]}>Your Library</Text>
        </View>
        <CreateMenuButton variant="pill" />
      </View>

      <View style={{ marginBottom: 14 }}>
        <Pills
          items={[
            { key: "all", label: "All" },
            { key: "playlists", label: `Playlists (${unfiledPlaylists.length})` },
            { key: "folders", label: `Folders (${folders.length})` },
            { key: "artists", label: `Artists (${followedArtists.length})` },
          ]}
          active={tab}
          onSelect={setTab}
        />
      </View>

      {tab === "all" && (
        <View style={styles.sectionBlock}>
          {quickRow(
            "liked",
            "Liked Songs",
            plural(liked.length, "song", "songs"),
            <CollectionSleeveArt kind="liked" size={50} radius={10} />,
            () => navigate({ name: "library", param: "liked" }),
            liked.length ? () => usePlayer.getState().playQueue(liked, 0, "__liked__") : undefined
          )}
          {quickRow(
            "downloads",
            "Downloads",
            doneDownloads.length ? `${plural(doneDownloads.length, "song", "songs")} offline` : "Saved for offline listening",
            <CollectionSleeveArt kind="downloads" size={50} radius={10} />,
            () => navigate({ name: "downloads" }),
            doneDownloads.length
              ? () => usePlayer.getState().playQueue(doneDownloads.map((d) => d.track), 0, "__downloads__")
              : undefined
          )}
          {quickRow(
            "local",
            "Local Music",
            "Audio files on this device",
            <CollectionSleeveArt kind="local" size={50} radius={10} />,
            () => navigate({ name: "local" })
          )}
          {quickRow(
            "replay",
            "Replay",
            "Your listening insights & wrapped stats",
            <CollectionSleeveArt kind="replay" size={50} radius={10} />,
            () => navigate({ name: "replay" })
          )}
          {quickRow(
            "spotify",
            "Spotify",
            spotifyConnected ? "Connected — match playlists" : "Import your Spotify library",
            <View style={styles.spBox}>
              <SpotifyIcon size={26} />
            </View>,
            () => navigate({ name: "spotify" })
          )}
        </View>
      )}

      {(tab === "all" || tab === "folders") && folders.length > 0 && (
        <View style={styles.sectionBlock}>
          <Text style={[styles.secHead, { color: theme.inkHi }]}>Folders</Text>
          {folders.map((f) => {
            const count = playlists.filter((p) => p.folderId === f.id).length;
            return (
              <Pressable
                key={f.id}
                onPress={() => navigate({ name: "folder", param: f.id })}
                onLongPress={() => useUI.getState().openContextMenu(0, 0, folderMenuItems(f))}
                style={[styles.folderRow, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}
              >
                <View style={[styles.folderIcon, { backgroundColor: theme.panel }]}>
                  <Folder size={22} color={theme.inkHi} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: theme.inkDim }}>
                    {plural(count, "playlist", "playlists")}
                  </Text>
                </View>
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    useUI.getState().openContextMenu(0, 0, folderMenuItems(f));
                  }}
                  hitSlop={8}
                  style={styles.moreBtn}
                >
                  <MoreHorizontal size={18} color={theme.inkDim} />
                </Pressable>
              </Pressable>
            );
          })}
        </View>
      )}

      {(tab === "all" || tab === "artists") && followedArtists.length > 0 && (
        <View style={styles.sectionBlock}>
          <Text style={[styles.secHead, { color: theme.inkHi }]}>Artists</Text>
          <View style={styles.grid}>
            {followedArtists.map((ar) => (
              <Pressable
                key={ar.id}
                onPress={() => navigate({ name: "artist", param: ar.id })}
                style={{ width: cardSize, alignItems: "center", gap: 6 }}
              >
                <Artwork src={ar.thumb} size={cardSize - 12} radius={cardSize} iconSize={26} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.inkHi, textAlign: "center" }} numberOfLines={1}>
                  {ar.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {(tab === "all" || tab === "playlists") && (
        <View style={styles.sectionBlock}>
          <Text style={[styles.secHead, { color: theme.inkHi }]}>Playlists</Text>
          {unfiledPlaylists.length === 0 ? (
            <EmptyState
              icon={Heart}
              title="No custom playlists yet"
              body="Tap Create above to make a playlist or import one from Spotify, CSV, or M3U8."
            />
          ) : (
            <View style={styles.grid}>
              {unfiledPlaylists.map((p) => (
                <PlaylistStack key={p.id} playlist={p} size={cardSize} />
              ))}
            </View>
          )}
        </View>
      )}

      {/* Keep reference icons imported used cleanly */}
      {false && <><BarChart3 /><Download /><HardDrive /></>}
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: -0.7,
  },
  sectionBlock: {
    paddingHorizontal: 16,
    marginBottom: 24,
    gap: 10,
  },
  secHead: {
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 2,
  },
  quickTile: {
    minHeight: 66,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    paddingRight: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  spBox: {
    width: 50,
    height: 50,
    borderRadius: 10,
    backgroundColor: "#0c120e",
    alignItems: "center",
    justifyContent: "center",
  },
  miniPlay: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  folderRow: {
    minHeight: 62,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    paddingRight: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  folderIcon: {
    width: 46,
    height: 46,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  moreBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
});
