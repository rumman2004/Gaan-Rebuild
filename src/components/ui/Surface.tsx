/**
 * Surface Container — semantic elevation & border container using theme tokens.
 */
import React, { type ReactNode } from "react";
import { View, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { RADII, SHADOWS, useTheme } from "../../theme";

export type SurfaceElevation = "base" | "surface" | "panel" | "elevated" | "glass";

export interface SurfaceProps extends ViewProps {
  elevation?: SurfaceElevation;
  radius?: keyof typeof RADII | number;
  shadow?: keyof typeof SHADOWS;
  bordered?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

export function Surface({
  elevation = "panel",
  radius = "lg",
  shadow = "none",
  bordered = false,
  style,
  children,
  ...rest
}: SurfaceProps) {
  const theme = useTheme();
  const backgroundColor =
    elevation === "base"
      ? theme.base
      : elevation === "surface"
      ? theme.surface
      : elevation === "elevated"
      ? theme.elevated
      : elevation === "glass"
      ? theme.glassBg
      : theme.panel;

  const borderRadius = typeof radius === "number" ? radius : RADII[radius];

  return (
    <View
      style={[
        {
          backgroundColor,
          borderRadius,
          ...(bordered ? { borderWidth: 1, borderColor: theme.hairlineColor } : null),
        },
        SHADOWS[shadow],
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}
