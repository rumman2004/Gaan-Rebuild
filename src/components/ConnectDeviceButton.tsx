import React from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import * as Haptics from "expo-haptics";
import { MonitorSpeaker } from "lucide-react-native";
import {
  onlinePlaybackDeviceCount,
  remoteDeviceLabel,
  usePlaybackPresence,
} from "../store/playback";
import { useSession } from "../store/session";
import { useUI } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";

export interface ConnectDeviceButtonProps {
  variant?: "compact" | "bar" | "nowPlaying";
  lightOnDark?: boolean;
}

export function ConnectDeviceButton({
  variant = "compact",
  lightOnDark = false,
}: ConnectDeviceButtonProps) {
  const theme = useTheme();
  const accountMode = useSession((s) => s.mode === "account");
  const playback = usePlaybackPresence();
  const remoteLabel = remoteDeviceLabel(playback);
  const onlineCount = onlinePlaybackDeviceCount(playback);
  const hasOtherDevices = onlineCount > 1;
  const openDevicePicker = useUI((s) => s.openDevicePicker);

  if (!accountMode) return null;

  const isRemote = Boolean(remoteLabel);
  const activeColor = lightOnDark ? "#1ed760" : theme.successGreen;
  const idleColor = lightOnDark ? "rgba(255,255,255,0.78)" : theme.inkDim;
  const iconColor = isRemote ? activeColor : idleColor;
  const badgeBg = isRemote ? activeColor : theme.primary;
  const badgeTextColor = lightOnDark ? "#000000" : theme.onPrimary;

  const onPress = (e?: GestureResponderEvent) => {
    e?.stopPropagation?.();
    void Haptics.selectionAsync().catch(() => undefined);
    openDevicePicker();
  };

  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={
        remoteLabel
          ? `Connected to ${remoteLabel}. Switch playback device`
          : hasOtherDevices
          ? `Connect to a device (${onlineCount} online)`
          : "Connect to a device"
      }
      style={[
        styles.button,
        variant === "nowPlaying" && {
          backgroundColor: isRemote ? "rgba(30, 215, 96, 0.16)" : "rgba(255,255,255,0.1)",
          borderColor: isRemote ? "rgba(30, 215, 96, 0.38)" : "rgba(255,255,255,0.16)",
          borderWidth: 1,
          borderRadius: 999,
          paddingHorizontal: 10,
        },
      ]}
    >
      <View style={styles.iconWrap}>
        <MonitorSpeaker size={variant === "bar" ? 17 : 18} color={iconColor} />
        {(hasOtherDevices || isRemote) && (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: badgeBg,
                borderColor: lightOnDark ? "#121216" : theme.panel,
              },
            ]}
          >
            {hasOtherDevices ? (
              <Text style={[styles.badgeText, { color: badgeTextColor }]}>
                {onlineCount > 9 ? "9+" : String(onlineCount)}
              </Text>
            ) : null}
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -5,
    right: -7,
    minWidth: 14,
    height: 14,
    borderRadius: 7,
    paddingHorizontal: 3,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontSize: 9,
    fontWeight: "800",
    lineHeight: 11,
  },
});
