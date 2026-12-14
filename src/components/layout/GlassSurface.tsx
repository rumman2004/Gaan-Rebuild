/**
 * src/components/layout/GlassSurface.tsx
 *
 * One pill-shaped "glass" container for all floating chrome. It picks the best available tier:
 *
 *   1. native   iOS 26+  -> expo-glass-effect GlassView (real Liquid Glass)
 *   2. blur     iOS <26  -> expo-blur BlurView
 *               Android 12+ -> expo-blur BlurView + BlurTargetView (RenderNode blur)
 *   3. flat     everything else (Android < 12, reduce-transparency / blur settings, no blur target)
 *
 * Tiers 2 and 3 also get a tint wash, a top-to-bottom sheen and a bright hairline edge, which is
 * what makes a plain blur read as "glass". Android has no native Liquid Glass; this is the look-alike.
 */
import React, { useEffect, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "../../store/settings";
import { RADII, rgbStr, useTheme } from "../../theme";
import { useBlurTarget } from "./BlurTargetContext";

/** Native glass exists only on iOS 26+ builds compiled with the iOS 26 SDK (expo-glass-effect caches both checks). */
function nativeGlassSupported(): boolean {
  if (Platform.OS !== "ios") return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

/** The efficient RenderNode blur needs Android 12 (API 31). Older devices get the flat tier. */
function androidBlurSupported(): boolean {
  return Platform.OS === "android" && Number(Platform.Version) >= 31;
}

/** Tracks the iOS "Reduce Transparency" accessibility setting. */
export function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let alive = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((v) => {
        if (alive) setReduce(v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceTransparencyChanged", setReduce);
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

export type GlassTier = "native" | "blur" | "flat";

export interface GlassSurfaceProps {
  height: number;
  radius?: number;
  /** Translucent colour washed over the glass (e.g. cover accent at low alpha). */
  tint?: string;
  /** Native-glass touch shimmer. Turn off if it fights with your gestures. */
  interactive?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

export function GlassSurface({
  height,
  radius = RADII.pill,
  tint,
  interactive = true,
  testID,
  style,
  children,
}: GlassSurfaceProps) {
  const theme = useTheme();
  const liquidGlass = useSettings((s) => s.liquidGlass);
  const reduceDynamicBlur = useSettings((s) => s.reduceDynamicBlur);
  const reduceTransparency = useReduceTransparency();
  const blurTarget = useBlurTarget();

  const effectsOn = liquidGlass && !reduceDynamicBlur && !reduceTransparency;

  let tier: GlassTier = "flat";
  if (effectsOn) {
    if (nativeGlassSupported()) tier = "native";
    else if (Platform.OS === "ios") tier = "blur";
    else if (androidBlurSupported() && blurTarget) tier = "blur";
  }

  const frame: ViewStyle = { height, borderRadius: radius, overflow: "hidden" };
  const pillClipRadius = Math.min(radius, height / 2);

  if (tier === "native") {
    return (
      <GlassView
        testID={testID ?? "glass-surface-native"}
        glassEffectStyle="regular"
        colorScheme={theme.isDark ? "dark" : "light"}
        tintColor={tint}
        isInteractive={interactive}
        style={[frame, style]}
      >
        {children}
      </GlassView>
    );
  }

  const edge = theme.isDark ? "rgba(255, 255, 255, 0.20)" : "rgba(255, 255, 255, 0.70)";
  const sheen: [string, string] = theme.isDark
    ? ["rgba(255, 255, 255, 0.16)", "rgba(255, 255, 255, 0.02)"]
    : ["rgba(255, 255, 255, 0.60)", "rgba(255, 255, 255, 0.12)"];

  return (
    <View
      testID={testID ?? (tier === "blur" ? "glass-surface-blur" : "glass-surface-flat")}
      style={[
        frame,
        {
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: tier === "blur" ? edge : theme.hairlineStrongColor,
          backgroundColor: tier === "blur" ? "transparent" : rgbStr(theme.panelRgb, 0.95),
        },
        style,
      ]}
    >
      {tier === "blur" ? (
        <BlurView
          testID="glass-surface-blur-view"
          intensity={72}
          tint={theme.isDark ? "dark" : "light"}
          style={[StyleSheet.absoluteFill, { borderRadius: pillClipRadius }]}
          {...(Platform.OS === "android"
            ? { blurTarget: blurTarget ?? undefined, blurMethod: "dimezisBlurView" as const }
            : null)}
        />
      ) : null}

      {tint ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      ) : null}

      <LinearGradient
        pointerEvents="none"
        colors={sheen}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      {children}
    </View>
  );
}
