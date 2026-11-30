/**
 * Chip & ChipGroup — pill filter / mood / action tags with accessibility & 40-44pt ergonomic hit targets.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import type { LucideIcon } from "lucide-react-native";
import { RADII, SPACING, TOUCH_TARGET_MIN, useTheme } from "../../theme";

export interface ChipProps {
  label: string;
  active?: boolean;
  icon?: LucideIcon;
  tintColor?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function Chip({ label, active = false, icon: Icon, tintColor, onPress, style }: ChipProps) {
  const theme = useTheme();
  const bg = active ? theme.primary : tintColor ?? theme.elevated;
  const fg = active ? theme.onPrimary : theme.inkHi;

  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress?.();
      }}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: bg,
          borderColor: active ? theme.primary : theme.hairlineColor,
          opacity: pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      {Icon ? <Icon size={14} color={active ? theme.onPrimary : theme.inkDim} /> : null}
      <Text style={[styles.label, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipGroup<T extends string>({
  items,
  active,
  onSelect,
  style,
}: {
  items: ReadonlyArray<{ key: T; label: string; icon?: LucideIcon }>;
  active?: T;
  onSelect: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.group, style]}
    >
      {items.map((item) => (
        <Chip
          key={item.key}
          label={item.label}
          icon={item.icon}
          active={active !== undefined && item.key === active}
          onPress={() => onSelect(item.key)}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  group: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    gap: SPACING.sm,
    alignItems: "center",
  },
  chip: {
    minHeight: Math.max(38, TOUCH_TARGET_MIN - 4),
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
  },
});
