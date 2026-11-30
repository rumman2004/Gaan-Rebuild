/**
 * GAAN Design Tokens — ported verbatim from desktop src/index.css.
 * Supports all 4 visual themes: "dark", "light", "olive", "pookie" + "system".
 */

export type ResolvedTheme = "dark" | "light" | "olive" | "pookie";
export type ThemeMode = "system" | ResolvedTheme;

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export interface ThemePalette {
  id: ResolvedTheme;
  isDark: boolean;
  /** Primary accent (hex / rgb) */
  accent: string;
  accentRgb: RgbTuple;
  /** Shell background base */
  base: string;
  baseRgb: RgbTuple;
  /** Content surface */
  surface: string;
  surfaceRgb: RgbTuple;
  /** Card / menu panel */
  panel: string;
  panelRgb: RgbTuple;
  /** Raised interactive element */
  elevated: string;
  elevatedRgb: RgbTuple;
  /** Primary button background */
  primary: string;
  primaryRgb: RgbTuple;
  /** Text/icon on primary button */
  onPrimary: string;
  /** High-emphasis text */
  inkHi: string;
  /** Standard body text */
  ink: string;
  /** Muted secondary text */
  inkDim: string;
  /** Subtle disabled/tertiary text */
  inkFaint: string;
  /** Very subtle placeholder/icon tint */
  inkGhost: string;
  /** Fallback ambient gradient colors */
  ambient0: RgbTuple;
  ambient1: RgbTuple;
  /** Glass & chrome overlays */
  hairlineColor: string;
  hairlineStrongColor: string;
  selectedTint: string;
  glassBg: string;
  glassStrongBg: string;
  glassHighlight: string;
  glassInset: string;
  playerGlassBg: string;
  chromeGlassBg: string;
  topFadeFrom: string;
  topFadeMid: string;
  /** Semantic accent tokens */
  likedRed: string;
  destructiveRed: string;
  warningAmber: string;
  successGreen: string;
}

