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
