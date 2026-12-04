/**
 * WCAG 2.1 Color Contrast & Subtle Tint Math — pure TypeScript, RN-safe.
 * Keeps cover-extracted colors subtle and readable on both dark and light surfaces.
 */
import type { RgbTuple, ThemePalette } from "./tokens";

export function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function rgbToHex({ r, g, b }: RgbTuple): string {
  const hex = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export function hexToRgb(hex: string): RgbTuple | null {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) ? null : { r, g, b };
  }
  return null;
}

export function rgbToRgbaString({ r, g, b }: RgbTuple, alpha = 1): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${Number(a.toFixed(3))})`;
}

export function mixRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const f = Math.max(0, Math.min(1, t));
  return {
    r: clampByte(a.r + (b.r - a.r) * f),
    g: clampByte(a.g + (b.g - a.g) * f),
    b: clampByte(a.b + (b.b - a.b) * f),
  };
}

function linearChannel(c: number): number {
  const s = Math.max(0, Math.min(255, c)) / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: RgbTuple): number {
  return 0.2126 * linearChannel(rgb.r) + 0.7152 * linearChannel(rgb.g) + 0.0722 * linearChannel(rgb.b);
}

export function contrastRatio(a: RgbTuple, b: RgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Adjusts candidate accent luminance toward white (dark theme) or deep neutral (light theme)
 * until WCAG contrast reaches minRatio against surfaceBg.
 */
export function ensureContrastRgb(
  candidate: RgbTuple,
  surfaceBg: RgbTuple,
  isDarkTheme: boolean,
  minRatio = 4.5
): RgbTuple {
  if (contrastRatio(candidate, surfaceBg) >= minRatio) {
    return candidate;
  }
  const target = isDarkTheme ? { r: 255, g: 255, b: 255 } : { r: 16, g: 16, b: 20 };
  let lo = 0;
  let hi = 1;
  let best = target;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const probe = mixRgb(candidate, target, mid);
    if (contrastRatio(probe, surfaceBg) >= minRatio) {
      best = probe;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

export function bestForegroundFor(bg: RgbTuple): "#000000" | "#FFFFFF" {
  const black: RgbTuple = { r: 0, g: 0, b: 0 };
  const white: RgbTuple = { r: 255, g: 255, b: 255 };
  return contrastRatio(black, bg) >= contrastRatio(white, bg) ? "#000000" : "#FFFFFF";
}

export function computeDynamicColors(
  coverAccent: RgbTuple | null,
  coverWash: RgbTuple | null,
  theme: ThemePalette,
  intensity: "low" | "medium"
) {
  const rawAccent = coverAccent ?? theme.accentRgb;
  const rawWash = coverWash ?? theme.ambient0;

  // Keep dynamic accents tastefully balanced so neutral themes never clash.
  const softenedAccent = mixRgb(rawAccent, theme.accentRgb, intensity === "low" ? 0.3 : 0.12);
  const accessibleAccentRgb = ensureContrastRgb(softenedAccent, theme.surfaceRgb, theme.isDark, 4.5);
  const borderAccentRgb = ensureContrastRgb(rawAccent, theme.panelRgb, theme.isDark, 3.0);

  const washAlphaTop = theme.isDark
    ? intensity === "low"
      ? 0.2
      : 0.34
    : !coverWash
    ? 0
    : intensity === "low"
    ? 0.1
    : 0.18;
  const washAlphaMid = washAlphaTop * 0.42;

  const subtleTintRgb = !theme.isDark && !coverWash
    ? theme.surfaceRgb
    : mixRgb(theme.surfaceRgb, rawWash, theme.isDark ? 0.22 : 0.1);

  return {
    accent: rgbToHex(accessibleAccentRgb),
    accentRgb: accessibleAccentRgb,
    onAccent: bestForegroundFor(accessibleAccentRgb),
    washTop: rgbToRgbaString(rawWash, washAlphaTop),
    washMid: rgbToRgbaString(rawWash, washAlphaMid),
    washTopHex: rgbToHex(mixRgb(theme.baseRgb, rawWash, intensity === "low" ? 0.24 : 0.38)),
    subtleTint: rgbToRgbaString(subtleTintRgb, 1),
    glowBorder: rgbToRgbaString(borderAccentRgb, intensity === "low" ? 0.38 : 0.62),
    glowShadow: rgbToHex(borderAccentRgb),
  };
}
