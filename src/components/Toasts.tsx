/**
 * Floating Toast Notification Stack — ported from SOURCE src/components/Toasts.tsx.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertTriangle, Check, Info, X } from "lucide-react-native";
import { useUI, type ToastItem, type ToastKind } from "../store/ui";
import { RADII, useTheme } from "../theme";

function toastStyle(kind: ToastKind) {
  switch (kind) {
    case "success":
      return { Icon: Check, fg: "#34d399" };
    case "error":
      return { Icon: X, fg: "#f87171" };
    case "warning":
      return { Icon: AlertTriangle, fg: "#fbbf24" };
    default:
      return { Icon: Info, fg: "#ffffff" };
  }
}

export function Toasts() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const toasts = useUI((s) => s.toasts);
  const dismiss = useUI((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.host, { top: Math.max(14, insets.top + 8) }]}
    >
      {[...toasts].reverse().map((t: ToastItem) => {
        const { Icon, fg } = toastStyle(t.kind);
        return (
          <Pressable
            key={t.id}
            onPress={() => dismiss(t.id)}
            style={[
              styles.pill,
              {
                backgroundColor: theme.isDark ? "rgba(24,24,28,0.95)" : "rgba(28,28,32,0.94)",
                borderColor: "rgba(255,255,255,0.14)",
              },
            ]}
          >
            <View style={styles.iconCircle}>
              <Icon size={15} color={fg} />
            </View>
            <Text style={styles.msg} numberOfLines={3}>
              {t.message}
            </Text>
            {t.action && (
              <Pressable
                onPress={() => {
                  dismiss(t.id);
                  t.action?.onPress();
                }}
                hitSlop={8}
                style={styles.actionPill}
              >
                <Text style={styles.actionLabel}>{t.action.label}</Text>
              </Pressable>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 200,
    alignItems: "center",
    gap: 8,
  },
  pill: {
    maxWidth: 440,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 10,
  },
  iconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  msg: {
    flexShrink: 1,
    color: "#ffffff",
    fontSize: 13.5,
    fontWeight: "600",
  },
  actionPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  actionLabel: {
    color: "#ffffff",
    fontSize: 12.5,
    fontWeight: "700",
  },
});
