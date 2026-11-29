/**
 * Interactive 5-Ring Onboarding Cover Drum — ported from SOURCE src/components/CoverDrum.tsx.
 * Displays drifting cover rings that notch on onboarding step navigation and spin fast while restoring.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSettings } from "../store/settings";
import { RADII, useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { DRUM, type DrumCover } from "../utils/coverDrum";

const SPEEDS_MS = [28000, 34000, 26000, 38000, 31000];

export function CoverDrum({ turn, busy }: { turn: number; busy: boolean }) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const [front, setFront] = useState<DrumCover>(() => DRUM[2][0]);
  const offsets = useRef(DRUM.map(() => new Animated.Value(0))).current;
  const notch = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(notch, {
      toValue: turn * -36,
      friction: 7,
      tension: 65,
      useNativeDriver: true,
    }).start();
    const mid = DRUM[2];
    const idx = ((turn % mid.length) + mid.length) % mid.length;
    setFront(mid[idx]);
  }, [turn, notch]);

  useEffect(() => {
    if (reduceMotion) {
      offsets.forEach((v) => v.setValue(0));
      return;
    }
    const loops = offsets.map((val, idx) => {
      const dur = busy ? 4200 : SPEEDS_MS[idx % SPEEDS_MS.length];
      return Animated.loop(
        Animated.sequence([
          Animated.timing(val, {
            toValue: idx % 2 === 0 ? -180 : 180,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(val, {
            toValue: 0,
            duration: dur,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      );
    });
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [busy, reduceMotion, offsets]);

  const frontUri = resolveArtworkUri(front.art, 544);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {!!frontUri && (
        <Image
          source={{ uri: frontUri }}
          style={[StyleSheet.absoluteFill, { opacity: theme.isDark ? 0.42 : 0.25 }]}
          blurRadius={64}
          contentFit="cover"
          transition={500}
        />
      )}

      <View style={styles.ringsHost}>
        {DRUM.map((ring, r) => (
          <Animated.View
            key={r}
            style={[
              styles.ringRow,
              {
                transform: [{ translateX: Animated.add(offsets[r], r % 2 === 0 ? notch : Animated.multiply(notch, -1)) }],
              },
            ]}
          >
            <ScrollView
              horizontal
              scrollEnabled={false}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.ringContent}
            >
              {[...ring, ...ring].slice(0, 14).map((c, idx) => {
                const uri = resolveArtworkUri(c.art, 300);
                return (
                  <View key={`${r}-${idx}`} style={[styles.tile, { backgroundColor: theme.elevated }]}>
                    {!!uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
                  </View>
                );
              })}
            </ScrollView>
          </Animated.View>
        ))}
      </View>

      <LinearGradient
        colors={
          theme.isDark
            ? ["rgba(0,0,0,0.45)", "rgba(0,0,0,0.72)", "rgba(0,0,0,0.92)"]
            : ["rgba(246,246,248,0.45)", "rgba(246,246,248,0.78)", "rgba(246,246,248,0.95)"]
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
    gap: 10,
    transform: [{ rotate: "-6deg" }, { scale: 1.15 }],
    opacity: 0.72,
  },
  ringRow: {
    height: 92,
  },
  ringContent: {
    gap: 10,
    alignItems: "center",
  },
  tile: {
    width: 90,
    height: 90,
    borderRadius: RADII.md,
    overflow: "hidden",
  },
});
