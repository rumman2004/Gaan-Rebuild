/**
 * ArtistCard — memoized circular artist avatar card with subtle hairline ring.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { tintHoverHandlers, useUI } from "../../store/ui";
import { useTheme } from "../../theme";
import type { Artist } from "../../types";
import { FitText } from "../FitText";
import { Artwork } from "../primitives";

export interface ArtistCardProps {
  artist: Artist;
  size?: number;
}

export const ArtistCard = React.memo(function ArtistCard({ artist, size = 136 }: ArtistCardProps) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const tint = tintHoverHandlers(artist.thumb);

  return (
    <Pressable
      onPress={() => navigate({ name: "artist", param: artist.id })}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open artist ${artist.name}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.82 : 1 }]}
    >
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: 1,
          borderColor: theme.hairlineColor,
          overflow: "hidden",
        }}
      >
        <Artwork src={artist.thumb} size={size} radius={size / 2} iconSize={30} />
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={artist.name} style={[styles.title, { color: theme.inkHi, textAlign: "center" }]} />
        <Text style={[styles.sub, { color: theme.inkDim, textAlign: "center" }]} numberOfLines={1}>
          {artist.subtitle ?? "Artist"}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexShrink: 0,
    alignItems: "center",
  },
  meta: {
    marginTop: 8,
    gap: 2,
    alignItems: "center",
    width: "100%",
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