export function rgbStr(rgb: RgbTuple, alpha = 1): string {
  return alpha >= 1 ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})` : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export const THEMES: Record<ResolvedTheme, ThemePalette> = {
  dark: {
    id: "dark",
    isDark: true,
    accent: "#FFFFFF",
    accentRgb: { r: 255, g: 255, b: 255 },
    base: "#000000",
    baseRgb: { r: 0, g: 0, b: 0 },
    surface: "#0D0D0F",
    surfaceRgb: { r: 13, g: 13, b: 15 },
    panel: "#1C1C1E",
    panelRgb: { r: 28, g: 28, b: 30 },
    elevated: "#2C2C2E",
    elevatedRgb: { r: 44, g: 44, b: 46 },
    primary: "#FFFFFF",
    primaryRgb: { r: 255, g: 255, b: 255 },
    onPrimary: "#000000",
    inkHi: "#FFFFFF",
    ink: "#FFFFFF",
    inkDim: "#8E8E93",
    inkFaint: "rgba(255, 255, 255, 0.55)",
    inkGhost: "rgba(255, 255, 255, 0.25)",
    ambient0: { r: 60, g: 60, b: 64 },
    ambient1: { r: 40, g: 40, b: 44 },
    hairlineColor: "rgba(255, 255, 255, 0.10)",
    hairlineStrongColor: "rgba(255, 255, 255, 0.15)",
    selectedTint: "rgba(255, 255, 255, 0.14)",
    glassBg: "rgba(18, 18, 18, 0.40)",
    glassStrongBg: "rgba(17, 17, 19, 0.98)",
    glassHighlight: "rgba(255, 255, 255, 0.045)",
    glassInset: "rgba(255, 255, 255, 0.50)",
    playerGlassBg: "rgba(0, 0, 0, 0.86)",
    chromeGlassBg: "rgba(0, 0, 0, 0.72)",
    topFadeFrom: "rgba(0, 0, 0, 0.92)",
    topFadeMid: "rgba(0, 0, 0, 0.55)",
    likedRed: "#FF375F",
    destructiveRed: "#FF453A",
    warningAmber: "#FF9F0A",
    successGreen: "#30D158",
  },
  light: {
    id: "light",
    isDark: false,
    accent: "#18181B",
    accentRgb: { r: 24, g: 24, b: 27 },
    base: "#F2F2F7",
    baseRgb: { r: 242, g: 242, b: 247 },
    surface: "#FFFFFF",
    surfaceRgb: { r: 255, g: 255, b: 255 },
    panel: "#E8E8ED",
    panelRgb: { r: 232, g: 232, b: 237 },
    elevated: "#FFFFFF",
    elevatedRgb: { r: 255, g: 255, b: 255 },
    primary: "#18181B",
    primaryRgb: { r: 24, g: 24, b: 27 },
    onPrimary: "#FFFFFF",
    inkHi: "#141417",
    ink: "#27272A",
    inkDim: "#71717A",
    inkFaint: "#A1A1AA",
    inkGhost: "#D4D4D8",
    ambient0: { r: 220, g: 220, b: 226 },
    ambient1: { r: 235, g: 235, b: 240 },
    hairlineColor: "rgba(0, 0, 0, 0.08)",
    hairlineStrongColor: "rgba(0, 0, 0, 0.12)",
    selectedTint: "rgba(24, 24, 27, 0.08)",
    glassBg: "rgba(255, 255, 255, 0.75)",
    glassStrongBg: "rgba(255, 255, 255, 0.98)",
    glassHighlight: "rgba(255, 255, 255, 0.60)",
    glassInset: "rgba(255, 255, 255, 0.80)",
    playerGlassBg: "rgba(245, 245, 247, 0.92)",
    chromeGlassBg: "rgba(242, 242, 247, 0.85)",
    topFadeFrom: "rgba(242, 242, 247, 0.95)",
    topFadeMid: "rgba(242, 242, 247, 0.60)",
    likedRed: "#FF2D55",
    destructiveRed: "#FF3B30",
    warningAmber: "#FF9500",
    successGreen: "#34C759",
  },
  olive: {
    id: "olive",
    isDark: true,
    accent: "#FFF3D5",
    accentRgb: { r: 255, g: 243, b: 213 },
    base: "#161F17",
    baseRgb: { r: 22, g: 31, b: 23 },
    surface: "#1E2B1F",
    surfaceRgb: { r: 30, g: 43, b: 31 },
    panel: "#293A2B",
    panelRgb: { r: 41, g: 58, b: 43 },
    elevated: "#3A503C",
    elevatedRgb: { r: 58, g: 80, b: 60 },
    primary: "#FFF3D5",
    primaryRgb: { r: 255, g: 243, b: 213 },
    onPrimary: "#1E2B1F",
    inkHi: "#FFF3D5",
    ink: "#F0E4C8",
    inkDim: "#B8CBB7",
    inkFaint: "#8CA18B",
    inkGhost: "#5E745D",
    ambient0: { r: 77, g: 105, b: 78 },
    ambient1: { r: 48, g: 68, b: 50 },
    hairlineColor: "rgba(255, 243, 213, 0.12)",
    hairlineStrongColor: "rgba(255, 243, 213, 0.20)",
    selectedTint: "rgba(255, 243, 213, 0.16)",
    glassBg: "rgba(30, 43, 31, 0.62)",
    glassStrongBg: "rgba(22, 31, 23, 0.98)",
    glassHighlight: "rgba(255, 243, 213, 0.07)",
    glassInset: "rgba(255, 243, 213, 0.28)",
    playerGlassBg: "rgba(22, 31, 23, 0.90)",
    chromeGlassBg: "rgba(22, 31, 23, 0.82)",
    topFadeFrom: "rgba(22, 31, 23, 0.95)",
    topFadeMid: "rgba(22, 31, 23, 0.60)",
    likedRed: "#FF5C77",
    destructiveRed: "#FF6B5B",
    warningAmber: "#FFD166",
    successGreen: "#8FE388",
  },
  pookie: {
    id: "pookie",
    isDark: true,
    accent: "#DA6C81",
    accentRgb: { r: 218, g: 108, b: 129 },
    base: "#210A11",
    baseRgb: { r: 33, g: 10, b: 17 },
    surface: "#2F0F19",
    surfaceRgb: { r: 47, g: 15, b: 25 },
    panel: "#421525",
    panelRgb: { r: 66, g: 21, b: 37 },
    elevated: "#601D34",
    elevatedRgb: { r: 96, g: 29, b: 52 },
    primary: "#DA6C81",
    primaryRgb: { r: 218, g: 108, b: 129 },
    onPrimary: "#210A11",
    inkHi: "#F5E9D0",
    ink: "#EEDEC8",
    inkDim: "#E490A1",
    inkFaint: "#C47888",
    inkGhost: "#803A4C",
    ambient0: { r: 191, g: 43, b: 84 },
    ambient1: { r: 218, g: 108, b: 129 },
    hairlineColor: "rgba(245, 233, 208, 0.12)",
    hairlineStrongColor: "rgba(245, 233, 208, 0.20)",
    selectedTint: "rgba(245, 233, 208, 0.18)",
    glassBg: "rgba(47, 15, 25, 0.60)",
    glassStrongBg: "rgba(33, 10, 17, 0.98)",
    glassHighlight: "rgba(245, 233, 208, 0.07)",
    glassInset: "rgba(245, 233, 208, 0.28)",
    playerGlassBg: "rgba(33, 10, 17, 0.90)",
    chromeGlassBg: "rgba(33, 10, 17, 0.82)",
    topFadeFrom: "rgba(33, 10, 17, 0.95)",
    topFadeMid: "rgba(33, 10, 17, 0.60)",
    likedRed: "#FF5C8A",
    destructiveRed: "#FF6B78",
    warningAmber: "#F8B86B",
    successGreen: "#7ED6A4",
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

export const TOUCH_TARGET_MIN = 44;

export const SHADOWS = {
  none: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
    elevation: 3,
  },
  md: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    elevation: 6,
  },
  lg: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.34,
    shadowRadius: 20,
    elevation: 12,
  },
} as const;

export const TYPOGRAPHY = {
  display: { fontSize: 30, fontWeight: "900" as const, letterSpacing: -0.9, lineHeight: 36 },
  h1: { fontSize: 24, fontWeight: "800" as const, letterSpacing: -0.6, lineHeight: 30 },
  h2: { fontSize: 20, fontWeight: "800" as const, letterSpacing: -0.4, lineHeight: 26 },
  h3: { fontSize: 16.5, fontWeight: "700" as const, letterSpacing: -0.25, lineHeight: 22 },
  body: { fontSize: 14.5, fontWeight: "600" as const, letterSpacing: -0.1, lineHeight: 20 },
  sub: { fontSize: 13, fontWeight: "500" as const, letterSpacing: 0, lineHeight: 18 },
  caption: { fontSize: 11.5, fontWeight: "500" as const, letterSpacing: 0.1, lineHeight: 16 },
  eyebrow: { fontSize: 11, fontWeight: "800" as const, letterSpacing: 1.0, lineHeight: 14, textTransform: "uppercase" as const },
} as const;

export const MOTION = {
  fast: 150,
  normal: 260,
  slow: 480,
  themeTransition: 480,
  spring: {
    damping: 20,
    stiffness: 220,
    mass: 0.85,
  },
  springSnappy: {
    damping: 22,
    stiffness: 320,
    mass: 0.75,
  },
} as const;

export const CARD_PASTELS = [
  "#F4D9C6",
  "#D9E6D8",
  "#DCE3F5",
  "#F2DAE4",
  "#EAE1C8",
  "#D7E9ED",
] as const;
