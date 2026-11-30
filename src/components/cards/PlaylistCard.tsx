/**
 * PlaylistCard — supports both remote YouTube Music PlaylistCard and local user Playlist,
 * showing 2x2 cover collage for multi-track local playlists, track count, and quick-play action.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ListMusic } from "lucide-react-native";
import { playPlaylist } from "../../services/actions";
import type { Playlist as LocalPlaylist } from "../../store/library";
import { usePlayer } from "../../store/player";
import { tintHoverHandlers, useUI } from "../../store/ui";
import { RADII, useTheme } from "../../theme";
import type { PlaylistCard as RemotePlaylistCard } from "../../types";
import { FitText } from "../FitText";
import { Artwork, PlayOverlay } from "../primitives";

export interface PlaylistCardProps {
  playlist?: RemotePlaylistCard;
  localPlaylist?: LocalPlaylist;
  size?: number;
}

export const PlaylistCard = React.memo(function PlaylistCard({ playlist, localPlaylist, size = 152 }: PlaylistCardProps) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);

  const isLocal = !!localPlaylist;
  const title = localPlaylist?.name ?? playlist?.title ?? "Playlist";
  const subtitle = localPlaylist
    ? `${localPlaylist.tracks.length} ${localPlaylist.tracks.length === 1 ? "song" : "songs"}`
    : playlist?.count
    ? `${playlist.count} ${playlist.count === 1 ? "song" : "songs"}`
    : playlist?.subtitle || "Playlist";

  const collage =
    localPlaylist && localPlaylist.tracks.length > 0
      ? [...new Set(localPlaylist.tracks.map((t) => t.thumb).filter(Boolean))].slice(0, 4)
      : [];
  const primaryThumb = localPlaylist?.artistThumb ?? collage[0] ?? playlist?.thumb;
  const tint = tintHoverHandlers(primaryThumb ?? null);

  const handleOpen = () => {
    if (localPlaylist) {
      navigate({ name: "playlist", param: localPlaylist.id });
    } else if (playlist) {
      navigate({ name: "ytplaylist", param: playlist.id });
    }
  };

  const handlePlay = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (localPlaylist) {
      if (localPlaylist.tracks.length > 0) {
        usePlayer.getState().playQueue(localPlaylist.tracks, 0, localPlaylist.name);
      } else {
        handleOpen();
      }
    } else if (playlist) {
      void playPlaylist(playlist.id);
    }
  };

  return (
    <Pressable
      onPress={handleOpen}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open playlist ${title}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.82 : 1 }]}
    >
      <View style={[styles.artWrap, { width: size, height: size, borderRadius: RADII.md, backgroundColor: theme.elevated }]}>
        {isLocal && collage.length >= 4 ? (
          <View style={[styles.grid4, { width: size, height: size, borderRadius: RADII.md }]}>
            {collage.map((src, i) => (
              <Artwork key={`${src}-${i}`} src={src} size={size / 2} radius={0} iconSize={16} />
            ))}
          </View>
        ) : primaryThumb ? (
          <Artwork src={primaryThumb} size={size} radius={RADII.md} iconSize={28} />
        ) : (
          <View style={[styles.placeholderArt, { backgroundColor: theme.panel, borderRadius: RADII.md }]}>
            <ListMusic size={34} color={theme.inkDim} />
          </View>
        )}
        <View style={styles.playPin}>
          <PlayOverlay onPress={handlePlay} title={`Play ${title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={title} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexShrink: 0,
  },
  artWrap: {
    position: "relative",
    overflow: "hidden",
  },
  grid4: {
    flexDirection: "row",
    flexWrap: "wrap",
    overflow: "hidden",
  },
  placeholderArt: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
  },
  meta: {
    marginTop: 8,
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    fontWeight: "700",
    lineHeight: 19,
  },
  sub: {
    fontSize: 12.5,
  },
});
