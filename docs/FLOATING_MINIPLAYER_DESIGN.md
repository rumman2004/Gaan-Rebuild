# Gaan Mobile — Floating MiniPlayer Design & Source Reference

This document contains the complete, copy-ready source code, layout geometry, gestures, sub-components, and theme tokens for the **FloatingMiniPlayer** in Gaan Mobile (`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`).

---

## 1. Architecture & Layer Stack (Phone Layout)

On screens `< 768px` (`!isTablet`), `AppShell` stacks the floating chrome above the active viewport using absolute positioning:

```text
+-------------------------------------------------------+
| TopBar + Top Ambient Wash Gradient                    |
| Scrollable Screen Content (padded by contentBottomPadding) |
|                                                       |
|  +-------------------------------------------------+  |
|  | FloatingMiniPlayer  (left: 16, right: 16, h: 62)|  |  zIndex: 65
|  +-------------------------------------------------+  |
|  <----------- 10px gap (FLOATING_CHROME_GAP) ---------> |
|  +-------------------------------------------------+  |
|  | FloatingTabBar      (left: 16, right: 16, h: 62)|  |  zIndex: 60
|  +-------------------------------------------------+  |
|  <------ max(insets.bottom, 10) + 4 bottom inset -----> |
+-------------------------------------------------------+
```

| File | Role |
| :--- | :--- |
| `src/components/layout/FloatingMiniPlayer.tsx` | Primary floating pill mini player (`62px` height, artwork, `FitText` title, artist, like/playlist button, play/pause/buffering button, next button, bottom progress bar, pan gestures inside `<GlassSurface>`) |
| `src/components/layout/GlassSurface.tsx` | Shared glass container selecting iOS 26+ native `GlassView`, iOS `<26` / Android `12+` `BlurView` (`dimezisBlurView` + `BlurTarget`), or flat translucent panel with tint, sheen, and bright edge |
| `src/components/layout/BlurTargetContext.ts` | Shares the Android `BlurTargetView` ref from `AppShell` to floating glass chrome |
| `src/hooks/useFloatingInsets.ts` | Computes `miniPlayerBottom`, `tabBarBottom`, `contentBottomPadding`, keyboard/fullscreen visibility, and tablet breakpoint (`>= 768px`) |
| `src/components/layout/FloatingTabBar.tsx` | Paired bottom pill nav (`10px` below `FloatingMiniPlayer`) |
| `src/components/layout/AppShell.tsx` | Wraps phone content in `BlurTargetView` + `BlurTargetContext.Provider` and mounts `FloatingMiniPlayer` + `FloatingTabBar` as siblings outside the blur target |
| `src/components/PlayerBar.tsx` | Delegates to `FloatingMiniPlayer` on phone (`width < 768`), renders 3-column bar on tablet (`width >= 768`) |
| `src/components/primitives.tsx` (`Artwork`) | Renders square/rounded cover art (`44x44`, `radius: 8`), fallback music icon, or collection sleeve art |
| `src/components/FitText.tsx` | Single-line marquee scrolling text when track title overflows horizontally |
| `src/theme/tokens.ts` | Static design tokens (`THEMES`, `SPACING`, `RADII`, `SHADOWS`, `TYPOGRAPHY`, `MOTION`, `TOUCH_TARGET_MIN`) |
| `src/theme/DynamicThemeProvider.tsx` & `colorContrast.ts` | Cover-derived dynamic accent (`dyn.accent`), WCAG-checked border (`dyn.glowBorder`), wash gradients, and tint helpers |

---

## 2. Core Components: `FloatingMiniPlayer.tsx`, `GlassSurface.tsx`, & `BlurTargetContext.ts`

### `src/components/layout/BlurTargetContext.ts`

```ts
/**
 * src/components/layout/BlurTargetContext.ts
 *
 * On Android (expo-blur, SDK 55+) a BlurView only blurs the content of a <BlurTargetView>
 * whose ref is passed as `blurTarget`. AppShell owns the BlurTargetView (the screen content)
 * and shares its ref here so any floating chrome (mini player, tab bar) can blur it.
 */
import { createContext, useContext, type ComponentRef, type RefObject } from "react";
import type { View } from "react-native";

export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

export const BlurTargetContext = createContext<BlurTargetRef | null>(null);

export function useBlurTarget(): BlurTargetRef | null {
  return useContext(BlurTargetContext);
}
```

### `src/components/layout/GlassSurface.tsx`

```tsx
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
```

### `src/components/layout/FloatingMiniPlayer.tsx`

