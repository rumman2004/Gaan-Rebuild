/**
 * GenreCard — colorful genre & mood tile with accent stripe bar and accessible contrast.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../../theme";

const GENRE_COLORS = [
  "#E13300",
  "#4B2AAD",
  "#023E8A",
  "#C9184A",
  "#2D6A4F",
  "#8D4E1D",
  "#1D5D9B",
  "#6B2D5C",
];

function colorFromTitle(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i++) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return GENRE_COLORS[Math.abs(hash) % GENRE_COLORS.length]!;
}

export interface GenreCardProps {
  title: string;
  color?: string | null;
  subtitle?: string;
  width?: number;
  height?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const GenreCard = React.memo(function GenreCard({
  title,
  color,
  subtitle,
  width = 160,
  height = 76,
  onPress,
  style,
}: GenreCardProps) {
  const theme = useTheme();
  const accent = color || colorFromTitle(title);

  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={`Browse ${title}`}
      style={({ pressed }) => [
        styles.card,
        {
          width,
          minHeight: Math.max(TOUCH_TARGET_MIN, height),
          backgroundColor: theme.panel,
          borderColor: theme.hairlineColor,
          opacity: pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={[`${accent}44`, `${accent}12`]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={[styles.accentBar, { backgroundColor: accent }]} />
      <View style={styles.content}>
        <Text style={[styles.title, { color: theme.inkHi }]} numberOfLines={2}>
          {title}
        </Text>
        {!!subtitle && (
          <Text style={[styles.subtitle, { color: theme.inkDim }]} numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    justifyContent: "center",
    paddingLeft: 18,
    paddingRight: 14,
    paddingVertical: 12,
  },
  accentBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 6,
  },
  content: {
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 11.5,
    fontWeight: "500",
  },
});
