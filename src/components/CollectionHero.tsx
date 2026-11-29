/**
 * Collection Hero Header — ported from SOURCE src/components/CollectionHero.tsx.
 * Renders a drifting multi-row cover wall behind a dark scrim with title, icon/mark, facts, and actions.
 */
import React, { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import type { LucideIcon } from "lucide-react-native";
import { useSettings } from "../store/settings";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { wallCovers } from "../utils/collection";
import { PAGE_TITLE_FONT_SIZES, titleStep } from "../utils/format";

const ROWS = 3;
const PER_ROW = 8;

export function CollectionHero({
  icon: Icon,
  mark,
  light,
  kind,
  title,
  covers,
  facts,
  children,
}: {
  icon?: LucideIcon;
  mark?: ReactNode;
  light?: string;
  kind: ReactNode;
  title: string;
  covers: ReadonlyArray<string | null | undefined>;
  facts: ReactNode;
  children: ReactNode;
}) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const tiles = useMemo(() => wallCovers(covers, ROWS * PER_ROW), [covers]);
  const shiftA = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      shiftA.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(shiftA, {
        toValue: 1,
        duration: 42000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, shiftA]);

  const titleFontSize = PAGE_TITLE_FONT_SIZES[titleStep(title)] + 4;

  return (
    <View style={[styles.host, { backgroundColor: theme.base }]}>
      <View pointerEvents="none" style={styles.wall}>
        {Array.from({ length: ROWS }, (_, r) => {
          const row = Array.from({ length: PER_ROW }, (__, i) => tiles[r * PER_ROW + i] ?? null);
          const dir = r % 2 ? 1 : -1;
          return (
            <Animated.View
              key={r}
              style={[
                styles.wallRow,
                {
                  transform: [
                    {
                      translateX: shiftA.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, dir * -220],
                      }),
                    },
                  ],
                },
              ]}
            >
              {[...row, ...row].map((src, idx) => {
                const uri = src ? resolveArtworkUri(src, 300) : null;
                return (
                  <View key={idx} style={[styles.wallTile, { backgroundColor: "rgba(255,255,255,0.05)" }]}>
                    {!!uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
                  </View>
                );
              })}
            </Animated.View>
          );
        })}
      </View>

      <LinearGradient
        pointerEvents="none"
        colors={["rgba(10,10,12,0.35)", "rgba(10,10,12,0.72)", theme.surface]}
        locations={[0, 0.62, 1]}
        style={StyleSheet.absoluteFill}
      />
      {!!light && (
        <LinearGradient
          pointerEvents="none"
          colors={[light, "transparent"]}
          start={{ x: 0, y: 1 }}
          end={{ x: 0.9, y: 0.2 }}
          style={[StyleSheet.absoluteFill, { opacity: 0.28 }]}
        />
      )}

      <View style={styles.content}>
        <View style={styles.kindRow}>
          {mark ??
            (Icon ? (
              <View style={styles.kindIcon}>
                <Icon size={14} color="#ffffff" />
              </View>
            ) : null)}
          {typeof kind === "string" ? <Text style={styles.kindText}>{kind}</Text> : kind}
        </View>

        <Text style={[styles.title, { fontSize: titleFontSize, lineHeight: titleFontSize * 1.08 }]} numberOfLines={3}>
          {title}
        </Text>

        {typeof facts === "string" ? <Text style={styles.factsText}>{facts}</Text> : <View style={styles.factsBox}>{facts}</View>}

        <View style={styles.actions}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "relative",
    overflow: "hidden",
    minHeight: 270,
    justifyContent: "flex-end",
  },
  wall: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.6,
    transform: [{ rotate: "-7deg" }, { scale: 1.25 }],
    justifyContent: "center",
    gap: 8,
  },
  wallRow: {
    flexDirection: "row",
    gap: 8,
  },
  wallTile: {
    width: 82,
    height: 82,
    borderRadius: RADII.sm,
    overflow: "hidden",
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 112,
    paddingBottom: 22,
  },
  kindRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  kindIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  kindText: {
    fontSize: 13,
    fontWeight: "600",
    color: "rgba(255,255,255,0.85)",
  },
  title: {
    marginTop: 8,
    fontWeight: "900",
    letterSpacing: -1,
    color: "#ffffff",
  },
  factsBox: {
    marginTop: 8,
  },
  factsText: {
    marginTop: 8,
    fontSize: 14,
    color: "rgba(255,255,255,0.78)",
  },
  actions: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    minHeight: TOUCH_TARGET_MIN,
  },
});
