/**
 * IconButton — >=44pt minimum touch target with subtle spring press animation and haptic option.
 */
import React from "react";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import type { LucideIcon } from "lucide-react-native";
import { MOTION, TOUCH_TARGET_MIN, useTheme } from "../../theme";
import { useSettings } from "../../store/settings";

export interface IconButtonProps {
  icon: LucideIcon;
  title: string;
  size?: number;
  buttonSize?: number;
  color?: string;
  fill?: string;
  backgroundColor?: string;
  active?: boolean;
  haptic?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function IconButton({
  icon: Icon,
  title,
  size = 20,
  buttonSize = TOUCH_TARGET_MIN,
  color,
  fill,
  backgroundColor,
  active = false,
  haptic = false,
  disabled = false,
  onPress,
  onLongPress,
  style,
}: IconButtonProps) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const scale = useSharedValue(1);
  const targetSize = Math.max(TOUCH_TARGET_MIN, buttonSize);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const resolvedColor = color ?? (active ? theme.accent : theme.inkHi);

  return (
    <AnimatedPressable
      onPress={() => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.();
      }}
      onLongPress={onLongPress}
      onPressIn={() => {
        if (!reduceMotion && !disabled) scale.value = withSpring(0.9, MOTION.springSnappy);
      }}
      onPressOut={() => {
        if (!reduceMotion) scale.value = withSpring(1, MOTION.springSnappy);
      }}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected: active, disabled }}
      style={[
        {
          minWidth: targetSize,
          minHeight: targetSize,
          borderRadius: targetSize / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: backgroundColor ?? (active ? theme.selectedTint : "transparent"),
          opacity: disabled ? 0.4 : 1,
        },
        animStyle,
        style,
      ]}
    >
      <Icon size={size} color={resolvedColor} fill={fill ?? "none"} />
    </AnimatedPressable>
  );
}
