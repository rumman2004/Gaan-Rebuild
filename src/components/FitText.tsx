/**
 * Single/multi-line Text with optional horizontal marquee for overflow titles —
 * mobile port of SOURCE src/components/FitText.tsx.
 */
import React, { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { useSettings } from "../store/settings";
import { useTheme } from "../theme";

export function FitText({
  text,
  lines = 1,
  style,
  numberOfLines,
  full,
}: {
  text: string;
  lines?: number;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
  full?: string;
  mode?: "auto" | "hover";
  className?: string;
}) {
  const theme = useTheme();
  const reduceAnim = useSettings((s) => s.reduceAnimation);
  const effectiveLines = numberOfLines ?? lines;
  const [boxW, setBoxW] = useState(0);
  const [textW, setTextW] = useState(0);
  const [anim] = useState(() => new Animated.Value(0));

  const overflow = effectiveLines === 1 && textW > boxW + 4 && boxW > 0 && !reduceAnim;

  useEffect(() => {
    anim.setValue(0);
    if (!overflow) return;
    const dist = textW - boxW + 24;
    const dur = Math.max(2500, Math.round((dist / 28) * 1000));
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(1400),
        Animated.timing(anim, { toValue: -dist, duration: dur, easing: Easing.linear, useNativeDriver: true }),
        Animated.delay(1200),
        Animated.timing(anim, { toValue: 0, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [overflow, boxW, textW, text]);

  if (effectiveLines !== 1) {
    return (
      <Text
        numberOfLines={effectiveLines}
        ellipsizeMode="tail"
        accessibilityLabel={full || text}
        style={[{ color: theme.inkHi }, style]}
      >
        {text}
      </Text>
    );
  }

  return (
    <View
      style={styles.host}
      onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}
      accessibilityLabel={full || text}
    >
      <Text
        numberOfLines={1}
        style={[styles.measure, style]}
        onLayout={(e) => setTextW(e.nativeEvent.layout.width)}
      >
        {text}
      </Text>
      {overflow ? (
        <Animated.Text
          numberOfLines={1}
          style={[{ color: theme.inkHi }, style, { width: textW + 24, transform: [{ translateX: anim }] }]}
        >
          {text}
        </Animated.Text>
      ) : (
        <Text numberOfLines={1} ellipsizeMode="tail" style={[{ color: theme.inkHi }, style]}>
          {text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { overflow: "hidden", width: "100%" },
  measure: { position: "absolute", opacity: 0, left: -9999, top: -9999 },
});
