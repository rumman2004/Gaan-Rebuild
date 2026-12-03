/**
 * Artwork Mesh Backdrop — lightweight static GPU-composited atmospheric backdrop.
 * Samples the album sleeve palette into smooth full-bleed gradients + optional soft-blurred cover,
 * honoring `legacyMeshGradient` and `reduceDynamicBlur` without continuous animation loops or hard edges.
 */
import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "../store/settings";
import { resolveArtworkUri } from "../utils/artwork";
import { tripletToRgb, useArtworkPalette } from "../utils/palette";

export const MeshBackdrop = memo(function MeshBackdrop({
  artwork,
  boost = false,
  intensity = 1,
}: {
  artwork?: string | null;
  boost?: boolean;
  intensity?: number;
}) {
  const palette = useArtworkPalette(artwork ?? null);
  const legacy = useSettings((s) => s.legacyMeshGradient);
  const reduceBlur = useSettings((s) => s.reduceDynamicBlur);

  const coverUri = artwork && !legacy ? resolveArtworkUri(artwork, 320) : null;
  const artOpacity = boost ? 0.52 * intensity : 0.32 * intensity;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: tripletToRgb(palette.background), overflow: "hidden" }]}
    >
      {!!coverUri && (
        <Image
          source={{ uri: coverUri }}
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: artOpacity,
              transform: [{ scale: 1.25 }],
            },
          ]}
          blurRadius={reduceBlur ? 10 : 26}
          contentFit="cover"
          transition={180}
        />
      )}

      <LinearGradient
        colors={[
          tripletToRgb(palette.accent, (legacy ? 0.48 : boost ? 0.36 : 0.26) * intensity),
          tripletToRgb(palette.wash, (legacy ? 0.36 : boost ? 0.28 : 0.2) * intensity),
          "transparent",
        ]}
        locations={[0, 0.45, 0.9]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 0.85 }}
        style={StyleSheet.absoluteFill}
      />

      <LinearGradient
        colors={["rgba(0,0,0,0.16)", "rgba(0,0,0,0.44)", "rgba(0,0,0,0.88)"]}
        locations={[0, 0.52, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});
