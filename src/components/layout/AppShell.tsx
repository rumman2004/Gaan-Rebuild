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
