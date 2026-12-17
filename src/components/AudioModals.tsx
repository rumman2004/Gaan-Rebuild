/**
 * Sleep Timer & Audio Output Route Picker Controls — ported from SOURCE PlayerBar/audio-output.
 */
import React, { useEffect, useState } from "react";
import { AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bluetooth, Check, Headphones, Moon, Speaker, Volume2, X } from "lucide-react-native";
import { useOutputDevices, setOutputDevice } from "../services/audio";
import { openAirPlayRoutePicker } from "../services/audioBridge";
import { useSettings } from "../store/settings";
import {
  formatSleepLeft,
  parseSleepMinutes,
  SLEEP_MAX_MINUTES,
  useSleepTimer,
} from "../store/sleepTimer";
import { useUI, type MenuItem } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { OutputDeviceChoice } from "../utils/audioOutput";
import { Btn } from "./primitives";

export function useSleepStatus(): { left: string | null; endOfSong: boolean; status: string | null } {
  const endsAt = useSleepTimer((s) => s.endsAt);
  const endOfSong = useSleepTimer((s) => s.endOfSong);
  const [now, setNow] = useState(() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const [appState, setAppState] = useState(AppState.currentState);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => setAppState(next));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (endsAt == null) return;
    setNow(typeof performance !== "undefined" ? performance.now() : Date.now());
    const id = setInterval(() => {
      if (appState !== "active") return;
      setNow(typeof performance !== "undefined" ? performance.now() : Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [endsAt, appState]);

  const left = endsAt != null ? formatSleepLeft(endsAt - now) : null;
  const status = endOfSong ? "Stops after this song" : left ? `Stops in ${left}` : null;
  return { left, endOfSong, status };
}

export function openSleepTimerMenu(): void {
  const ui = useUI.getState();
  const sleep = useSleepTimer.getState();
  const endsAt = sleep.endsAt;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const status = sleep.endOfSong
    ? "Stops after this song"
    : endsAt != null
    ? `Stops in ${formatSleepLeft(endsAt - now)}`
    : null;

  const start = (minutes: number, label: string) => {
    sleep.start(minutes);
    ui.toast(`Music stops in ${label}`, "info");
  };
  const preset = (minutes: number, label: string): MenuItem => ({
    label,
    action: () => start(minutes, label),
  });

  const items: MenuItem[] = [
    { label: status ?? "Sleep timer", header: true },
    preset(5, "5 minutes"),
    preset(15, "15 minutes"),
    preset(30, "30 minutes"),
    preset(45, "45 minutes"),
    preset(60, "1 hour"),
    preset(120, "2 hours"),
    {
      label: "End of this song",
      checked: sleep.endOfSong,
      action: () => {
        sleep.startEndOfSong();
        ui.toast("Music stops after this song", "info");
      },
    },
    {
      label: "Custom time…",
      action: () =>
        ui.openDialog({
          title: "Sleep timer",
          body: "Stop the music after how long? Minutes, or hours and minutes like 1:30 — up to 12 hours.",
          initialValue: "60",
          placeholder: "Minutes or 1:30",
          confirmLabel: "Start",
          onConfirm: (value) => {
            const minutes = parseSleepMinutes(value);
            if (minutes == null || minutes < 1 || minutes > SLEEP_MAX_MINUTES) {
              useUI.getState().toast("Enter a time from 1 minute to 12 hours", "error");
              return;
            }
            start(minutes, formatSleepLeft(minutes * 60_000));
          },
        }),
    },
    ...(status
      ? [
          {
            label: "Turn off timer",
            danger: true,
            separatorBefore: true,
            action: () => sleep.cancel(),
          },
        ]
      : []),
  ];

  ui.openContextMenu(0, 0, items);
}

export function SleepTimerButton({ color }: { color?: string }) {
  const theme = useTheme();
  const { left, status } = useSleepStatus();
  const fg = status ? theme.accent : color ?? theme.inkDim;

  return (
    <Pressable
      onPress={openSleepTimerMenu}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={status ? `Sleep timer: ${status}` : "Sleep timer"}
      style={styles.sleepBtn}
    >
      <Moon size={18} color={fg} />
      {!!left && <Text style={[styles.sleepLeft, { color: fg }]}>{left}</Text>}
    </Pressable>
  );
}

function deviceIcon(type: OutputDeviceChoice["type"]) {
  switch (type) {
    case "bluetooth":
      return Bluetooth;
    case "wired":
      return Headphones;
    default:
      return Speaker;
  }
}

export function OutputRouteModal() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const visible = useUI((s) => s.outputPickerOpen);
  const close = () => useUI.getState().setOutputPickerOpen(false);
  const { devices, refresh } = useOutputDevices();
  const sinkId = useSettings((s) => s.audioSinkId);
  const setAudioSinkId = useSettings((s) => s.setAudioSinkId);

  useEffect(() => {
    if (visible) void refresh();
  }, [visible]);

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: theme.panel,
              borderColor: theme.hairlineColor,
              paddingBottom: Math.max(18, insets.bottom + 8),
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.sheetHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Volume2 size={20} color={theme.accent} />
              <Text style={[styles.sheetTitle, { color: theme.inkHi }]}>Audio Output</Text>
            </View>
            <Pressable onPress={close} hitSlop={10} style={styles.closeBtn} accessibilityLabel="Close audio output picker">
              <X size={20} color={theme.inkDim} />
            </Pressable>
          </View>

          {Platform.OS === "ios" && (
            <View style={{ paddingHorizontal: 18, marginBottom: 10 }}>
              <Btn
                variant="primary"
                onPress={() => {
                  close();
                  void openAirPlayRoutePicker();
                }}
              >
                Open AirPlay &amp; Bluetooth Picker
              </Btn>
            </View>
          )}

          <ScrollView style={{ paddingHorizontal: 12, maxHeight: 320 }}>
            {devices.map((dev) => {
              const Icon = deviceIcon(dev.type);
              const selected = dev.activeDefault || (sinkId && dev.deviceId === sinkId) || (!sinkId && dev.isDefault);
              return (
                <Pressable
                  key={dev.deviceId || dev.label}
                  onPress={async () => {
                    const nextId = dev.deviceId;
                    setAudioSinkId(nextId);
                    await setOutputDevice(nextId);
                    await refresh();
                    useUI.getState().toast(`Output: ${dev.label}`);
                    close();
                  }}
                  style={[
                    styles.devRow,
                    { backgroundColor: selected ? theme.selectedTint : "transparent" },
                  ]}
                >
                  <Icon size={20} color={selected ? theme.accent : theme.inkHi} />
                  <Text
                    style={{ flex: 1, fontSize: 15, fontWeight: "600", color: selected ? theme.accent : theme.inkHi }}
                    numberOfLines={1}
                  >
                    {dev.label}
                  </Text>
                  {selected && <Check size={18} color={theme.accent} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sleepBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  sleepLeft: {
    fontSize: 11.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: "800",
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  devRow: {
    minHeight: 50,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
});
