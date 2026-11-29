/**
 * 10-Band Parametric Graphic Equalizer Board — ported from SOURCE src/views/SettingsView.tsx.
 * Features live SVG smooth spline response curve, 10 vertical gesture sliders (-12 to +12 dB),
 * presets selector, save custom preset, delete custom preset, reset, and auto-headroom switch.
 */
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { Plus, RotateCcw, Trash2 } from "lucide-react-native";
import Svg, { Line, Path } from "react-native-svg";
import { EQ_BANDS, EQ_PRESET_LIMIT, useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { EQ_RANGE, eqGainFromY, eqY } from "../utils/eqScale";
import { Btn, Switch } from "./primitives";

const SLIDER_H = 148;
const THUMB_PX = 16;

function bandLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz);
}

function BandSlider({
  freq,
  gain,
  disabled,
  onChange,
}: {
  freq: number;
  gain: number;
  disabled: boolean;
  onChange: (db: number) => void;
}) {
  const theme = useTheme();
  const topY = eqY(gain, SLIDER_H, THUMB_PX);
  const centerY = eqY(0, SLIDER_H, THUMB_PX);

  const updateAt = (y: number) => {
    if (disabled) return;
    const db = eqGainFromY(y, SLIDER_H, THUMB_PX);
    onChange(db);
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(!disabled)
    .onBegin((e) => {
      void Haptics.selectionAsync().catch(() => undefined);
      updateAt(e.y);
    })
    .onUpdate((e) => updateAt(e.y));

  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!disabled)
    .onEnd((e) => {
      void Haptics.selectionAsync().catch(() => undefined);
      updateAt(e.y);
    });

  const fillTop = Math.min(topY, centerY);
  const fillHeight = Math.abs(topY - centerY);

  return (
    <View style={styles.bandCol}>
      <Text style={[styles.dbText, { color: gain === 0 ? theme.inkFaint : theme.accent }]}>
        {gain > 0 ? `+${gain}` : String(gain)}
      </Text>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View style={[styles.faderTouch, { height: SLIDER_H, opacity: disabled ? 0.45 : 1 }]}>
          <View style={[styles.faderRail, { backgroundColor: theme.hairlineStrongColor }]} />
          <View
            style={[
              styles.faderZero,
              { top: centerY - 0.5, backgroundColor: theme.inkGhost },
            ]}
          />
          <View
            style={[
              styles.faderFill,
              { top: fillTop, height: fillHeight, backgroundColor: theme.accent },
            ]}
          />
          <View
            style={[
              styles.faderThumb,
              {
                top: topY - THUMB_PX / 2,
                backgroundColor: theme.primary,
                borderColor: theme.accent,
              },
            ]}
          />
        </View>
      </GestureDetector>
      <Text style={[styles.freqText, { color: theme.inkDim }]}>{bandLabel(freq)}</Text>
    </View>
  );
}

const BUILTIN_PRESETS: { name: string; gains: number[]; builtIn: true }[] = [
  { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], builtIn: true },
  { name: "Bass Boost", gains: [5, 4, 3, 1.5, 0, 0, 0, 0, 0.5, 1], builtIn: true },
  { name: "Vocal Clarity", gains: [-2, -1.5, -0.5, 1, 3, 4, 3.5, 2, 0.5, 0], builtIn: true },
  { name: "Treble Lift", gains: [0, 0, 0, 0, 0.5, 1, 2.5, 4, 5, 4.5], builtIn: true },
  { name: "Electronic", gains: [4.5, 3.5, 1.5, 0, -1, 1.5, 2.5, 3.5, 4.5, 5], builtIn: true },
  { name: "Late Night", gains: [2.5, 2, 0.5, 0, 1.5, 2, 1.5, -1, -2, -2.5], builtIn: true },
];

