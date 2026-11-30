/**
 * GreetingHeaderSection — time-of-day greeting with optional user name, Replay streak pill,
 * and quick Profile / Settings buttons (>=44pt touch targets).
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Settings, User } from "lucide-react-native";
import { shownName, useSession } from "../../store/session";
import { useUI } from "../../store/ui";
import { SPACING, TOUCH_TARGET_MIN, TYPOGRAPHY, useTheme } from "../../theme";
import { StreakChip } from "../Streak";

function timeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function GreetingHeaderSection() {
  const theme = useTheme();
  const session = useSession();
  const name = shownName(session);
  const openSettings = useUI((s) => s.openSettings);
  const openAccountModal = useUI((s) => s.openAccountModal);

  const initials = name ? name[0]!.toUpperCase() : null;

  return (
    <View style={styles.container}>
      <View style={styles.left}>
        <Text style={[TYPOGRAPHY.display, { color: theme.inkHi }]} numberOfLines={1}>
          {timeGreeting()}
        </Text>
        {!!name && (
          <Text style={[TYPOGRAPHY.sub, { color: theme.inkDim, marginTop: 2 }]} numberOfLines={1}>
            Welcome back, {name}
          </Text>
        )}
      </View>

      <View style={styles.actions}>
        <StreakChip />

        <Pressable
          onPress={() => openAccountModal(session.mode === "account" ? "profile" : "signin")}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={session.mode === "account" ? "Account profile" : "Sign in or profile"}
          style={({ pressed }) => [
            styles.iconBtn,
            {
              backgroundColor: theme.elevated,
              borderColor: theme.hairlineColor,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          {initials ? (
            <Text style={[styles.initial, { color: theme.inkHi }]}>{initials}</Text>
          ) : (
            <User size={18} color={theme.inkHi} />
          )}
        </Pressable>

        <Pressable
          onPress={() => openSettings("display")}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Open settings"
          style={({ pressed }) => [
            styles.iconBtn,
            {
              backgroundColor: theme.elevated,
              borderColor: theme.hairlineColor,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          <Settings size={18} color={theme.inkHi} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  left: {
    flex: 1,
    minWidth: 0,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: {
    fontSize: 15,
    fontWeight: "800",
  },
});
