/**
 * Shared authentication UI primitives reused by OnboardingScreen and AccountModals:
 * brand-accurate Google sign-in button, hairline dividers, and inline error banners.
 */
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { AlertCircle } from "lucide-react-native";
import { RADII, TOUCH_TARGET_MIN, rgbStr, useTheme } from "../theme";
import { GoogleIcon } from "./BrandMark";

/**
 * Branded "Continue with Google" pill button.
 * Use `tone="bright"` for top-level welcome CTAs and `tone="surface"` below a solid primary button.
 */
export function GoogleContinueButton({
  onPress,
  disabled,
  loading,
  tone = "surface",
}: {
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  tone?: "bright" | "surface";
}) {
  const theme = useTheme();
  const inactive = Boolean(disabled || loading);
  const bright = tone === "bright" || !theme.isDark;
  const bg = bright ? "#FFFFFF" : rgbStr(theme.elevatedRgb, 0.9);
  const borderColor = bright
    ? theme.isDark
      ? "rgba(255,255,255,0.20)"
      : "rgba(0,0,0,0.12)"
    : theme.hairlineStrongColor;
  const fg = bright ? "#141417" : theme.inkHi;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      style={({ pressed }) => [
        styles.pillBtn,
        {
          backgroundColor: bg,
          borderColor,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : <GoogleIcon size={19} />}
      <Text style={[styles.pillLabel, { color: fg }]}>Continue with Google</Text>
    </Pressable>
  );
}

/** Centered label flanked by horizontal hairlines for separating auth providers. */
export function AuthDivider({ label = "or" }: { label?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.dividerRow}>
      <View style={[styles.dividerLine, { backgroundColor: theme.hairlineColor }]} />
      <Text style={[styles.dividerText, { color: theme.inkFaint }]}>{label}</Text>
      <View style={[styles.dividerLine, { backgroundColor: theme.hairlineColor }]} />
    </View>
  );
}

/** Accessible alert banner for inline auth and validation errors. */
export function AuthErrorBanner({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.errBanner,
        {
          backgroundColor: theme.isDark ? "rgba(255,69,58,0.14)" : "rgba(255,59,48,0.10)",
          borderColor: theme.isDark ? "rgba(255,69,58,0.34)" : "rgba(255,59,48,0.28)",
        },
      ]}
    >
      <AlertCircle size={16} color={theme.destructiveRed} style={{ marginTop: 1 }} />
      <Text style={[styles.errText, { color: theme.destructiveRed }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pillBtn: {
    minHeight: Math.max(TOUCH_TARGET_MIN, 50),
    paddingHorizontal: 20,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  pillLabel: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  dividerText: {
    fontSize: 11.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  errBanner: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  errText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
});
