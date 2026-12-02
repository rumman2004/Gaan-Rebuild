/**
 * FloatingMiniPlayer — detached floating pill mini player sitting directly above FloatingTabBar.
 * Supports tap or swipe-up to expand Full Player, horizontal swipe to skip Next/Prev,
 * animated enter/collapse transitions, frosted/translucent backdrop, subtle cover glow, and progress line.
 */
import React, { useEffect } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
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
import { useDisplayedPlaybackPosition } from "../../services/playbackSync/remoteProgress";
import { useLibrary } from "../../store/library";
import {
  isPlaybackDisconnected,
  playbackStatusSummary,
  remoteDeviceLabel,
  usePlaybackPresence,
} from "../../store/playback";
import { shownTrack, usePlayer } from "../../store/player";
import { useSession } from "../../store/session";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { MOTION, RADII, SHADOWS, TOUCH_TARGET_MIN, rgbStr, useDynamicTheme, useTheme } from "../../theme";
import { shortTitle } from "../../utils/format";
import { ConnectDeviceButton } from "../ConnectDeviceButton";
import { FitText } from "../FitText";
import { Artwork } from "../primitives";

export function FloatingMiniPlayer({ bottomOverride }: { bottomOverride?: number } = {}) {
  const theme = useTheme();
  const dyn = useDynamicTheme();
  const track = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const position = useDisplayedPlaybackPosition();
  const duration = usePlayer((s) => s.duration);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const accountMode = useSession((s) => s.mode === "account");
  const playback = usePlaybackPresence();
  const remoteLabel = remoteDeviceLabel(playback);
  const disconnected = isPlaybackDisconnected(playback, accountMode);
  const statusSummary = playbackStatusSummary(playback);

  const liked = useLibrary((s) => (track ? s.liked.some((t) => t.id === track.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const reduceDynamicBlur = useSettings((s) => s.reduceDynamicBlur);
  const liquidGlass = useSettings((s) => s.liquidGlass);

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

  const containerAnimStyle = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [
      { translateY: (1 - appear.value) * 22 },
      { translateX: dragX.value },
      { scale: 0.96 + appear.value * 0.04 },
    ],
  }));

  const expandPlayer = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    useUI.getState().openNowPlaying();
  };

  const skipNext = () => {
    if (disconnected) return;
    void Haptics.selectionAsync();
    next(true);
  };

  const skipPrev = () => {
    if (disconnected) return;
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
  const useNativeBlur = Platform.OS === "ios" && !reduceDynamicBlur && liquidGlass;
  const fallbackBg = rgbStr(theme.panelRgb, 0.95);
  const bottom = bottomOverride ?? miniPlayerBottom;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.anchor,
          { bottom },
          SHADOWS.lg,
          containerAnimStyle,
        ]}
      >
        <Pressable
          onPress={expandPlayer}
          accessibilityRole="button"
          accessibilityLabel={
            remoteLabel
              ? `Now playing ${track.title} by ${track.artist} on ${remoteLabel}. Tap or swipe up to expand.`
              : `Now playing ${track.title} by ${track.artist}. Tap or swipe up to expand.`
          }
          style={[
            styles.pill,
            {
              height: miniPlayerHeight,
              backgroundColor: useNativeBlur ? "transparent" : fallbackBg,
              borderColor: remoteLabel ? theme.successGreen : dyn.enabled ? dyn.glowBorder : theme.hairlineStrongColor,
            },
          ]}
        >
          {useNativeBlur ? (
            <BlurView
              intensity={72}
              tint={theme.isDark ? "dark" : "light"}
              style={StyleSheet.absoluteFill}
            />
          ) : null}

          <Artwork src={track.thumb} size={44} radius={RADII.sm} iconSize={16} />

          <View style={styles.meta}>
            <FitText text={shortTitle(track.title)} style={[styles.title, { color: theme.inkHi }]} />
            {disconnected && statusSummary ? (
              <Text style={[styles.artist, { color: theme.warningAmber }]} numberOfLines={1}>
                {statusSummary}
              </Text>
            ) : remoteLabel ? (
              <Text style={[styles.artist, { color: theme.successGreen, fontWeight: "600" }]} numberOfLines={1}>
                Playing on {remoteLabel}
              </Text>
            ) : (
              <Text style={[styles.artist, { color: theme.inkDim }]} numberOfLines={1}>
                {track.artist}
              </Text>
            )}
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

          <ConnectDeviceButton variant="compact" />

          <Pressable
            disabled={disconnected}
            onPress={(e) => {
              e?.stopPropagation?.();
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              toggle();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={playing ? "Pause" : "Play"}
            accessibilityState={{ disabled: disconnected }}
            style={[styles.actionBtn, disconnected ? { opacity: 0.45 } : null]}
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
            disabled={disconnected}
            onPress={(e) => {
              e?.stopPropagation?.();
              skipNext();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Next track"
            accessibilityState={{ disabled: disconnected }}
            style={[styles.actionBtn, disconnected ? { opacity: 0.45 } : null]}
          >
            <SkipForward size={18} color={theme.inkHi} fill={theme.inkHi} />
          </Pressable>

          <View style={[styles.progressTrack, { backgroundColor: theme.inkGhost }]}>
            <View style={[styles.progressFill, { width: `${progressRatio * 100}%`, backgroundColor: dyn.accent }]} />
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    left: 14,
    right: 14,
    zIndex: 65,
  },
  pill: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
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
    left: 12,
    right: 12,
    bottom: 0,
    height: 2.5,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
  },
});
