/**
 * AppShell — responsive shell container arranging TopBar, adaptive Sidebar/RightRail on tablet,
 * screen viewport, FloatingMiniPlayer / Tablet PlayerBar, FloatingTabBar, and Android BackHandler.
 */
import React, { useEffect, type ReactNode } from "react";
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { useUI } from "../../store/ui";
import { useTheme } from "../../theme";
import { PlayerBar } from "../PlayerBar";
import { Sidebar } from "../Sidebar";
import { TopBar } from "../TopBar";
import { FloatingMiniPlayer } from "./FloatingMiniPlayer";
import { FloatingTabBar } from "./FloatingTabBar";

export interface AppShellProps {
  children: ReactNode;
  rightRail?: ReactNode;
}

export function AppShell({ children, rightRail }: AppShellProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const goBack = useUI((s) => s.goBack);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => goBack());
    return () => sub.remove();
  }, [goBack]);

  if (!isTablet) {
    return (
      <View style={[styles.root, { backgroundColor: theme.base }]}>
        <TopBar />
        <View style={styles.mainArea}>{children}</View>
        <FloatingMiniPlayer />
        <FloatingTabBar />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.base }]}>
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