```tsx
/**
 * FloatingMiniPlayer — detached floating pill mini player sitting directly above FloatingTabBar.
 * Glass comes from <GlassSurface>: native Liquid Glass on iOS 26+, blur on older iOS and
 * Android 12+, flat translucent panel otherwise.
 * Supports tap or swipe-up to expand Full Player, horizontal swipe to skip Next/Prev,
 * animated enter transitions, cover-tinted glass, and a progress line.
 */
import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Heart, Pause, Play, Plus, SkipForward } from "lucide-react-native";
import { useFloatingInsets } from "../../hooks/useFloatingInsets";
import { useLibrary } from "../../store/library";
import { shownTrack, usePlayer } from "../../store/player";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { MOTION, RADII, SHADOWS, TOUCH_TARGET_MIN, rgbStr, useDynamicTheme, useTheme } from "../../theme";
import { shortTitle } from "../../utils/format";
import { FitText } from "../FitText";
import { Artwork } from "../primitives";
import { GlassSurface } from "./GlassSurface";

export function FloatingMiniPlayer({ bottomOverride }: { bottomOverride?: number } = {}) {
  const theme = useTheme();
  const dyn = useDynamicTheme();
  const track = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);

  const liked = useLibrary((s) => (track ? s.liked.some((t) => t.id === track.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const reduceMotion = useSettings((s) => s.reduceAnimation);

  const { miniPlayerBottom, miniPlayerHeight, keyboardVisible, nowPlayingOpen } = useFloatingInsets();

  const appear = useSharedValue(track ? 1 : 0);
  const dragX = useSharedValue(0);

  useEffect(() => {
    const target = track && !nowPlayingOpen && !keyboardVisible ? 1 : 0;
    if (reduceMotion) {
      appear.value = target;
    } else {
      appear.value = withSpring(target, MOTION.spring);
    }
  }, [track, nowPlayingOpen, keyboardVisible, reduceMotion, appear]);

  // No `opacity` here: Apple advises against alpha < 1 on glass views or their parents
  // (the effect stops rendering at low alpha), so the entrance is translate + scale only.
  const containerAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - appear.value) * 22 },
      { translateX: dragX.value },
      { scale: 0.94 + appear.value * 0.06 },
    ],
  }));

  const expandPlayer = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    useUI.getState().openNowPlaying();
  };

  const skipNext = () => {
    void Haptics.selectionAsync();
    next(true);
  };

  const skipPrev = () => {
    void Haptics.selectionAsync();
    prev();
  };

  const pan = Gesture.Pan()
    .enabled(!!track && !nowPlayingOpen && !keyboardVisible)
    .minDistance(10)
    .onUpdate((e) => {
      if (!reduceMotion && Math.abs(e.translationX) > Math.abs(e.translationY)) {
        dragX.value = Math.max(-56, Math.min(56, e.translationX * 0.45));
      }
    })
    .onEnd((e) => {
      if (e.translationY < -34 || e.velocityY < -420) {
        dragX.value = withTiming(0, { duration: 150 });
        runOnJS(expandPlayer)();
        return;
      }
      if (e.translationX < -46 || e.velocityX < -480) {
        dragX.value = withSpring(0, MOTION.springSnappy);
        runOnJS(skipNext)();
        return;
      }
      if (e.translationX > 46 || e.velocityX > 480) {
        dragX.value = withSpring(0, MOTION.springSnappy);
        runOnJS(skipPrev)();
        return;
      }
      dragX.value = withSpring(0, MOTION.springSnappy);
    })
    .onFinalize(() => {
      dragX.value = withSpring(0, MOTION.springSnappy);
    });

  if (!track || nowPlayingOpen || keyboardVisible) {
    return null;
  }

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
  const bottom = bottomOverride ?? miniPlayerBottom;

  // Cover-derived tint lets the glass pick up the artwork's colour without hurting legibility.
  const glassTint = dyn.enabled ? rgbStr(dyn.accentRgb, theme.isDark ? 0.16 : 0.12) : undefined;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.anchor, { bottom }, SHADOWS.sm, containerAnimStyle]}>
        <GlassSurface height={miniPlayerHeight} radius={RADII.pill} tint={glassTint}>
          <Pressable
            onPress={expandPlayer}
            accessibilityRole="button"
            accessibilityLabel={`Now playing ${track.title} by ${track.artist}. Tap or swipe up to expand.`}
            style={styles.row}
          >
            <Artwork src={track.thumb} size={44} radius={RADII.md} iconSize={16} />

            <View style={styles.meta}>
              <FitText text={shortTitle(track.title)} style={[styles.title, { color: theme.inkHi }]} />
              <Text style={[styles.artist, { color: theme.inkDim }]} numberOfLines={1}>
                {track.artist}
              </Text>
            </View>

            <Pressable
              onPress={(e) => {
                e?.stopPropagation?.();
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                useUI.getState().openPlaylistPicker([track]);
              }}
              onLongPress={(e) => {
                e?.stopPropagation?.();
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                toggleLike(track);
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={liked ? "Liked track options" : "Add to playlist or like"}
              style={styles.actionBtn}
            >
              {liked ? (
                <Heart size={18} color={dyn.accent} fill={dyn.accent} />
              ) : (
                <Plus size={19} color={theme.inkDim} />
              )}
            </Pressable>

            <Pressable
              onPress={(e) => {
                e?.stopPropagation?.();
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                toggle();
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={playing ? "Pause" : "Play"}
              style={styles.actionBtn}
            >
              {buffering ? (
                <ActivityIndicator size="small" color={theme.inkHi} />
              ) : playing ? (
                <Pause size={20} color={theme.inkHi} fill={theme.inkHi} />
              ) : (
                <Play size={20} color={theme.inkHi} fill={theme.inkHi} />
              )}
            </Pressable>

            <Pressable
              onPress={(e) => {
                e?.stopPropagation?.();
                skipNext();
              }}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Next track"
              style={styles.actionBtn}
            >
              <SkipForward size={18} color={theme.inkHi} fill={theme.inkHi} />
            </Pressable>

            <View pointerEvents="none" style={[styles.progressTrack, { backgroundColor: theme.inkGhost }]}>
              <View
                style={[styles.progressFill, { width: `${progressRatio * 100}%`, backgroundColor: dyn.accent }]}
              />
            </View>
          </Pressable>
        </GlassSurface>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    // Matches FloatingTabBar so the two pills line up as a pair.
    left: 16,
    right: 16,
    zIndex: 65,
  },
  row: {
    flex: 1,
    paddingLeft: 9,
    paddingRight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  meta: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  artist: {
    fontSize: 12,
    marginTop: 1,
  },
  actionBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  progressTrack: {
    position: "absolute",
    // Inset so the line clears the pill's rounded ends.
    left: 26,
    right: 26,
    bottom: 5,
    height: 2.5,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
  },
});
```

### Component Interaction & Visual Spec Summary
- **Visibility Gate:** Returns `null` when `!track || nowPlayingOpen || keyboardVisible`.
- **Entry / Exit Animation:** `appear` animates with `MOTION.spring` (`opacity: 0 -> 1`, `translateY: 22 -> 0`, `scale: 0.96 -> 1`), or snaps directly if `reduceAnimation` is enabled.
- **Gestures (`Gesture.Pan`):**
  - Dragging horizontally nudges `dragX` (`e.translationX * 0.45`, clamped `[-56, 56]`).
  - Swipe up (`translationY < -34` or `velocityY < -420`) expands Full Player (`useUI.getState().openNowPlaying()`).
  - Swipe left (`translationX < -46` or `velocityX < -480`) triggers `next(true)`.
  - Swipe right (`translationX > 46` or `velocityX > 480`) triggers `prev()`.
- **Buttons (`44x44` hit target, `hitSlop: 6`):**
  1. **Add / Liked (`Plus` / `Heart`):** Tap opens `openPlaylistPicker([track])`; long-press toggles `toggleLike(track)`.
  2. **Play / Pause / Buffering:** Shows `ActivityIndicator` (`small`) while buffering, otherwise `Pause` or `Play`.
  3. **Next Track:** Calls `next(true)` with selection haptic.
- **Progress Indicator:** Bottom bar inset `12px` left/right, `height: 2.5`, track `theme.inkGhost`, fill `dyn.accent` (`${progressRatio * 100}%`).

