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
