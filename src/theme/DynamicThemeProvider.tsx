/**
 * DynamicThemeProvider — derives subtle, WCAG AA compliant accent, wash gradient,
 * and mini-player border tint from the currently playing track's artwork, cached per URL,
 * with smooth Reanimated 450-550ms color interpolation and full Settings opt-out support.
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Easing, type SharedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { shownTrack, usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { coverPalette } from "../utils/coverColor";
import { useCoverRead } from "../utils/palette";
import { computeDynamicColors } from "./colorContrast";
import { MOTION, type RgbTuple, type ThemePalette } from "./tokens";
import { useTheme } from "./useTheme";

export interface DynamicThemeValue {
  enabled: boolean;
  intensity: "low" | "medium";
  sourceUrl: string | null;
  accent: string;
  accentRgb: RgbTuple;
  onAccent: "#000000" | "#FFFFFF";
  washTop: string;
  washMid: string;
  washTopHex: string;
  subtleTint: string;
  glowBorder: string;
  glowShadow: string;
  /** Reanimated transition state (0 -> 1 over MOTION.themeTransition ms) */
  transitionProgress: SharedValue<number>;
  prevAccentHex: string;
  nextAccentHex: string;
  prevWashHex: string;
  nextWashHex: string;
}

const DynamicThemeContext = createContext<DynamicThemeValue | null>(null);

function neutralFallback(theme: ThemePalette, intensity: "low" | "medium") {
  return computeDynamicColors(null, null, theme, intensity);
}

export function DynamicThemeProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const track = usePlayer(shownTrack);
  const enabled = useSettings((s) => s.dynamicTheme);
  const intensity = useSettings((s) => s.dynamicThemeIntensity);
  const reduceMotion = useSettings((s) => s.reduceAnimation);

  const activeUrl = enabled ? track?.thumb ?? null : null;
  const read = useCoverRead(activeUrl);

  const computed = useMemo(() => {
    if (!enabled || !read) {
      return neutralFallback(theme, intensity);
    }
    const p = coverPalette(read);
    const accentRgb: RgbTuple = { r: p.accent[0], g: p.accent[1], b: p.accent[2] };
    const washRgb: RgbTuple = { r: p.wash[0], g: p.wash[1], b: p.wash[2] };
    return computeDynamicColors(accentRgb, washRgb, theme, intensity);
  }, [enabled, read, theme, intensity]);

  const [pair, setPair] = useState({
    prevAccentHex: computed.accent,
    nextAccentHex: computed.accent,
    prevWashHex: computed.washTopHex,
    nextWashHex: computed.washTopHex,
  });

  const lastTargetRef = useRef({
    accent: computed.accent,
    wash: computed.washTopHex,
  });

  const transitionProgress = useSharedValue(1);

  useEffect(() => {
    const prevA = lastTargetRef.current.accent;
    const prevW = lastTargetRef.current.wash;
    if (prevA === computed.accent && prevW === computed.washTopHex) return;

    lastTargetRef.current = { accent: computed.accent, wash: computed.washTopHex };
    setPair({
      prevAccentHex: prevA,
      nextAccentHex: computed.accent,
      prevWashHex: prevW,
      nextWashHex: computed.washTopHex,
    });

    if (reduceMotion) {
      transitionProgress.value = 1;
    } else {
      transitionProgress.value = 0;
      transitionProgress.value = withTiming(1, {
        duration: MOTION.themeTransition,
        easing: Easing.out(Easing.cubic),
      });
    }
  }, [computed.accent, computed.washTopHex, reduceMotion, transitionProgress]);

  const value = useMemo<DynamicThemeValue>(
    () => ({
      enabled,
      intensity,
      sourceUrl: activeUrl,
      accent: computed.accent,
      accentRgb: computed.accentRgb,
      onAccent: computed.onAccent,
      washTop: computed.washTop,
      washMid: computed.washMid,
      washTopHex: computed.washTopHex,
      subtleTint: computed.subtleTint,
      glowBorder: computed.glowBorder,
      glowShadow: computed.glowShadow,
      transitionProgress,
      prevAccentHex: pair.prevAccentHex,
      nextAccentHex: pair.nextAccentHex,
      prevWashHex: pair.prevWashHex,
      nextWashHex: pair.nextWashHex,
    }),
    [enabled, intensity, activeUrl, computed, transitionProgress, pair]
  );

  return <DynamicThemeContext.Provider value={value}>{children}</DynamicThemeContext.Provider>;
}

/**
 * Safe hook to consume cover-derived dynamic theme tokens.
 * Falls back cleanly to static theme tokens if rendered outside DynamicThemeProvider (e.g., isolated tests).
 */
export function useDynamicTheme(): DynamicThemeValue {
  const ctx = useContext(DynamicThemeContext);
  const theme = useTheme();
  const enabled = useSettings((s) => s.dynamicTheme);
  const intensity = useSettings((s) => s.dynamicThemeIntensity);
  const fallbackProgress = useSharedValue(1);

  return useMemo(() => {
    if (ctx) return ctx;
    const fb = neutralFallback(theme, intensity);
    return {
      enabled,
      intensity,
      sourceUrl: null,
      accent: fb.accent,
      accentRgb: fb.accentRgb,
      onAccent: fb.onAccent,
      washTop: fb.washTop,
      washMid: fb.washMid,
      washTopHex: fb.washTopHex,
      subtleTint: fb.subtleTint,
      glowBorder: fb.glowBorder,
      glowShadow: fb.glowShadow,
      transitionProgress: fallbackProgress,
      prevAccentHex: fb.accent,
      nextAccentHex: fb.accent,
      prevWashHex: fb.washTopHex,
      nextWashHex: fb.washTopHex,
    };
  }, [ctx, theme, enabled, intensity, fallbackProgress]);
}
