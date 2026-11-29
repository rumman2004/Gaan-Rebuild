/**
 * Artwork Mesh Backdrop — ported from SOURCE src/components/MeshBackdrop.tsx.
 * Samples the album sleeve palette into drifting atmospheric gradients + optional blurred cover mesh,
 * honoring `legacyMeshGradient`, `reduceDynamicBlur`, and `reduceAnimation`.
 */
import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "../store/settings";
import { resolveArtworkUri } from "../utils/artwork";
import { tripletToRgb, useArtworkPalette } from "../utils/palette";

export function MeshBackdrop({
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
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const reduceBlur = useSettings((s) => s.reduceDynamicBlur);

  const driftA = useRef(new Animated.Value(0)).current;
  const driftB = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      driftA.setValue(0);
      driftB.setValue(0);
      return;
    }
    const aLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(driftA, { toValue: 1, duration: 9500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(driftA, { toValue: 0, duration: 9500, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    const bLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(driftB, { toValue: 1, duration: 12000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(driftB, { toValue: 0, duration: 12000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    aLoop.start();
    bLoop.start();
    return () => {
      aLoop.stop();
      bLoop.stop();
    };
  }, [reduceMotion, driftA, driftB]);

  const coverUri = artwork && !legacy ? resolveArtworkUri(artwork, 544) : null;
  const artOpacity = boost ? 0.56 * intensity : 0.36 * intensity;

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
              transform: [{ scale: 1.35 }],
            },
          ]}
          blurRadius={reduceBlur ? 18 : 65}
          contentFit="cover"
          transition={450}
        />
      )}

      <Animated.View
        style={[
          styles.blobTop,
          {
            backgroundColor: tripletToRgb(palette.accent, (legacy ? 0.52 : boost ? 0.42 : 0.28) * intensity),
            transform: [
              { translateX: driftA.interpolate({ inputRange: [0, 1], outputRange: [-24, 34] }) },
              { translateY: driftA.interpolate({ inputRange: [0, 1], outputRange: [-18, 22] }) },
              { scale: driftA.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) },
            ],
          },
        ]}
      />

      <Animated.View
        style={[
          styles.blobBottom,
          {
            backgroundColor: tripletToRgb(palette.wash, (legacy ? 0.62 : boost ? 0.5 : 0.38) * intensity),
            transform: [
              { translateX: driftB.interpolate({ inputRange: [0, 1], outputRange: [28, -32] }) },
              { translateY: driftB.interpolate({ inputRange: [0, 1], outputRange: [18, -24] }) },
              { scale: driftB.interpolate({ inputRange: [0, 1], outputRange: [1.08, 0.94] }) },
            ],
          },
        ]}
      />

      <LinearGradient
        colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0.48)", "rgba(0,0,0,0.86)"]}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  blobTop: {
    position: "absolute",
    top: "-18%",
    left: "-18%",
    width: "85%",
    aspectRatio: 1,
    borderRadius: 999,
  },
  blobBottom: {
    position: "absolute",
    bottom: "-18%",
    right: "-18%",
    width: "82%",
    aspectRatio: 1,
    borderRadius: 999,
  },
});
