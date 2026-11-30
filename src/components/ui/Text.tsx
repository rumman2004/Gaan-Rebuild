/**
 * Semantic Typography Component — maps TYPOGRAPHY & theme ink tokens.
 */
import React from "react";
import { Text as RNText, type TextProps, type TextStyle } from "react-native";
import { TYPOGRAPHY, useTheme } from "../../theme";

export type TextVariant = keyof typeof TYPOGRAPHY;
export type TextTone = "hi" | "default" | "dim" | "faint" | "ghost" | "accent" | "danger" | "onPrimary";

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  tone?: TextTone;
  color?: string;
  align?: TextStyle["textAlign"];
}

export function AppText({
  variant = "body",
  tone = "default",
  color,
  align,
  style,
  children,
  ...rest
}: AppTextProps) {
  const theme = useTheme();

  const resolvedColor =
    color ??
    (tone === "hi"
      ? theme.inkHi
      : tone === "dim"
      ? theme.inkDim
      : tone === "faint"
      ? theme.inkFaint
      : tone === "ghost"
      ? theme.inkGhost
      : tone === "accent"
      ? theme.accent
      : tone === "danger"
      ? theme.destructiveRed
      : tone === "onPrimary"
      ? theme.onPrimary
      : theme.ink);

  return (
    <RNText
      style={[TYPOGRAPHY[variant], { color: resolvedColor }, align ? { textAlign: align } : null, style]}
      {...rest}
    >
      {children}
    </RNText>
  );
}
