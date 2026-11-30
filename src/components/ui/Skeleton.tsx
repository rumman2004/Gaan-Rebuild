/**
 * Skeleton Loading Placeholders — animated Reanimated shimmer/pulse blocks respecting reduceAnimation.
 */
import React, { useEffect } from "react";
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { RADII, SPACING, useTheme } from "../../theme";
import { useSettings } from "../../store/settings";

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

export function Skeleton({ width = "100%", height = 16, radius = RADII.sm, style }: SkeletonProps) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    if (reduceMotion) {
      opacity.value = 0.55;
      return;
    }
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.85, { duration: 850, easing: Easing.inOut(Easing.ease) }),
        withTiming(0.4, { duration: 850, easing: Easing.inOut(Easing.ease) })
      ),
      -1,
      false
    );
    return () => cancelAnimation(opacity);
  }, [reduceMotion, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: theme.elevated,
        },
        animStyle,
        style,
      ]}
    />
  );
}

export function CardSkeleton({ size = 152, circle = false }: { size?: number; circle?: boolean }) {
  return (
    <View style={{ width: size }}>
      <Skeleton width={size} height={size} radius={circle ? size / 2 : RADII.md} />
      <Skeleton width={Math.round(size * 0.78)} height={14} style={{ marginTop: 8 }} />
      <Skeleton width={Math.round(size * 0.5)} height={12} style={{ marginTop: 6 }} />
    </View>
  );
}

export function RowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View style={{ paddingHorizontal: SPACING.lg, gap: 10 }}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.row}>
          <Skeleton width={48} height={48} radius={RADII.sm} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="66%" height={14} />
            <Skeleton width="42%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ShelfSkeleton({ count = 4, circle = false }: { count?: number; circle?: boolean }) {
  return (
    <View style={{ marginBottom: 24 }}>
      <View style={{ paddingHorizontal: SPACING.lg, marginBottom: 12 }}>
        <Skeleton width={170} height={20} radius={6} />
      </View>
      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: SPACING.lg, overflow: "hidden" }}>
        {Array.from({ length: count }).map((_, i) => (
          <CardSkeleton key={i} circle={circle} />
        ))}
      </View>
    </View>
  );
}

export function HeroSkeleton({ height = 276 }: { height?: number }) {
  return (
    <View style={{ paddingHorizontal: SPACING.lg, marginBottom: 24 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}>
        <Skeleton width={180} height={22} radius={6} />
        <Skeleton width={56} height={18} radius={6} />
      </View>
      <View style={{ flexDirection: "row", gap: 10, height }}>
        <Skeleton width="58%" height={height} radius={RADII.xl} />
        <Skeleton width="18%" height={height} radius={RADII.xl} />
        <Skeleton width="18%" height={height} radius={RADII.xl} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 60,
  },
});