---

## 3. Positioning & Insets: `src/hooks/useFloatingInsets.ts`

```ts
/**
 * useFloatingInsets — computes safe clearance for the detached FloatingTabBar and
 * FloatingMiniPlayer across phone and tablet layouts, tracking keyboard visibility.
 */
import { useEffect, useState } from "react";
import { Keyboard, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shownTrack, usePlayer } from "../store/player";
import { useUI } from "../store/ui";

export const FLOATING_TAB_BAR_HEIGHT = 62;
export const FLOATING_MINI_PLAYER_HEIGHT = 62;
export const FLOATING_CHROME_GAP = 10;

export interface FloatingInsets {
  safeBottom: number;
  isTablet: boolean;
  hasActiveTrack: boolean;
  keyboardVisible: boolean;
  nowPlayingOpen: boolean;
  tabBarHeight: number;
  tabBarBottom: number;
  miniPlayerHeight: number;
  miniPlayerBottom: number;
  contentBottomPadding: number;
}

export function useFloatingInsets(): FloatingInsets {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const hasActiveTrack = !!usePlayer(shownTrack);
  const nowPlayingOpen = useUI((s) => s.nowPlayingOpen);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const safeBottom = Math.max(insets.bottom, 10);
  const tabBarBottom = safeBottom + 4;
  const miniPlayerBottom = isTablet
    ? safeBottom + 10
    : tabBarBottom + FLOATING_TAB_BAR_HEIGHT + FLOATING_CHROME_GAP;

  const contentBottomPadding = isTablet
    ? hasActiveTrack
      ? 104
      : 32
    : tabBarBottom +
      FLOATING_TAB_BAR_HEIGHT +
      (hasActiveTrack ? FLOATING_MINI_PLAYER_HEIGHT + FLOATING_CHROME_GAP + 24 : 24);

  return {
    safeBottom,
    isTablet,
    hasActiveTrack,
    keyboardVisible,
    nowPlayingOpen,
    tabBarHeight: FLOATING_TAB_BAR_HEIGHT,
    tabBarBottom,
    miniPlayerHeight: FLOATING_MINI_PLAYER_HEIGHT,
    miniPlayerBottom,
    contentBottomPadding,
  };
}
```

---

## 4. Paired Bottom Tab Bar: `src/components/layout/FloatingTabBar.tsx`

Included so any redesign of `FloatingMiniPlayer` aligns visually with the pill bar directly beneath it (`10px` gap).

```tsx
/**
 * FloatingTabBar — detached frosted-pill bottom navigation bar with an animated Reanimated
 * sliding active indicator, iOS BlurView + translucent fallback, haptic tab feedback, and keyboard awareness.
 */
import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Compass, Library, Music2, Search as SearchIcon } from "lucide-react-native";
import { useFloatingInsets } from "../../hooks/useFloatingInsets";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { MOTION, RADII, SHADOWS, TOUCH_TARGET_MIN, rgbStr, useDynamicTheme, useTheme } from "../../theme";

export type FloatingTabName = "home" | "explore" | "search" | "library";

const TABS: {
  name: FloatingTabName;
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}[] = [
  { name: "home", label: "Home", icon: Music2 },
  { name: "explore", label: "Explore", icon: Compass },
  { name: "search", label: "Search", icon: SearchIcon },
  { name: "library", label: "Library", icon: Library },
];

export function FloatingTabBar() {
  const theme = useTheme();
  const dyn = useDynamicTheme();
  const view = useUI((s) => s.view);
  const navigate = useUI((s) => s.navigate);
  const settingsOpen = useUI((s) => s.settingsOpen);
  const lyricsOpen = useUI((s) => s.lyricsOpen);
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const reduceDynamicBlur = useSettings((s) => s.reduceDynamicBlur);
  const liquidGlass = useSettings((s) => s.liquidGlass);

  const { tabBarBottom, tabBarHeight, keyboardVisible, nowPlayingOpen, isTablet } = useFloatingInsets();
  const [barWidth, setBarWidth] = useState(0);

  const activeTab: FloatingTabName =
    (["home", "explore", "search", "library"] as FloatingTabName[]).includes(view.name as FloatingTabName)
      ? (view.name as FloatingTabName)
      : view.name === "playlists"
      ? "library"
      : "home";

  const activeIndex = Math.max(0, TABS.findIndex((t) => t.name === activeTab));
  const pillX = useSharedValue(0);
  const innerPad = 6;
  const tabWidth = barWidth > innerPad * 2 ? (barWidth - innerPad * 2) / TABS.length : 0;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = activeIndex * tabWidth;
    if (reduceMotion) {
      pillX.value = target;
    } else {
      pillX.value = withSpring(target, MOTION.springSnappy);
    }
  }, [activeIndex, tabWidth, reduceMotion, pillX]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
  }));

  if (isTablet || keyboardVisible || nowPlayingOpen || settingsOpen || lyricsOpen) {
    return null;
  }

  const useNativeBlur = Platform.OS === "ios" && !reduceDynamicBlur && liquidGlass;
  const fallbackBg = rgbStr(theme.surfaceRgb, 0.94);

  const onLayout = (e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width);

  return (
    <View pointerEvents="box-none" style={[styles.anchor, { bottom: tabBarBottom }]}>
      <View
        onLayout={onLayout}
        style={[
          styles.pill,
          {
            height: tabBarHeight,
            borderColor: theme.hairlineStrongColor,
            backgroundColor: useNativeBlur ? "transparent" : fallbackBg,
          },
          SHADOWS.lg,
        ]}
      >
        {useNativeBlur ? (
          <BlurView
            intensity={68}
            tint={theme.isDark ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
          />
        ) : null}

        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: useNativeBlur ? theme.glassHighlight : "transparent" },
          ]}
        />

        {tabWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activeIndicator,
              {
                width: tabWidth,
                left: innerPad,
                backgroundColor: theme.selectedTint,
                borderColor: dyn.glowBorder,
              },
              indicatorStyle,
            ]}
          />
        ) : null}

        {TABS.map(({ name, label, icon: Icon }) => {
          const active = activeTab === name;
          const color = active ? dyn.accent : theme.inkDim;
          return (
            <Pressable
              key={name}
              onPress={() => {
                if (active) return;
                void Haptics.selectionAsync();
                navigate({ name });
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={label}
              style={styles.tabItem}
            >
              <Icon size={20} color={color} />
              <Text style={[styles.tabLabel, { color, fontWeight: active ? "800" : "600" }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 60,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    overflow: "hidden",
  },
  activeIndicator: {
    position: "absolute",
    top: 6,
    bottom: 6,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  tabLabel: {
    fontSize: 10.5,
  },
});
```

