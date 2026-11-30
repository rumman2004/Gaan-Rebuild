/**
 * SectionHeader — unified section title, optional subtitle, optional artist eyebrow avatar,
 * and optional "See all" action button (>=44pt hit area).
 */
import React, { type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { SPACING, TOUCH_TARGET_MIN, TYPOGRAPHY, useTheme } from "../../theme";
import { Artwork } from "../primitives";

export interface SectionEyebrow {
  label: string;
  name: string;
  thumb?: string;
  artistId?: string;
}

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: SectionEyebrow;
  onEyebrowPress?: () => void;
  actionLabel?: string;
  onSeeAll?: () => void;
  rightSlot?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function SectionHeader({
  title,
  subtitle,
  eyebrow,
  onEyebrowPress,
  actionLabel = "See all",
  onSeeAll,
  rightSlot,
  style,
}: SectionHeaderProps) {
  const theme = useTheme();

  return (
    <View style={[styles.container, style]}>
      {eyebrow ? (
        <View style={styles.row}>
          <Pressable
            onPress={onEyebrowPress}
            accessibilityRole="button"
            accessibilityLabel={`${eyebrow.label} ${eyebrow.name}`}
            style={({ pressed }) => [styles.eyebrowTap, { opacity: pressed ? 0.78 : 1 }]}
          >
            <Artwork src={eyebrow.thumb} size={42} radius={21} iconSize={16} />
            <View style={styles.eyebrowText}>
              <Text style={[TYPOGRAPHY.eyebrow, { color: theme.inkFaint }]}>{eyebrow.label}</Text>
              <Text style={[TYPOGRAPHY.h2, { color: theme.inkHi }]} numberOfLines={1}>
                {eyebrow.name}
              </Text>
            </View>
          </Pressable>
          {onSeeAll ? (
            <Pressable
              onPress={onSeeAll}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${actionLabel} ${title}`}
              style={({ pressed }) => [styles.seeAllBtn, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.seeAllText, { color: theme.accent }]}>{actionLabel}</Text>
              <ChevronRight size={16} color={theme.accent} />
            </Pressable>
          ) : (
            rightSlot
          )}
        </View>
      ) : (
        <View style={styles.row}>
          <View style={styles.titleCol}>
            <Text style={[TYPOGRAPHY.h2, { color: theme.inkHi }]} numberOfLines={1}>
              {title}
            </Text>
            {!!subtitle && (
              <Text style={[TYPOGRAPHY.sub, { color: theme.inkFaint, marginTop: 2 }]} numberOfLines={2}>
                {subtitle}
              </Text>
            )}
          </View>
          {onSeeAll ? (
            <Pressable
              onPress={onSeeAll}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${actionLabel} ${title}`}
              style={({ pressed }) => [styles.seeAllBtn, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[styles.seeAllText, { color: theme.accent }]}>{actionLabel}</Text>
              <ChevronRight size={16} color={theme.accent} />
            </Pressable>
          ) : (
            rightSlot
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACING.md,
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  eyebrowTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: TOUCH_TARGET_MIN,
  },
  eyebrowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  seeAllBtn: {
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  seeAllText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
});
