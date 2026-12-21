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
import { useSpotify } from "../../store/spotify";
import { useUI } from "../../store/ui";
import { MOTION, RADII, SHADOWS, TOUCH_TARGET_MIN, rgbStr, useDynamicTheme, useTheme } from "../../theme";
import { SpotifyIcon } from "../BrandMark";

export type FloatingTabName = "home" | "explore" | "spotify" | "search" | "library";

interface TabDef {
  name: FloatingTabName;
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
}

const EXPLORE_TAB: TabDef = { name: "explore", label: "Explore", icon: Compass };
const SPOTIFY_TAB: TabDef = { name: "spotify", label: "Spotify", icon: SpotifyIcon };

function buildTabs(spotifyConnected: boolean): TabDef[] {
  return [
    { name: "home", label: "Home", icon: Music2 },
    spotifyConnected ? SPOTIFY_TAB : EXPLORE_TAB,
    { name: "search", label: "Search", icon: SearchIcon },
    { name: "library", label: "Library", icon: Library },
  ];
}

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
  const spotifyConnected = useSpotify((s) => s.status.connected);

  const tabs = buildTabs(spotifyConnected);
  const { tabBarBottom, tabBarHeight, keyboardVisible, nowPlayingOpen, isTablet } = useFloatingInsets();
  const [barWidth, setBarWidth] = useState(0);

  const activeTab: FloatingTabName = tabs.some((t) => t.name === view.name)
    ? (view.name as FloatingTabName)
    : view.name === "playlists"
    ? "library"
    : "home";

  const activeIndex = Math.max(0, tabs.findIndex((t) => t.name === activeTab));
  const pillX = useSharedValue(0);
  const innerPad = 6;
  const tabWidth = barWidth > innerPad * 2 ? (barWidth - innerPad * 2) / tabs.length : 0;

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

        {tabs.map(({ name, label, icon: Icon }) => {
          const active = activeTab === name;
          const color = active ? dyn.accent : theme.inkDim;
          return (
            <Pressable
              key={name}
              onPress={() => {
                if (view.name === name && !view.param) return;
                void Haptics.selectionAsync();
                navigate({ name });
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={label}
              style={styles.tabItem}
            >
              <Icon size={20} color={name === "spotify" ? "#1ED760" : color} />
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
