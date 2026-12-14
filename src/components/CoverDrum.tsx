/** Lightweight animated artwork backdrop for onboarding. */
import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "../store/settings";
import { RADII, useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { DRUM } from "../utils/coverDrum";

const VISIBLE_RINGS = DRUM.slice(1, 4);
const SPEEDS_MS = [30000, 36000, 32000];

export function CoverDrum({ turn, busy }: { turn: number; busy: boolean }) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const offsets = useRef(VISIBLE_RINGS.map(() => new Animated.Value(0))).current;
  const notch = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.spring(notch, {
      toValue: turn * -36,
      friction: 8,
      tension: 55,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [turn, notch]);

  useEffect(() => {
    if (reduceMotion) {
      offsets.forEach((value) => value.setValue(0));
      return;
    }
    const loops = offsets.map((value, index) => Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: index % 2 === 0 ? -150 : 150,
          duration: busy ? 5000 : SPEEDS_MS[index],
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0,
          duration: busy ? 5000 : SPEEDS_MS[index],
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    ));
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [busy, reduceMotion, offsets]);

  const coverRows = useMemo(() => VISIBLE_RINGS.map((ring, row) => (
    <ScrollView
      key={row}
      horizontal
      scrollEnabled={false}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.ringContent}
    >
      {[...ring, ...ring].slice(0, 10).map((cover, index) => {
        const uri = resolveArtworkUri(cover.art, 180);
        return (
          <View key={`${row}-${index}`} style={[styles.tile, { backgroundColor: theme.elevated }]}>
            {!!uri && (
              <Image
                source={{ uri }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
                priority="low"
              />
            )}
          </View>
        );
      })}
    </ScrollView>
  )), [theme.elevated]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.ringsHost}>
        {coverRows.map((row, index) => (
          <Animated.View
            key={index}
            style={[
              styles.ringRow,
              {
                transform: [{
                  translateX: Animated.add(offsets[index], index % 2 === 0 ? notch : Animated.multiply(notch, -1)),
                }],
              },
            ]}
          >
            {row}
          </Animated.View>
        ))}
      </View>

      <LinearGradient
        colors={
          theme.isDark
            ? ["rgba(0,0,0,0.5)", "rgba(0,0,0,0.76)", "rgba(0,0,0,0.94)"]
            : ["rgba(246,246,248,0.5)", "rgba(246,246,248,0.8)", "rgba(246,246,248,0.96)"]
        }
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ringsHost: {
    flex: 1,
    justifyContent: "center",
    gap: 8,
    transform: [{ rotate: "-6deg" }, { scale: 1.1 }],
    opacity: 0.68,
  },
  ringRow: {
    height: 76,
  },
  ringContent: {
    gap: 8,
    alignItems: "center",
  },
  tile: {
    width: 76,
    height: 76,
    borderRadius: RADII.md,
    overflow: "hidden",
  },
});
