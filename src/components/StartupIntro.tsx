/**
 * Launch Brand Reveal & Dmaj9 Chime — ported from SOURCE public/intro-sound.js + intro.ts.
 * Plays intro-chime.wav asynchronously over the native bridge unless reduceAnimation is enabled.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Asset } from "expo-asset";
import { playIntroSoundAsset } from "../services/audioBridge";
import { useSettings } from "../store/settings";
import { useTheme } from "../theme";
import { BrandLogo, BrandWordmark } from "./BrandMark";

export function StartupIntro({ onDone }: { onDone?: () => void }) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(0.88)).current;
  const ringScale = useRef(new Animated.Value(0.7)).current;
  const ringOpacity = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    void (async () => {
      try {
        const asset = Asset.fromModule(require("../assets/brand/intro-chime.wav"));
        await asset.downloadAsync();
        const uri = asset.localUri ?? asset.uri;
        if (uri) await playIntroSoundAsset(uri);
      } catch {
        /* ignore audio intro failures */
      }
    })();

    if (reduceMotion) {
      const t = setTimeout(() => {
        setVisible(false);
        onDone?.();
      }, 280);
      return () => clearTimeout(t);
    }

    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 7, tension: 95, useNativeDriver: true }),
      Animated.timing(ringScale, { toValue: 1.55, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(ringOpacity, { toValue: 0, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(() => {
      setFading(true);
      Animated.timing(opacity, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setVisible(false);
        onDone?.();
      });
    }, 600);

    return () => clearTimeout(timer);
  }, [reduceMotion, onDone, opacity, scale, ringScale, ringOpacity]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents={fading ? "none" : "auto"}
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { backgroundColor: theme.base, opacity },
      ]}
    >
      <View style={styles.center}>
        <Animated.View
          style={[
            styles.pulseRing,
            {
              borderColor: theme.accent,
              opacity: ringOpacity,
              transform: [{ scale: ringScale }],
            },
          ]}
        />
        <Animated.View style={[styles.lockup, { transform: [{ scale }] }]}>
          <BrandLogo size={72} />
          <BrandWordmark height={35} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    zIndex: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  pulseRing: {
    position: "absolute",
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
  },
  lockup: {
    alignItems: "center",
    gap: 16,
  },
});
