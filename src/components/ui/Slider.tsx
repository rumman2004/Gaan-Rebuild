/**
 * Gesture-driven Slider — interactive track bar supporting tap-to-seek and smooth pan scrub.
 */
import React, { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { MOTION, TOUCH_TARGET_MIN, useTheme } from "../../theme";

export interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  onChange?: (val: number) => void;
  onChangeComplete?: (val: number) => void;
  trackHeight?: number;
  thumbSize?: number;
  activeColor?: string;
  trackColor?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Slider({
  value,
  min = 0,
  max = 1,
  onChange,
  onChangeComplete,
  trackHeight = 4,
  thumbSize = 14,
  activeColor,
  trackColor,
  disabled = false,
  accessibilityLabel = "Slider",
  style,
}: SliderProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const dragging = useSharedValue(0);
  const span = Math.max(1e-6, max - min);
  const ratio = Math.max(0, Math.min(1, (value - min) / span));

  const valueFromX = (x: number) => {
    if (width <= 0) return value;
    const nextRatio = Math.max(0, Math.min(1, x / width));
    return min + nextRatio * span;
  };

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .onStart((e) => {
      dragging.value = withSpring(1, MOTION.springSnappy);
      const next = valueFromX(e.x);
      if (onChange) runOnJS(onChange)(next);
    })
    .onUpdate((e) => {
      const next = valueFromX(e.x);
      if (onChange) runOnJS(onChange)(next);
    })
    .onEnd((e) => {
      dragging.value = withSpring(0, MOTION.springSnappy);
      const next = valueFromX(e.x);
      if (onChangeComplete) runOnJS(onChangeComplete)(next);
    })
    .onFinalize(() => {
      dragging.value = withSpring(0, MOTION.springSnappy);
    });

  const tap = Gesture.Tap()
    .enabled(!disabled)
    .onEnd((e) => {
      const next = valueFromX(e.x);
      if (onChange) runOnJS(onChange)(next);
      if (onChangeComplete) runOnJS(onChangeComplete)(next);
    });

  const gesture = Gesture.Race(pan, tap);

  const thumbAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + dragging.value * 0.35 }],
  }));

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <GestureDetector gesture={gesture}>
      <View
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min, max, now: value }}
        style={[styles.container, style]}
      >
        <View style={[styles.track, { height: trackHeight, borderRadius: trackHeight / 2, backgroundColor: trackColor ?? theme.inkGhost }]}>
          <View
            style={[
              styles.fill,
              {
                width: `${ratio * 100}%`,
                height: trackHeight,
                borderRadius: trackHeight / 2,
                backgroundColor: activeColor ?? theme.accent,
              },
            ]}
          />
        </View>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: thumbSize,
              height: thumbSize,
              borderRadius: thumbSize / 2,
              backgroundColor: activeColor ?? theme.primary,
              left: Math.max(0, width * ratio - thumbSize / 2),
            },
            thumbAnimStyle,
          ]}
        />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: TOUCH_TARGET_MIN,
    justifyContent: "center",
    position: "relative",
  },
  track: {
    width: "100%",
    overflow: "hidden",
  },
  fill: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  thumb: {
    position: "absolute",
  },
});
