/**
 * Layered Cover Stack Card — ported from SOURCE src/components/CoverStack.tsx.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AlertTriangle, MoreHorizontal, Music2, type LucideIcon } from "lucide-react-native";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { FitText } from "./FitText";
import { Artwork, PlayOverlay } from "./primitives";

export function CoverStack({
  covers,
  title,
  subtitle,
  onOpen,
  onPlay,
  onMenu,
  warn,
  fallback: Fallback = Music2,
  size = 152,
}: {
  covers: ReadonlyArray<string | null | undefined>;
  title: string;
  subtitle: string;
  onOpen: () => void;
  onPlay?: () => void;
  onMenu?: () => void;
  warn?: boolean;
  fallback?: LucideIcon;
  size?: number;
}) {
  const theme = useTheme();
  const shown = [...new Set(covers.filter((c): c is string => !!c))].slice(0, 3);

  return (
    <View style={{ width: size }}>
      <Pressable
        onPress={onOpen}
        onLongPress={onMenu}
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
        style={[styles.stage, { width: size, height: size }]}
      >
        {shown[2] && (
          <View style={[styles.backLayer, { top: 0, width: size - 20, height: size - 20, left: 10, opacity: 0.45 }]}>
            <Artwork src={shown[2]} size={size - 20} radius={10} />
          </View>
        )}
        {shown[1] && (
          <View style={[styles.backLayer, { top: 6, width: size - 10, height: size - 10, left: 5, opacity: 0.72 }]}>
            <Artwork src={shown[1]} size={size - 10} radius={11} />
          </View>
        )}
        <View style={[styles.frontLayer, { width: size, height: size - 12, top: 12, backgroundColor: theme.elevated }]}>
          {shown[0] ? (
            <Artwork src={shown[0]} size={size} radius={12} iconSize={28} style={{ height: size - 12 }} />
          ) : (
            <View style={styles.emptyBox}>
              <Fallback size={30} color={theme.inkGhost} />
            </View>
          )}
        </View>

        {warn && (
          <View style={styles.warnBadge}>
            <AlertTriangle size={14} color={theme.warningAmber} />
          </View>
        )}

        {onMenu && (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              onMenu();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Options for ${title}`}
            style={styles.menuBtn}
          >
            <MoreHorizontal size={16} color="#ffffff" />
          </Pressable>
        )}

        {onPlay && (
          <View style={styles.playPin}>
            <PlayOverlay title={`Play ${title}`} onPress={onPlay} />
          </View>
        )}
      </Pressable>

      <Pressable onPress={onOpen} style={styles.meta}>
        <FitText text={title} style={[styles.title, { color: theme.inkHi }]} />
        <Text
          style={[styles.sub, { color: warn ? theme.warningAmber : theme.inkDim }]}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: "relative",
  },
  backLayer: {
    position: "absolute",
    borderRadius: 11,
    overflow: "hidden",
  },
  frontLayer: {
    position: "absolute",
    left: 0,
    borderRadius: 12,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  warnBadge: {
    position: "absolute",
    top: 18,
    left: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.68)",
    alignItems: "center",
    justifyContent: "center",
  },
  menuBtn: {
    position: "absolute",
    top: 14,
    right: 6,
    minWidth: 34,
    minHeight: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.58)",
    alignItems: "center",
    justifyContent: "center",
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
  },
  meta: {
    marginTop: 8,
    minHeight: TOUCH_TARGET_MIN,
  },
  title: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  sub: {
    fontSize: 12.5,
    marginTop: 2,
  },
});
