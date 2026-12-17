/**
 * Launch Brand Reveal & Dmaj9 Chime — ported from SOURCE public/intro-sound.js + intro.ts.
 * Plays intro-chime.wav asynchronously over the native bridge unless reduceAnimation is enabled.
 */
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Asset } from "expo-asset";
import { playIntroSoundAsset } from "../services/audioBridge";
import { useSettings } from "../store/settings";
import { useTheme } from "../theme";
import { BrandLogo, BrandWordmark } from "./BrandMark";
import { shouldPlayIntro, markIntroShown } from "../services/intro";

export function StartupIntro({ onDone }: { onDone?: () => void }) {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  const opacity = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(0.88)).current;
  const ringScale = useRef(new Animated.Value(0.7)).current;
  const ringOpacity = useRef(new Animated.Value(0.6)).current;

  useEffect(() => {
    // If the intro should not play (warm start, already shown), skip immediately.
    if (!shouldPlayIntro()) {
      setVisible(false);
      onDoneRef.current?.();
      return;
    }

    let cancelled = false;
    let entrance: Animated.CompositeAnimation | null = null;
    let exit: Animated.CompositeAnimation | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (reduceMotion) {
      timer = setTimeout(() => {
        markIntroShown();
        setVisible(false);
        onDoneRef.current?.();
      }, 120);
      return () => {
        cancelled = true;
        if (timer) clearTimeout(timer);
      };
    }

    void (async () => {
      try {
        const asset = Asset.fromModule(require("../assets/brand/intro-chime.wav"));
        await asset.downloadAsync();
        if (cancelled) return;
        const uri = asset.localUri ?? asset.uri;
        if (uri) await playIntroSoundAsset(uri);
      } catch {
        /* Intro audio is optional; never delay the UI for it. */
      }
    })();

    entrance = Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 7, tension: 95, useNativeDriver: true }),
      Animated.timing(ringScale, { toValue: 1.45, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(ringOpacity, { toValue: 0, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    entrance.start();

    timer = setTimeout(() => {
      markIntroShown();
      setFading(true);
      exit = Animated.timing(opacity, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      exit.start(({ finished }) => {
        if (!finished || cancelled) return;
        setVisible(false);
        onDoneRef.current?.();
      });
    }, 500);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      entrance?.stop();
      exit?.stop();
    };
  }, [reduceMotion, opacity, scale, ringScale, ringOpacity]);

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
      <TouchableOpacity
        accessibilityLabel="Skip intro"
        onPress={() => {
          markIntroShown();
          setVisible(false);
          onDoneRef.current?.();
        }}
        style={styles.skip}
      >
        <Text style={styles.skipText}>Skip</Text>
      </TouchableOpacity>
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
  skip: {
    position: "absolute",
    bottom: 48,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "rgba(0, 0, 0, 0.35)",
  },
  skipText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
});