---

## 5. Host Shell & Responsive Bar

### `src/components/layout/AppShell.tsx`

```tsx
/**
 * AppShell — responsive shell container arranging TopBar, adaptive Sidebar/RightRail on tablet,
 * screen viewport, FloatingMiniPlayer / Tablet PlayerBar, FloatingTabBar, and Android BackHandler.
 *
 * Phone: the screen content is wrapped in a BlurTargetView so the floating glass chrome can blur it
 * on Android (expo-blur SDK 55+). The ref is shared through BlurTargetContext.
 */
import React, { useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { BlurTargetView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useUI } from "../../store/ui";
import { useDynamicTheme, useTheme } from "../../theme";
import { PlayerBar } from "../PlayerBar";
import { Sidebar } from "../Sidebar";
import { TopBar } from "../TopBar";
import { BlurTargetContext } from "./BlurTargetContext";
import { FloatingMiniPlayer } from "./FloatingMiniPlayer";
import { FloatingTabBar } from "./FloatingTabBar";

export interface AppShellProps {
  children: ReactNode;
  rightRail?: ReactNode;
}

export function AppShell({ children, rightRail }: AppShellProps) {
  const theme = useTheme();
  const dyn = useDynamicTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const goBack = useUI((s) => s.goBack);
  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => goBack());
    return () => sub.remove();
  }, [goBack]);

  if (!isTablet) {
    return (
      <BlurTargetContext.Provider value={blurTargetRef}>
        <View style={[styles.root, { backgroundColor: theme.base }]}>
          <LinearGradient
            pointerEvents="none"
            colors={[dyn.washTop, dyn.washMid, "transparent"]}
            locations={[0, 0.36, 0.8]}
            style={styles.topWash}
          />
          <TopBar />
          {/* Must contain only what should appear behind the glass, and NOT the BlurViews. */}
          <BlurTargetView ref={blurTargetRef} style={styles.mainArea}>
            {children}
          </BlurTargetView>
          <FloatingMiniPlayer />
          <FloatingTabBar />
        </View>
      </BlurTargetContext.Provider>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.base }]}>
      <LinearGradient
        pointerEvents="none"
        colors={[dyn.washTop, dyn.washMid, "transparent"]}
        locations={[0, 0.36, 0.8]}
        style={styles.topWash}
      />
      <TopBar />
      <View style={styles.tabletBody}>
        <Sidebar />
        <View style={styles.tabletMain}>{children}</View>
        {rightRail}
      </View>
      <PlayerBar />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topWash: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 420,
  },
  mainArea: {
    flex: 1,
  },
  tabletBody: {
    flex: 1,
    flexDirection: "row",
  },
  tabletMain: {
    flex: 1,
  },
});
```

### `src/components/PlayerBar.tsx`

```tsx
/**
 * Persistent Sticky Miniplayer (Phone) & 3-Column PlayerBar (Tablet) — ported from SOURCE src/components/PlayerBar.tsx.
 */
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import {
  Check,
  ListMusic,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Speaker,
  Users,
} from "lucide-react-native";
import { openCreateMenu } from "./CreateMenuButton";
import { FloatingMiniPlayer } from "./layout/FloatingMiniPlayer";
import { useLibrary } from "../store/library";
import { shownTrack, usePlayer } from "../store/player";
import { useRoom } from "../store/room";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { shortTitle } from "../utils/format";
import { SleepTimerButton } from "./AudioModals";
import { FitText } from "./FitText";
import { RepeatIcon, ShuffleIcon } from "./ModeIcons";
import { Artwork } from "./primitives";
import { SeekBar, VolumeRow } from "./SeekBar";

export function PlayerBar({ bottomOffset }: { bottomOffset?: number }) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const theme = useTheme();

  const track = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);

  const liked = useLibrary((s) => (track ? s.liked.some((t) => t.id === track.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const hideVolumeBar = useSettings((s) => s.hideVolumeBar);

  const lyricsOpen = useUI((s) => s.lyricsOpen);
  const rightPanel = useUI((s) => s.rightPanel);
  const rightRailCollapsed = useUI((s) => s.rightRailCollapsed);
  const roomCode = useRoom((s) => s.view.state?.code ?? null);

  if (!isTablet) {
    return <FloatingMiniPlayer bottomOverride={bottomOffset} />;
  }

  return (
    <View style={[styles.tabletBar, { backgroundColor: theme.base, borderTopColor: theme.hairlineColor }]}>
      {/* Left: Track Info */}
      <View style={styles.tabLeft}>
        <Pressable
          onPress={() => useUI.getState().toggleNowPlaying()}
          accessibilityRole="button"
          accessibilityLabel="Open fullscreen now playing"
          style={styles.tabTrackTap}
        >
          <Artwork src={track?.thumb} size={52} radius={8} iconSize={20} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <FitText text={track ? shortTitle(track.title) : "Nothing playing"} style={[styles.miniTitle, { color: theme.inkHi }]} />
            <Text style={[styles.miniArtist, { color: theme.inkDim }]} numberOfLines={1}>
              {track ? track.artist : "Search for something to play"}
            </Text>
          </View>
        </Pressable>
        {track && (
          <Pressable
            onPress={() => toggleLike(track)}
            onLongPress={() => useUI.getState().openPlaylistPicker([track])}
            hitSlop={6}
            style={styles.tabIconBtn}
            accessibilityLabel={liked ? "Liked" : "Add to Liked"}
          >
            {liked ? <Check size={17} color={theme.accent} /> : <Plus size={17} color={theme.inkDim} />}
          </Pressable>
        )}
      </View>

      {/* Center: Transport + SeekBar */}
      <View style={styles.tabCenter}>
        <View style={styles.tabTransport}>
          <Pressable onPress={toggleShuffle} style={styles.tabIconBtn} accessibilityLabel="Shuffle">
            <ShuffleIcon on={shuffle} size={17} color={shuffle ? theme.accent : theme.inkDim} />
          </Pressable>
          <Pressable onPress={() => prev()} style={styles.tabIconBtn} accessibilityLabel="Previous">
            <SkipBack size={18} color={theme.inkHi} fill={theme.inkHi} />
          </Pressable>
          <Pressable
            onPress={toggle}
            accessibilityLabel={playing ? "Pause" : "Play"}
            style={[styles.playDisc, { backgroundColor: theme.primary }]}
          >
            {buffering ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : playing ? (
              <Pause size={18} color={theme.onPrimary} fill={theme.onPrimary} />
            ) : (
              <Play size={18} color={theme.onPrimary} fill={theme.onPrimary} style={{ marginLeft: 2 }} />
            )}
          </Pressable>
          <Pressable onPress={() => next(true)} style={styles.tabIconBtn} accessibilityLabel="Next">
            <SkipForward size={18} color={theme.inkHi} fill={theme.inkHi} />
          </Pressable>
          <Pressable onPress={cycleRepeat} style={styles.tabIconBtn} accessibilityLabel="Repeat">
            <RepeatIcon mode={repeat} size={17} color={repeat !== "off" ? theme.accent : theme.inkDim} />
          </Pressable>
        </View>
        <SeekBar />
      </View>

      {/* Right: Aux Controls */}
      <View style={styles.tabRight}>
        <SleepTimerButton />
        <Pressable
          onPress={() => useUI.getState().toggleLyrics()}
          style={styles.tabIconBtn}
          accessibilityLabel="Lyrics"
        >
          <Mic2 size={17} color={lyricsOpen ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().toggleQueue()}
          style={styles.tabIconBtn}
          accessibilityLabel="Queue"
        >
          <ListMusic size={17} color={rightPanel === "queue" && !rightRailCollapsed ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().setRightPanel(rightPanel === "room" && !rightRailCollapsed ? "details" : "room")}
          style={styles.tabIconBtn}
          accessibilityLabel="Listen together room"
        >
          <Users size={17} color={roomCode || (rightPanel === "room" && !rightRailCollapsed) ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().setOutputPickerOpen(true)}
          style={styles.tabIconBtn}
          accessibilityLabel="Audio output devices"
        >
          <Speaker size={17} color={theme.inkDim} />
        </Pressable>
        {!hideVolumeBar && (
          <View style={{ width: 120 }}>
            <VolumeRow />
          </View>
        )}
        <Pressable
          onPress={() => useUI.getState().toggleNowPlaying()}
          onLongPress={openCreateMenu}
          style={styles.tabIconBtn}
          accessibilityLabel="Expand now playing"
        >
          <Maximize2 size={17} color={theme.inkDim} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  miniTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  miniArtist: {
    fontSize: 12,
    marginTop: 1,
  },
  tabletBar: {
    height: 92,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  tabLeft: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  tabTrackTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tabCenter: {
    flex: 4,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  tabTransport: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  playDisc: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  tabRight: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
  },
  tabIconBtn: {
    minWidth: 38,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
```

