/**
 * Reactive theme resolver — resolves user preference ("system" | "dark" | "light" | "olive" | "pookie")
 * into exact ThemePalette tokens.
 */
import { useColorScheme } from "react-native";
import { useSettings } from "../store/settings";
import { THEMES, type ResolvedTheme, type ThemeMode, type ThemePalette } from "./tokens";

export function resolveThemeId(mode: ThemeMode, systemScheme: "light" | "dark" | null | undefined): ResolvedTheme {
  if (mode === "system") return systemScheme === "light" ? "light" : "dark";
  return mode in THEMES ? mode : "dark";
}

export function useTheme(): ThemePalette {
  const mode = useSettings((s) => s.theme);
  const sys = useColorScheme();
  return THEMES[resolveThemeId(mode, sys)];
}
