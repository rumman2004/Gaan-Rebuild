/**
 * AlbumCard — memoized release/album card with cached cover art & quick-play overlay.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { playAlbum } from "../../services/actions";
import { tintHoverHandlers, useUI } from "../../store/ui";
import { RADII, useTheme } from "../../theme";
import type { Album } from "../../types";
import { shortTitle } from "../../utils/format";
import { FitText } from "../FitText";
import { Artwork, PlayOverlay } from "../primitives";

export interface AlbumCardProps {
  album: Album;
  size?: number;
}

export const AlbumCard = React.memo(function AlbumCard({ album, size = 152 }: AlbumCardProps) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const tint = tintHoverHandlers(album.thumb);

  const handlePlay = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void playAlbum(album.id);
  };

  return (
    <Pressable
      onPress={() => navigate({ name: "album", param: album.id })}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open album ${album.title}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.82 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={album.thumb} size={size} radius={RADII.md} iconSize={28} />
        <View style={styles.playPin}>
          <PlayOverlay onPress={handlePlay} title={`Play ${album.title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={shortTitle(album.title)} full={album.title} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {album.artist}
          {album.year ? ` · ${album.year}` : ""}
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