---

## 6. Sub-Components & Helpers Used by `FloatingMiniPlayer`

### `FitText` (`src/components/FitText.tsx`)

```tsx
/**
 * Single/multi-line Text with optional horizontal marquee for overflow titles —
 * mobile port of SOURCE src/components/FitText.tsx.
 */
import React, { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { useSettings } from "../store/settings";
import { useTheme } from "../theme";

export function FitText({
  text,
  lines = 1,
  style,
  numberOfLines,
  full,
}: {
  text: string;
  lines?: number;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
  full?: string;
  mode?: "auto" | "hover";
  className?: string;
}) {
  const theme = useTheme();
  const reduceAnim = useSettings((s) => s.reduceAnimation);
  const effectiveLines = numberOfLines ?? lines;
  const [boxW, setBoxW] = useState(0);
  const [textW, setTextW] = useState(0);
  const [anim] = useState(() => new Animated.Value(0));

  const overflow = effectiveLines === 1 && textW > boxW + 4 && boxW > 0 && !reduceAnim;

  useEffect(() => {
    anim.setValue(0);
    if (!overflow) return;
    const dist = textW - boxW + 24;
    const dur = Math.max(2500, Math.round((dist / 28) * 1000));
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(anim, { toValue: -dist, duration: dur, easing: Easing.linear, useNativeDriver: true }),
        Animated.delay(1200),
        Animated.timing(anim, { toValue: 0, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [overflow, boxW, textW, text]);

  if (effectiveLines !== 1) {
    return (
      <Text
        numberOfLines={effectiveLines}
        ellipsizeMode="tail"
        accessibilityLabel={full || text}
        style={[{ color: theme.inkHi }, style]}
      >
        {text}
      </Text>
    );
  }

  return (
    <View
      style={styles.host}
      onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}
      accessibilityLabel={full || text}
    >
      <Text
        numberOfLines={1}
        style={[styles.measure, style]}
        onLayout={(e) => setTextW(e.nativeEvent.layout.width)}
      >
        {text}
      </Text>
      {overflow ? (
        <Animated.Text
          numberOfLines={1}
          style={[{ color: theme.inkHi }, style, { width: textW + 24, transform: [{ translateX: anim }] }]}
        >
          {text}
        </Animated.Text>
      ) : (
        <Text numberOfLines={1} ellipsizeMode="tail" style={[{ color: theme.inkHi }, style]}>
          {text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { overflow: "hidden", width: "100%" },
  measure: { position: "absolute", opacity: 0, left: -9999, top: -9999 },
});
```

### `Artwork` (`src/components/primitives.tsx` lines 91–146)

```tsx
export function Artwork({
  src,
  size = 48,
  radius = 8,
  iconSize = 20,
  targetPx = 544,
  style,
}: {
  src?: string | null;
  size?: number;
  radius?: number;
  iconSize?: number;
  targetPx?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const sleeve = sleeveKindFromSrc(src);
  const uri = sleeve ? null : resolveArtworkUri(src, targetPx);
  const imageSource = useMemo(() => (uri ? { uri } : undefined), [uri]);
  if (sleeve) {
    return (
      <View style={[{ width: size, height: size, borderRadius: radius, overflow: "hidden" }, style]}>
        <CollectionSleeveArt kind={sleeve} size={size} radius={radius} />
      </View>
    );
  }
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: theme.elevated,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      {imageSource ? (
        <Image
          source={imageSource}
          recyclingKey={uri ?? undefined}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
        />
      ) : (
        <Music2 size={iconSize} color={theme.inkGhost} />
      )}
    </View>
  );
}
```

