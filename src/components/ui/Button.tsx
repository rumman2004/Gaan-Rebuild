/**
 * Modular Button — Reanimated spring press scale + haptics + 44pt min target.
 */
import React, { type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import type { LucideIcon } from "lucide-react-native";
import { MOTION, RADII, TOUCH_TARGET_MIN, useTheme } from "../../theme";
import { useSettings } from "../../store/settings";

export type ButtonVariant = "primary" | "white" | "secondary" | "glass" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  haptic?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Button({
  variant = "glass",
  size = "md",
  icon: Icon,
  loading = false,
  disabled = false,
  haptic = true,
  accessibilityLabel,
  onPress,
  children,
  style,
}: ButtonProps) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const scale = useSharedValue(1);

  const minHeight = Math.max(TOUCH_TARGET_MIN, size === "lg" ? 48 : 44);
  const isPrimary = variant === "primary" || variant === "white";
  const bg = isPrimary
    ? theme.primary
    : variant === "danger"
    ? "rgba(255,69,58,0.16)"
    : variant === "secondary"
    ? theme.panel
    : variant === "glass"
    ? theme.elevated
    : "transparent";

  const fg = isPrimary
    ? theme.onPrimary
    : variant === "danger"
    ? theme.destructiveRed
    : theme.inkHi;

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = () => {
    if (!reduceMotion && !disabled && !loading) {
      scale.value = withSpring(0.96, MOTION.springSnappy);
    }
  };

  const handlePressOut = () => {
    if (!reduceMotion) {
      scale.value = withSpring(1, MOTION.springSnappy);
    }
  };

  const handlePress = () => {
    if (haptic) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress?.();
  };

  return (
    <AnimatedPressable
      disabled={disabled || loading}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (typeof children === "string" ? children : undefined)}
      style={[
        styles.base,
        {
          minHeight,
          paddingHorizontal: size === "sm" ? 14 : size === "lg" ? 24 : 20,
          backgroundColor: bg,
          borderWidth: variant === "glass" || variant === "secondary" ? StyleSheet.hairlineWidth : 0,
          borderColor: theme.hairlineColor,
          opacity: disabled ? 0.45 : 1,
        },
        animStyle,
        style,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : Icon ? <Icon size={size === "sm" ? 15 : 17} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: size === "sm" ? 13 : size === "lg" ? 16 : 15, fontWeight: "700" }}>{children}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
