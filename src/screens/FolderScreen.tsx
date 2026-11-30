/**
 * Folder View Screen — ported from SOURCE src/views/FolderView.tsx.
 * Displays folder playlists, Play/Shuffle all tracks across folder, Rename/Delete folder actions,
 * and allows adding unfiled playlists into the folder.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Folder, FolderX, MoreHorizontal, Play, Plus, Shuffle } from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { PlaylistStack, coversOf } from "../components/PlaylistStack";
import { Artwork, Btn, EmptyState } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { collectionFacts, folderMenuItems } from "../utils/collection";
import { plural } from "../utils/format";

export function FolderScreen({ folderId }: { folderId: string }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const folder = useLibrary((s) => s.folders.find((f) => f.id === folderId));
  const playlists = useLibrary((s) => s.playlists);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();

  if (!folder) {
    return (
      <EmptyState
        icon={FolderX}
        title="This folder isn't here anymore"
        body="It was deleted here or on another device. Its playlists remain in Your Library."
        action={
          <Btn variant="white" onPress={() => navigate({ name: "library" })}>
            Open Your Library
          </Btn>
        }
      />
    );
  }

  const inside = playlists.filter((p) => p.folderId === folder.id);
  const others = playlists.filter((p) => p.folderId !== folder.id);
  const tracks = inside.flatMap((p) => p.tracks);
  const facts = collectionFacts(tracks);

  const play = (shuffle: boolean) => {
    if (!tracks.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    usePlayer
      .getState()
      .playQueue(tracks, shuffle ? Math.floor(Math.random() * tracks.length) : 0, folder.id);
  };

  const cardSize = width >= 768 ? 168 : Math.floor((width - 44) / 2);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <CollectionHero
        icon={Folder}
        kind="Folder"
        title={folder.name}
        covers={inside.flatMap(coversOf)}
        facts={[plural(inside.length, "playlist", "playlists"), tracks.length ? facts.songs : null, facts.length]
          .filter(Boolean)
          .join(" · ")}
      >
        <Btn variant="white" icon={Play} disabled={!tracks.length} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!tracks.length} onPress={() => play(true)}>
          Shuffle
        </Btn>
        <Btn
          variant="glass"
          icon={MoreHorizontal}
          onPress={() =>
            useUI.getState().openContextMenu(
              0,
              0,
              folderMenuItems(folder, () => navigate({ name: "library" }))
            )
          }
        >
          Options
        </Btn>
      </CollectionHero>

      <View style={styles.section}>
        <Text style={[styles.secHead, { color: theme.inkHi }]}>In this folder</Text>
        {inside.length === 0 ? (
          <EmptyState
            icon={Folder}
            title="This folder is empty"
            body="Add playlists from below to organize them here."
          />
        ) : (
          <View style={styles.grid}>
            {inside.map((p) => (
              <PlaylistStack key={p.id} playlist={p} size={cardSize} />
            ))}
          </View>
        )}
      </View>

      {others.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.secHead, { color: theme.inkHi }]}>Add playlists to this folder</Text>
          {others.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => {
                useLibrary.getState().setPlaylistFolder(p.id, folder.id);
                useUI.getState().toast(`Moved "${p.name}" into ${folder.name}`, "success");
              }}
              style={[styles.addRow, { borderBottomColor: theme.hairlineColor }]}
            >
              <Artwork src={p.artistThumb ?? p.tracks[0]?.thumb} size={46} radius={8} iconSize={16} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={{ fontSize: 12.5, color: theme.inkDim }}>
                  {plural(p.tracks.length, "song", "songs")}
                </Text>
              </View>
              <View style={[styles.addBtn, { backgroundColor: theme.elevated }]}>
                <Plus size={15} color={theme.inkHi} />
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.inkHi }}>Add</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  section: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  secHead: {
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 12,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  addRow: {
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
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
});