### `shownTrack` (`src/store/player.ts` lines 574–576) & `shortTitle` (`src/utils/format.ts` lines 68–70)

```ts
// src/store/player.ts
export function shownTrack(s: Pick<PlayerState, "blendInto" | "queue" | "index">): Track | null {
  return s.blendInto ?? s.queue[s.index] ?? null;
}

// src/utils/format.ts
export function shortTitle(title: string): string {
  return splitTitle(title).short;
}
```

---

## 7. Theme System & Dynamic Colors

### `src/theme/tokens.ts`

```ts
/**
 * GAAN Design Tokens — ported verbatim from desktop src/index.css.
 * Supports all 4 visual themes: "dark", "light", "olive", "pookie" + "system".
 */

export type ResolvedTheme = "dark" | "light" | "olive" | "pookie";
export type ThemeMode = "system" | ResolvedTheme;

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export interface ThemePalette {
  id: ResolvedTheme;
  isDark: boolean;
  /** Primary accent (hex / rgb) */
  accent: string;
  accentRgb: RgbTuple;
  /** Shell background base */
  base: string;
  baseRgb: RgbTuple;
  /** Content surface */
  surface: string;
  surfaceRgb: RgbTuple;
  /** Card / menu panel */
  panel: string;
  panelRgb: RgbTuple;
  /** Raised interactive element */
  elevated: string;
  elevatedRgb: RgbTuple;
  /** Primary button background */
  primary: string;
  primaryRgb: RgbTuple;
  /** Text/icon on primary button */
  onPrimary: string;
  /** High-emphasis text */
  inkHi: string;
  /** Standard body text */
  ink: string;
  /** Muted secondary text */
  inkDim: string;
  /** Subtle disabled/tertiary text */
  inkFaint: string;
  /** Very subtle placeholder/icon tint */
  inkGhost: string;
  /** Fallback ambient gradient colors */
  ambient0: RgbTuple;
  ambient1: RgbTuple;
  /** Glass & chrome overlays */
  hairlineColor: string;
  hairlineStrongColor: string;
  selectedTint: string;
  glassBg: string;
  glassStrongBg: string;
  glassHighlight: string;
  glassInset: string;
  playerGlassBg: string;
  chromeGlassBg: string;
  topFadeFrom: string;
  topFadeMid: string;
  /** Semantic accent tokens */
  likedRed: string;
  destructiveRed: string;
  warningAmber: string;
  successGreen: string;
}

export function rgbStr(rgb: RgbTuple, alpha = 1): string {
  return alpha >= 1 ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export const THEMES: Record<ResolvedTheme, ThemePalette> = {
  dark: {
    id: "dark",
    isDark: true,
    accent: "#FFFFFF",
    accentRgb: { r: 255, g: 255, b: 255 },
    base: "#000000",
    baseRgb: { r: 0, g: 0, b: 0 },
    surface: "#0D0D0F",
    surfaceRgb: { r: 13, g: 13, b: 15 },
    panel: "#1C1C1E",
    panelRgb: { r: 28, g: 28, b: 30 },
    elevated: "#2C2C2E",
    elevatedRgb: { r: 44, g: 44, b: 46 },
    primary: "#FFFFFF",
    primaryRgb: { r: 255, g: 255, b: 255 },
    onPrimary: "#000000",
    inkHi: "#FFFFFF",
    ink: "#FFFFFF",
    inkDim: "#8E8E93",
    inkFaint: "rgba(255, 255, 255, 0.55)",
    inkGhost: "rgba(255, 255, 255, 0.25)",
    ambient0: { r: 60, g: 60, b: 64 },
    ambient1: { r: 40, g: 40, b: 44 },
    hairlineColor: "rgba(255, 255, 255, 0.10)",
    hairlineStrongColor: "rgba(255, 255, 255, 0.15)",
    selectedTint: "rgba(255, 255, 255, 0.14)",
    glassBg: "rgba(18, 18, 18, 0.40)",
    glassStrongBg: "rgba(17, 17, 19, 0.98)",
    glassHighlight: "rgba(255, 255, 255, 0.045)",
    glassInset: "rgba(255, 255, 255, 0.50)",
    playerGlassBg: "rgba(0, 0, 0, 0.86)",
    chromeGlassBg: "rgba(0, 0, 0, 0.72)",
    topFadeFrom: "rgba(0, 0, 0, 0.92)",
    topFadeMid: "rgba(0, 0, 0, 0.55)",
    likedRed: "#FF375F",
    destructiveRed: "#FF453A",
    warningAmber: "#FF9F0A",
    successGreen: "#30D158",
  },
  light: {
    id: "light",
    isDark: false,
    accent: "#18181B",
    accentRgb: { r: 24, g: 24, b: 27 },
    base: "#FAFAFC",
    baseRgb: { r: 250, g: 250, b: 252 },
    surface: "#FFFFFF",
    surfaceRgb: { r: 255, g: 255, b: 255 },
    panel: "#F4F4F6",
    panelRgb: { r: 244, g: 244, b: 246 },
    elevated: "#FFFFFF",
    elevatedRgb: { r: 255, g: 255, b: 255 },
    primary: "#18181B",
    primaryRgb: { r: 24, g: 24, b: 27 },
    onPrimary: "#FFFFFF",
    inkHi: "#141417",
    ink: "#27272A",
    inkDim: "#71717A",
    inkFaint: "#A1A1AA",
    inkGhost: "#D4D4D8",
    ambient0: { r: 246, g: 246, b: 250 },
    ambient1: { r: 250, g: 250, b: 253 },
    hairlineColor: "rgba(0, 0, 0, 0.08)",
    hairlineStrongColor: "rgba(0, 0, 0, 0.12)",
    selectedTint: "rgba(24, 24, 27, 0.08)",
    glassBg: "rgba(255, 255, 255, 0.82)",
    glassStrongBg: "rgba(255, 255, 255, 0.98)",
    glassHighlight: "rgba(255, 255, 255, 0.72)",
    glassInset: "rgba(255, 255, 255, 0.85)",
    playerGlassBg: "rgba(255, 255, 255, 0.94)",
    chromeGlassBg: "rgba(250, 250, 252, 0.90)",
    topFadeFrom: "rgba(250, 250, 252, 0.96)",
    topFadeMid: "rgba(250, 250, 252, 0.60)",
    likedRed: "#FF2D55",
    destructiveRed: "#FF3B30",
    warningAmber: "#FF9500",
    successGreen: "#34C759",
  },
  olive: {
    id: "olive",
    isDark: true,
    accent: "#FFF3D5",
    accentRgb: { r: 255, g: 243, b: 213 },
    base: "#161F17",
    baseRgb: { r: 22, g: 31, b: 23 },
    surface: "#1E2B1F",
    surfaceRgb: { r: 30, g: 43, b: 31 },
    panel: "#293A2B",
    panelRgb: { r: 41, g: 58, b: 43 },
    elevated: "#3A503C",
    elevatedRgb: { r: 58, g: 80, b: 60 },
    primary: "#FFF3D5",
    primaryRgb: { r: 255, g: 243, b: 213 },
    onPrimary: "#1E2B1F",
    inkHi: "#FFF3D5",
    ink: "#F0E4C8",
    inkDim: "#B8CBB7",
    inkFaint: "#8CA18B",
    inkGhost: "#5E745D",
    ambient0: { r: 77, g: 105, b: 78 },
    ambient1: { r: 48, g: 68, b: 50 },
    hairlineColor: "rgba(255, 243, 213, 0.12)",
    hairlineStrongColor: "rgba(255, 243, 213, 0.20)",
    selectedTint: "rgba(255, 243, 213, 0.16)",
    glassBg: "rgba(30, 43, 31, 0.62)",
    glassStrongBg: "rgba(22, 31, 23, 0.98)",
    glassHighlight: "rgba(255, 243, 213, 0.07)",
    glassInset: "rgba(255, 243, 213, 0.28)",
    playerGlassBg: "rgba(22, 31, 23, 0.90)",
    chromeGlassBg: "rgba(22, 31, 23, 0.82)",
    topFadeFrom: "rgba(22, 31, 23, 0.95)",
    topFadeMid: "rgba(22, 31, 23, 0.60)",
    likedRed: "#FF5C77",
    destructiveRed: "#FF6B5B",
    warningAmber: "#FFD166",
    successGreen: "#8FE388",
  },
  pookie: {
    id: "pookie",
    isDark: true,
    accent: "#DA6C81",
    accentRgb: { r: 218, g: 108, b: 129 },
    base: "#210A11",
    baseRgb: { r: 33, g: 10, b: 17 },
    surface: "#2F0F19",
    surfaceRgb: { r: 47, g: 15, b: 25 },
    panel: "#421525",
    panelRgb: { r: 66, g: 21, b: 37 },
    elevated: "#601D34",
    elevatedRgb: { r: 96, g: 29, b: 52 },
    primary: "#DA6C81",
    primaryRgb: { r: 218, g: 108, b: 129 },
    onPrimary: "#210A11",
    inkHi: "#F5E9D0",
    ink: "#EEDEC8",
    inkDim: "#E490A1",
    inkFaint: "#C47888",
    inkGhost: "#803A4C",
    ambient0: { r: 191, g: 43, b: 84 },
    ambient1: { r: 218, g: 108, b: 129 },
    hairlineColor: "rgba(245, 233, 208, 0.12)",
    hairlineStrongColor: "rgba(245, 233, 208, 0.20)",
    selectedTint: "rgba(245, 233, 208, 0.18)",
    glassBg: "rgba(47, 15, 25, 0.60)",
    glassStrongBg: "rgba(33, 10, 17, 0.98)",
    glassHighlight: "rgba(245, 233, 208, 0.07)",
    glassInset: "rgba(245, 233, 208, 0.28)",
    playerGlassBg: "rgba(33, 10, 17, 0.90)",
    chromeGlassBg: "rgba(33, 10, 17, 0.82)",
    topFadeFrom: "rgba(33, 10, 17, 0.95)",
    topFadeMid: "rgba(33, 10, 17, 0.60)",
    likedRed: "#FF5C8A",
    destructiveRed: "#FF6B78",
    warningAmber: "#F8B86B",
    successGreen: "#7ED6A4",
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

export const TOUCH_TARGET_MIN = 44;

export const SHADOWS = {
  none: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 3,
  },
  md: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 6,
  },
  lg: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.34,
    shadowRadius: 20,
    elevation: 12,
  },
} as const;

export const TYPOGRAPHY = {
  display: { fontSize: 30, fontWeight: "900" as const, letterSpacing: -0.9, lineHeight: 36 },
  h1: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.6, lineHeight: 30 },
  h2: { fontSize: 20, fontWeight: "800" as const, letterSpacing: -0.4, lineHeight: 26 },
  h3: { fontSize: 16.5, fontWeight: "700" as const, letterSpacing: -0.25, lineHeight: 22 },
  body: { fontSize: 14.5, fontWeight: "600" as const, letterSpacing: -0.1, lineHeight: 20 },
  sub: { fontSize: 13, fontWeight: "500" as const, letterSpacing: 0, lineHeight: 18 },
  caption: { fontSize: 11.5, fontWeight: "500" as const, letterSpacing: 0.1, lineHeight: 16 },
  eyebrow: { fontSize: 11, fontWeight: "800" as const, letterSpacing: 1.0, lineHeight: 14, textTransform: "uppercase" as const },
} as const;

export const MOTION = {
  fast: 150,
  normal: 260,
  slow: 480,
  themeTransition: 480,
  spring: {
    damping: 20,
    stiffness: 220,
    mass: 0.85,
  },
  springSnappy: {
    damping: 22,
    stiffness: 320,
    mass: 0.75,
  },
} as const;

export const CARD_PASTELS = [
  "#F4D9C6",
  "#D9E6D8",
  "#DCE3F5",
  "#F2DAE4",
  "#EAE1C8",
  "#D7E9ED",
] as const;
```

