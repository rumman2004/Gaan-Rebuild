/**
 * Ambient Top-Edge Cover Glow — ported from SOURCE src/components/CoverGlow.tsx.
 * Illuminates the top of the current view using hovered/pressed, currently playing, or home-lead artwork,
 * modulated via perceptual lightness (`glowBrightness`) and respecting light/dark theme surfaces.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useHomeLead } from "../services/recs/feed";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { glowBrightness } from "../utils/coverColor";
import { tripletToRgb, useArtworkPalette, useCoverRead } from "../utils/palette";

export function CoverGlow({ overrideThumb }: { overrideThumb?: string | null }) {
  const theme = useTheme();
  const viewName = useUI((s) => s.view.name);
  const settingsOpen = useUI((s) => s.settingsOpen);
  const hoverArt = useUI((s) => s.hoverArt);
  const playingThumb = usePlayer((s) => s.queue[s.index]?.thumb ?? null);
  const leadThumb = useHomeLead((s) => s.playlist?.thumb ?? null);
  const fullBleed = useSettings((s) => s.fullBleedArtwork);
  const reduceBlur = useSettings((s) => s.reduceDynamicBlur);

  const rawThumb = overrideThumb ?? hoverArt ?? playingThumb ?? (viewName === "home" ? leadThumb : null);
  const coverRead = useCoverRead(rawThumb);
  const palette = useArtworkPalette(rawThumb);

  if (settingsOpen || viewName === "artist" || !rawThumb) return null;

  const uri = resolveArtworkUri(rawThumb, 544);
  const bright = glowBrightness(coverRead);
  const artAlpha = Math.min(theme.isDark ? 0.45 : 0.24, (fullBleed ? 0.42 : 0.26) * bright);

  return (
    <View pointerEvents="none" style={styles.host}>
      {!!uri && !reduceBlur && (
        <Image
          source={{ uri }}
          style={[StyleSheet.absoluteFill, { opacity: artAlpha }]}
          blurRadius={70}
          contentFit="cover"
          transition={450}
        />
      )}
      <LinearGradient
        colors={[
          tripletToRgb(palette.accent, theme.isDark ? (fullBleed ? 0.24 : 0.16) : 0.14),
          tripletToRgb(palette.wash, theme.isDark ? 0.12 : 0.08),
          theme.surface,
        ]}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 300,
    overflow: "hidden",
    zIndex: 0,
  },
});
