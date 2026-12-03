/**
 * Gesture-Driven SeekBar & VolumeSlider — ported from SOURCE src/components/Controls.tsx.
 * Uses react-native-gesture-handler Pan + Tap gestures over a 44pt touch target, displays
 * buffered progress bar and scrub time tooltip while dragging, and toggles remaining duration on tap.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { Volume1, Volume2, VolumeX } from "lucide-react-native";
import { useDisplayedPlaybackPosition } from "../services/playbackSync/remoteProgress";
import { isPlaybackDisconnected, isRemotePlayback, usePlayback, usePlaybackPresence } from "../store/playback";
import { usePlayer } from "../store/player";
import { useSession } from "../store/session";
import { useSettings } from "../store/settings";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { fmtTime } from "../utils/format";

export function SeekBar({
  large = false,
  lightOnDark = false,
  disabled = false,
}: {
  large?: boolean;
  lightOnDark?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const position = useDisplayedPlaybackPosition();
  const duration = usePlayer((s) => s.duration);
  const buffered = usePlayer((s) => s.buffered);
  const localPlaying = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const seekNonce = usePlayer((s) => s.seekNonce);
  const seek = usePlayer((s) => s.seek);
  const playbackSpeed = useSettings((s) => s.playbackSpeed);
  const accountMode = useSession((s) => s.mode === "account");
  const playback = usePlaybackPresence();
  const remote = isRemotePlayback(playback);
  const disconnected = isPlaybackDisconnected(playback, accountMode);
  const controlsDisabled = disabled || disconnected;

  const isPlaying = remote ? Boolean(playback.state?.playing && playback.phase === "connected") : localPlaying;
  const activeRate = remote ? (playback.state?.playbackRate ?? 1) : playbackSpeed;

  const [dragValue, setDragValue] = useState<number | null>(null);
  const dragValueRef = useRef<number | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);
  const [trackWidth, setTrackWidth] = useState(1);
  const trackWidthRef = useRef(1);

  const updateDragValue = (next: number | null) => {
    dragValueRef.current = next;
    setDragValue(next);
  };

  const known = duration > 0;
  const max = known ? duration : 1;
  const shown = dragValue ?? (known ? Math.min(position, max) : position);
  const pct = known ? Math.min(1, Math.max(0, shown / max)) : 0;
  const bufPct = Math.min(1, Math.max(buffered, pct));

  const progressAnim = useRef(new Animated.Value(pct)).current;
  const glideRef = useRef<{ baseRatio: number; startedAt: number; rate: number } | null>(null);
  const lastSeekNonceRef = useRef(seekNonce);

  useEffect(() => {
    const seekChanged = lastSeekNonceRef.current !== seekNonce;
    lastSeekNonceRef.current = seekNonce;

    if (dragValue !== null || !known || !isPlaying || buffering || controlsDisabled) {
      progressAnim.stopAnimation();
      glideRef.current = null;
      progressAnim.setValue(pct);
      return;
    }

    const now = Date.now();
    const g = glideRef.current;
    const expectedRatio = g
      ? Math.min(1, g.baseRatio + (((now - g.startedAt) / 1000) * g.rate) / max)
      : -1;
    const driftSec = g ? Math.abs(expectedRatio - pct) * max : Infinity;
    const rateChanged = g ? Math.abs(g.rate - activeRate) > 0.01 : true;

    if (!seekChanged && g && !rateChanged && driftSec <= 0.45) {
      return;
    }

    progressAnim.stopAnimation();
    progressAnim.setValue(pct);
    const remainingMs = Math.max(0, ((max - shown) / Math.max(0.5, activeRate)) * 1000);
    glideRef.current = { baseRatio: pct, startedAt: now, rate: activeRate };
    if (remainingMs > 40) {
      Animated.timing(progressAnim, {
        toValue: 1,
        duration: remainingMs,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
    }
  }, [pct, shown, max, known, isPlaying, buffering, dragValue, seekNonce, controlsDisabled, activeRate, progressAnim]);

  const valueAt = (x: number): number => {
    const w = Math.max(1, trackWidthRef.current);
    const ratio = Math.min(1, Math.max(0, x / w));
    return ratio * max;
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(known && !controlsDisabled)
    .activeOffsetX([-3, 3])
    .onBegin((e) => {
      void Haptics.selectionAsync().catch(() => undefined);
      updateDragValue(valueAt(e.x));
    })
    .onUpdate((e) => {
      updateDragValue(valueAt(e.x));
    })
    .onEnd((e) => {
      const target = valueAt(e.x);
      updateDragValue(null);
      seek(Math.min(target, max));
    })
    .onFinalize(() => {
      const pending = dragValueRef.current;
      updateDragValue(null);
      if (pending !== null) seek(Math.min(pending, max));
    });

  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(known && !controlsDisabled)
    .onEnd((e) => {
      void Haptics.selectionAsync().catch(() => undefined);
      updateDragValue(null);
      seek(Math.min(valueAt(e.x), max));
    });

  const gesture = Gesture.Race(pan, tap);

  const onTrackLayout = (e: LayoutChangeEvent) => {
    const nextWidth = Math.max(1, Math.round(e.nativeEvent.layout.width));
    trackWidthRef.current = nextWidth;
    setTrackWidth((prev) => (prev === nextWidth ? prev : nextWidth));
  };

  const fgColor = lightOnDark ? "rgba(255,255,255,0.68)" : theme.inkDim;
  const activeColor = lightOnDark ? "#ffffff" : theme.primary;
  const railColor = lightOnDark ? "rgba(255,255,255,0.18)" : theme.inkGhost;
  const bufColor = lightOnDark ? "rgba(255,255,255,0.34)" : theme.hairlineStrongColor;
  const thumbSize = dragValue !== null ? 16 : large ? 13 : 11;
  const fillTranslateX = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-trackWidth, 0],
    extrapolate: "clamp",
  });
  const thumbTranslateX = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, trackWidth],
    extrapolate: "clamp",
  });

  return (
    <View style={{ width: "100%" }}>
      <GestureDetector gesture={gesture}>
        <View
          onLayout={onTrackLayout}
          accessibilityRole="adjustable"
          accessibilityLabel="Seek playback position"
          style={styles.touchArea}
        >
          <View style={[styles.rail, { height: large || dragValue !== null ? 6 : 4, backgroundColor: railColor }]}>
            <View
              style={[
                styles.fill,
                {
                  width: trackWidth,
                  backgroundColor: bufColor,
                  transform: [{ translateX: -trackWidth * (1 - bufPct) }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.fill,
                {
                  width: trackWidth,
                  backgroundColor: activeColor,
                  transform: [{ translateX: fillTranslateX }],
                },
              ]}
            />
          </View>
          {known && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.thumb,
                {
                  width: thumbSize,
                  height: thumbSize,
                  borderRadius: 8,
                  backgroundColor: activeColor,
                  left: 0,
                  marginLeft: -(thumbSize / 2),
                  transform: [{ translateX: thumbTranslateX }],
                },
              ]}
            />
          )}
        </View>
      </GestureDetector>
      <View style={styles.timesRow}>
        <Text style={[styles.timeText, { color: fgColor }]}>{fmtTime(shown)}</Text>
        <Pressable onPress={() => setShowRemaining((v) => !v)} hitSlop={12}>
          <Text style={[styles.timeText, { color: fgColor }]}>
            {showRemaining ? `-${fmtTime(Math.max(0, duration - shown))}` : fmtTime(duration)}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export function VolumeRow({
  lightOnDark = false,
  disabled = false,
}: {
  lightOnDark?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const accountMode = useSession((s) => s.mode === "account");
  const disconnected = usePlayback((s) => isPlaybackDisconnected(s, accountMode));
  const controlsDisabled = disabled || disconnected;
  const widthRef = useRef(1);
  const pct = muted ? 0 : volume;

  const updateAt = (x: number) => {
    if (controlsDisabled) return;
    const ratio = Math.min(1, Math.max(0, x / Math.max(1, widthRef.current)));
    setVolume(ratio);
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(!controlsDisabled)
    .onBegin((e) => updateAt(e.x))
    .onUpdate((e) => updateAt(e.x));

  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!controlsDisabled)
    .onEnd((e) => updateAt(e.x));

  const iconColor = lightOnDark ? "rgba(255,255,255,0.72)" : theme.inkDim;
  const activeColor = lightOnDark ? "#ffffff" : theme.primary;
  const railColor = lightOnDark ? "rgba(255,255,255,0.18)" : theme.inkGhost;

  return (
    <View style={[styles.volumeRow, controlsDisabled ? { opacity: 0.45 } : null]}>
      <Pressable
        disabled={controlsDisabled}
        onPress={toggleMute}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={muted ? "Unmute" : "Mute"}
        accessibilityState={{ disabled: controlsDisabled }}
        style={styles.volIconBtn}
      >
        {muted || volume === 0 ? <VolumeX size={18} color={iconColor} /> : <Volume1 size={18} color={iconColor} />}
      </Pressable>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View
          onLayout={(e) => {
            widthRef.current = Math.max(1, e.nativeEvent.layout.width);
          }}
          style={[styles.touchArea, { flex: 1 }]}
        >
          <View style={[styles.rail, { height: 4, backgroundColor: railColor }]}>
            <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: activeColor }]} />
          </View>
          <View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                width: 12,
                height: 12,
                borderRadius: 6,
                backgroundColor: activeColor,
                left: `${pct * 100}%`,
                marginLeft: -6,
              },
            ]}
          />
        </View>
      </GestureDetector>
      <Pressable
        disabled={controlsDisabled}
        onPress={() => setVolume(1)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Max volume"
        accessibilityState={{ disabled: controlsDisabled }}
        style={styles.volIconBtn}
      >
        <Volume2 size={18} color={iconColor} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  touchArea: {
    height: TOUCH_TARGET_MIN,
    justifyContent: "center",
    position: "relative",
  },
  rail: {
    width: "100%",
    borderRadius: 99,
    overflow: "hidden",
    position: "relative",
  },
  fill: {
    position: "absolute",
    top: 0,
    left: 0,
    bottom: 0,
    borderRadius: 99,
  },
  thumb: {
    position: "absolute",
  },
  timesRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: -6,
  },
  timeText: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  volumeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
  },
  volIconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
