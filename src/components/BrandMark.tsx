/**
 * Shared GAAN Brand SVG Marks & Spotify Icon — replaces SVG asset imports for React Native.
 */
import React from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTheme } from "../theme";

const logoPng = require("../assets/brand/Gaan-logo.png");
const textPng = require("../assets/brand/Gaan-Text.png");
const iconPng = require("../assets/brand/Gaan-icon.png");

export function BrandLogo({ size = 28 }: { size?: number }) {
  return <Image source={logoPng} style={{ width: size, height: size, borderRadius: size * 0.22 }} resizeMode="contain" />;
}

export function BrandIcon({ size = 28 }: { size?: number }) {
  return <Image source={iconPng} style={{ width: size, height: size, borderRadius: size * 0.22 }} resizeMode="contain" />;
}

export function BrandWordmark({ height = 20, color }: { height?: number; color?: string }) {
  const theme = useTheme();
  const wordmarkColor = color ?? (theme.id === "light" ? "#000000" : "#FFFFFF");
  return (
    <Image
      source={textPng}
      style={{ width: height * 3, height, tintColor: wordmarkColor }}
      resizeMode="contain"
    />
  );
}

export function BrandHeader({ height = 26, color }: { height?: number; color?: string }) {
  return (
    <View style={styles.row} accessibilityRole="header" accessibilityLabel="GAAN">
      <BrandLogo size={height} />
      <BrandWordmark height={Math.round(height * 0.72)} color={color} />
    </View>
  );
}

export function SpotifyIcon({ size = 20, color = "#1ED760" }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
});