export function EQBoard() {
  const theme = useTheme();
  const eqEnabled = useSettings((s) => s.eqEnabled);
  const eqGains = useSettings((s) => s.eqGains);
  const userPresets = useSettings((s) => s.eqPresets);
  const eqAutoHeadroom = useSettings((s) => s.eqAutoHeadroom);
  const setEqEnabled = useSettings((s) => s.setEqEnabled);
  const setEqGains = useSettings((s) => s.setEqGains);
  const saveEqPreset = useSettings((s) => s.saveEqPreset);
  const deleteEqPreset = useSettings((s) => s.deleteEqPreset);
  const setEqAutoHeadroom = useSettings((s) => s.setEqAutoHeadroom);

  const [graphW, setGraphW] = useState(320);

  const allPresets = useMemo(
    () => [
      ...BUILTIN_PRESETS,
      ...userPresets.map((p) => ({ name: p.name, gains: p.gains, builtIn: false })),
    ],
    [userPresets]
  );

  const matchedPreset = useMemo(() => {
    return allPresets.find((p) => p.gains.every((g, i) => Math.abs((eqGains[i] ?? 0) - g) < 0.01)) ?? null;
  }, [allPresets, eqGains]);

  const setEqBand = (index: number, db: number) => {
    const next = [...eqGains];
    while (next.length < 10) next.push(0);
    next[index] = db;
    setEqGains(next);
  };

  const resetEq = () => setEqGains(Array(10).fill(0));

  const curvePath = useMemo(() => {
    const H = 68;
    const padX = 12;
    const usableW = Math.max(40, graphW - padX * 2);
    const pts = EQ_BANDS.map((_, i) => {
      const x = padX + (i / (EQ_BANDS.length - 1)) * usableW;
      const g = Math.max(-EQ_RANGE, Math.min(EQ_RANGE, eqGains[i] ?? 0));
      const y = H / 2 - (g / EQ_RANGE) * (H / 2 - 8);
      return { x, y };
    });
    if (!pts.length) return "";
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const mx = (p0.x + p1.x) / 2;
      d += ` C ${mx.toFixed(1)} ${p0.y.toFixed(1)}, ${mx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  }, [eqGains, graphW]);

  const onSavePreset = () => {
    if (userPresets.length >= EQ_PRESET_LIMIT) {
      useUI.getState().toast(`Preset limit reached (${EQ_PRESET_LIMIT})`, "warning");
      return;
    }
    useUI.getState().openDialog({
      title: "Save EQ preset",
      initialValue: `Custom ${userPresets.length + 1}`,
      placeholder: "Preset name",
      confirmLabel: "Save",
      onConfirm: (name) => {
        const clean = name.trim();
        if (!clean) return;
        saveEqPreset(clean, eqGains);
        useUI.getState().toast(`Saved preset "${clean}"`, "success");
      },
    });
  };

  return (
    <View style={[styles.board, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
      <View style={styles.topRow}>
        <View>
          <Text style={[styles.title, { color: theme.inkHi }]}>10-Band Equalizer</Text>
          <Text style={{ fontSize: 12, color: theme.inkDim }}>
            {matchedPreset ? `Preset: ${matchedPreset.name}` : "Custom curve"}
          </Text>
        </View>
        <Switch checked={eqEnabled} onChange={setEqEnabled} label="Enable equalizer" />
      </View>

      {/* Response Curve SVG */}
      <View
        onLayout={(e) => setGraphW(e.nativeEvent.layout.width)}
        style={[styles.curveBox, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
      >
        <Svg width={graphW} height={68}>
          <Line x1={12} y1={34} x2={Math.max(20, graphW - 12)} y2={34} stroke={theme.hairlineStrongColor} strokeWidth={1} strokeDasharray="3 3" />
          {curvePath ? (
            <Path
              d={curvePath}
              fill="none"
              stroke={eqEnabled ? theme.accent : theme.inkFaint}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          ) : null}
        </Svg>
      </View>

      {/* 10 Faders */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.fadersRow}>
        {EQ_BANDS.map((freq, i) => (
          <BandSlider
            key={freq}
            freq={freq}
            gain={eqGains[i] ?? 0}
            disabled={!eqEnabled}
            onChange={(db) => setEqBand(i, db)}
          />
        ))}
      </ScrollView>

      {/* Presets Strip */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
        {allPresets.map((p) => {
          const active = matchedPreset?.name === p.name;
          return (
            <Pressable
              key={p.name}
              onPress={() => {
                setEqGains([...p.gains]);
                if (!eqEnabled) setEqEnabled(true);
              }}
              style={[
                styles.presetChip,
                {
                  backgroundColor: active ? theme.primary : theme.panel,
                  borderColor: theme.hairlineColor,
                },
              ]}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: active ? theme.onPrimary : theme.inkHi }}>
                {p.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.footerActions}>
        <Btn variant="glass" size="sm" icon={Plus} onPress={onSavePreset}>
          Save preset
        </Btn>
        {matchedPreset && !matchedPreset.builtIn && (
          <Btn
            variant="danger"
            size="sm"
            icon={Trash2}
            onPress={() => deleteEqPreset(matchedPreset.name)}
          >
            Delete
          </Btn>
        )}
        <Btn variant="ghost" size="sm" icon={RotateCcw} onPress={resetEq}>
          Flatten
        </Btn>
      </View>

      <View style={[styles.headroomRow, { borderTopColor: theme.hairlineColor }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: theme.inkHi }}>Auto headroom gain</Text>
          <Text style={{ fontSize: 12, color: theme.inkDim }}>
            Prevents digital clipping when boosting bass or treble bands
          </Text>
        </View>
        <Switch checked={eqAutoHeadroom} onChange={setEqAutoHeadroom} label="Auto headroom" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  board: {
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 15.5,
    fontWeight: "800",
  },
  curveBox: {
    height: 68,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  fadersRow: {
    flexDirection: "row",
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  bandCol: {
    width: 40,
    alignItems: "center",
    gap: 4,
  },
  dbText: {
    fontSize: 11,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  faderTouch: {
    width: 40,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  faderRail: {
    width: 4,
    height: "100%",
    borderRadius: 2,
  },
  faderZero: {
    position: "absolute",
    left: 8,
    right: 8,
    height: 1,
  },
  faderFill: {
    position: "absolute",
    width: 4,
    borderRadius: 2,
  },
  faderThumb: {
    position: "absolute",
    width: THUMB_PX,
    height: THUMB_PX,
    borderRadius: THUMB_PX / 2,
    borderWidth: 2,
  },
  freqText: {
    fontSize: 11,
    fontWeight: "600",
  },
  presetRow: {
    flexDirection: "row",
    gap: 8,
  },
  presetChip: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
  },
  footerActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  headroomRow: {
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: TOUCH_TARGET_MIN,
  },
});
