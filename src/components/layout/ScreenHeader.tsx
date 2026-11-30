/**
 * ScreenHeader — standardized screen header with optional back button, title, subtitle, and right actions.
 */
import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { SPACING, TOUCH_TARGET_MIN, TYPOGRAPHY, useTheme } from "../../theme";

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightSlot?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function ScreenHeader({ title, subtitle, onBack, rightSlot, style }: ScreenHeaderProps) {
  const theme = useTheme();
  return (
    <View style={[styles.container, style]}>
      <View style={styles.leftRow}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [
              styles.backBtn,
              { backgroundColor: theme.elevated, opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <ChevronLeft size={20} color={theme.inkHi} />
          </Pressable>
        ) : null}
        <View style={styles.titleWrap}>
          <Text style={[TYPOGRAPHY.h1, { color: theme.inkHi }]} numberOfLines={1}>
            {title}
          </Text>
          {!!subtitle && (
            <Text style={[TYPOGRAPHY.sub, { color: theme.inkDim, marginTop: 2 }]} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>
      </View>
      {rightSlot ? <View style={styles.right}>{rightSlot}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  leftRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  backBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  titleWrap: {
    flex: 1,
    minWidth: 0,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
});