### `src/theme/colorContrast.ts`

```ts
/**
 * WCAG 2.1 Color Contrast & Subtle Tint Math — pure TypeScript, RN-safe.
 * Keeps cover-extracted colors subtle and readable on both dark and light surfaces.
 */
import type { RgbTuple, ThemePalette } from "./tokens";

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function rgbToHex({ r, g, b }: RgbTuple): string {
  const hex = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function hexToRgb(hex: string): RgbTuple | null {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  return null;
}

export function rgbToRgbaString({ r, g, b }: RgbTuple, alpha = 1): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Number(a.toFixed(3))})`;
}

export function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const f = Math.max(0, Math.min(1, t));
  return {
    r: clampByte(a.r + (b.r - a.r) * f),
    g: clampByte(a.g + (b.g - a.g) * f),
    b: clampByte(a.b + (b.b - a.b) * f),
  };
}

function linearChannel(c: number): number {
  const s = Math.max(0, Math.min(255, c)) / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: RgbTuple): number {
  return 0.2126 * linearChannel(rgb.r) + 0.7152 * linearChannel(rgb.g) + 0.0722 * linearChannel(rgb.b);
}

export function contrastRatio(a: RgbTuple, b: RgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Adjusts candidate accent luminance toward white (dark theme) or deep neutral (light theme)
 * until WCAG contrast reaches minRatio against surfaceBg.
 */
export function ensureContrastRgb(
  candidate: RgbTuple,
  surfaceBg: RgbTuple,
  isDarkTheme: boolean,
  minRatio = 4.5
): RgbTuple {
  if (contrastRatio(candidate, surfaceBg) >= minRatio) {
    return candidate;
  }
  const target = isDarkTheme ? { r: 255, g: 255, b: 255 } : { r: 16, g: 16, b: 20 };
  let lo = 0;
  let hi = 1;
  let best = target;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const probe = mixRgb(candidate, target, mid);
    if (contrastRatio(probe, surfaceBg) >= minRatio) {
      best = probe;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

export function bestForegroundFor(bg: RgbTuple): "#000000" | "#FFFFFF" {
  const black: RgbTuple = { r: 0, g: 0, b: 0 };
  const white: RgbTuple = { r: 255, g: 255, b: 255 };
  return contrastRatio(black, bg) >= contrastRatio(white, bg) ? "#000000" : "#FFFFFF";
}

export function computeDynamicColors(
  coverAccent: RgbTuple | null,
  coverWash: RgbTuple | null,
  theme: ThemePalette,
  intensity: "low" | "medium"
) {
  const rawAccent = coverAccent ?? theme.accentRgb;
  const rawWash = coverWash ?? theme.ambient0;

  // Keep dynamic accents tastefully balanced so neutral themes never clash.
  const softenedAccent = mixRgb(rawAccent, theme.accentRgb, intensity === "low" ? 0.3 : 0.12);
  const accessibleAccentRgb = ensureContrastRgb(softenedAccent, theme.surfaceRgb, theme.isDark, 4.5);
  const borderAccentRgb = ensureContrastRgb(rawAccent, theme.panelRgb, theme.isDark, 3.0);

  const washAlphaTop = theme.isDark
    ? intensity === "low"
      ? 0.2
      : 0.34
    : !coverWash
    ? 0
    : intensity === "low"
    ? 0.1
    : 0.18;
  const washAlphaMid = washAlphaTop * 0.42;

  const subtleTintRgb = !theme.isDark && !coverWash
    ? theme.surfaceRgb
    : mixRgb(theme.surfaceRgb, rawWash, theme.isDark ? 0.22 : 0.1);

  return {
    accent: rgbToHex(accessibleAccentRgb),
    accentRgb: accessibleAccentRgb,
    onAccent: bestForegroundFor(accessibleAccentRgb),
    washTop: rgbToRgbaString(rawWash, washAlphaTop),
    washMid: rgbToRgbaString(rawWash, washAlphaMid),
    washTopHex: rgbToHex(mixRgb(theme.baseRgb, rawWash, intensity === "low" ? 0.24 : 0.38)),
    subtleTint: rgbToRgbaString(subtleTintRgb, 1),
    glowBorder: rgbToRgbaString(borderAccentRgb, intensity === "low" ? 0.38 : 0.62),
    glowShadow: rgbToHex(borderAccentRgb),
  };
}
```

### `src/theme/DynamicThemeProvider.tsx`, `src/theme/useTheme.ts`, `src/theme/index.ts`

```tsx
// src/theme/DynamicThemeProvider.tsx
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
```

```ts
// src/theme/useTheme.ts
import { useColorScheme } from "react-native";
import { useSettings } from "../store/settings";
import { THEMES, type ResolvedTheme, type ThemeMode, type ThemePalette } from "./tokens";

export function resolveThemeId(mode: ThemeMode, systemScheme: "light" | "dark" | null | undefined): ResolvedTheme {
  if (mode === "system") return systemScheme === "light" ? "light" : "dark";
  return mode in THEMES ? mode : "dark";
}

export function useTheme(): ThemePalette {
  const mode = useSettings((s) => s.theme);
  const sys = useColorScheme();
  return THEMES[resolveThemeId(mode, sys)];
}
```

```ts
// src/theme/index.ts
export {
  THEMES,
  SPACING,
  RADII,
  SHADOWS,
  TYPOGRAPHY,
  MOTION,
  TOUCH_TARGET_MIN,
  CARD_PASTELS,
  rgbStr,
} from "./tokens";
export { resolveThemeId, useTheme } from "./useTheme";
export { DynamicThemeProvider, useDynamicTheme } from "./DynamicThemeProvider";
export { computeDynamicColors, contrastRatio, ensureContrastRgb, relativeLuminance } from "./colorContrast";
export type { ThemeMode, ResolvedTheme, ThemePalette, RgbTuple } from "./tokens";
export type { DynamicThemeValue } from "./DynamicThemeProvider";
```

---

## 8. Visual / Design Upgrade Notes

1. **Android Surface Depth:** `useNativeBlur` is currently iOS-only (`Platform.OS === "ios"`), so Android falls back to flat `rgbStr(theme.panelRgb, 0.95)`. Using `dyn.subtleTint`, a top highlight layer (`theme.glassHighlight` / `theme.glassInset`), or a subtle gradient tint gives both platforms rich depth.
2. **Alignment with `FloatingTabBar`:** `FloatingTabBar` sits at `left/right: 16` with `RADII.pill` (`999`), whereas `FloatingMiniPlayer` sits at `left/right: 14` with `RADII.xl` (`22`). Aligning `left/right` and radius creates a cleaner visual pair.
3. **Action Area Balance:** Three `44px` (`TOUCH_TARGET_MIN`) buttons + `gap: 10` on the right constrain horizontal space for `FitText` on narrower phones; tightening internal button gaps or giving Play/Pause a circular primary badge strengthens hierarchy.
4. **Unused Dynamic Tokens Already Available:** `dyn.subtleTint`, `dyn.glowShadow`, `dyn.washTop`, `theme.glassHighlight`, and `theme.glassInset` are already computed and ready to drop into `FloatingMiniPlayer`.
