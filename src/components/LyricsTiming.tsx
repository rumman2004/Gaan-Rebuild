/**
 * Per-Song Lyrics Timing Nudge Control — ported from SOURCE src/components/LyricsTiming.tsx.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Minus, Plus } from "lucide-react-native";
import { describeLyricsShift, LYRICS_NUDGE_STEP, useLyricsNudge } from "../store/lyricsOffset";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";

export function LyricsTiming({ trackId, lightOnDark = false }: { trackId: string; lightOnDark?: boolean }) {
  const theme = useTheme();
  const nudge = useLyricsNudge((s) => s.nudges[trackId] ?? 0);
  const store = useLyricsNudge.getState;

  const fg = lightOnDark ? "rgba(255,255,255,0.88)" : theme.inkHi;
  const bg = lightOnDark ? "rgba(0,0,0,0.46)" : theme.elevated;

  return (
    <View style={[styles.pill, { backgroundColor: bg, borderColor: lightOnDark ? "rgba(255,255,255,0.12)" : theme.hairlineColor }]}>
      <Pressable
        onPress={() => store().nudge(trackId, -LYRICS_NUDGE_STEP)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Show lyrics earlier"
        style={styles.step}
      >
        <Minus size={16} color={fg} />
      </Pressable>
      <Pressable
        onPress={() => store().resetNudge(trackId)}
        disabled={!nudge}
        accessibilityRole="button"
        accessibilityLabel="Reset lyrics timing"
        style={styles.readout}
      >
        <Text style={[styles.label, { color: nudge ? theme.accent : fg }]}>
          {nudge ? describeLyricsShift(nudge) : "Lyrics timing"}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => store().nudge(trackId, LYRICS_NUDGE_STEP)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Show lyrics later"
        style={styles.step}
      >
        <Plus size={16} color={fg} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 4,
  },
  step: {
    minWidth: 38,
    minHeight: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  readout: {
    minWidth: 88,
    minHeight: 38,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontSize: 12.5,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});
