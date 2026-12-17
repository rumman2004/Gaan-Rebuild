/**
 * Theme resolution regression tests.
 * Covers Bug 3: light theme must stay light even when the device is in dark mode.
 */
import { resolveThemeId } from "../src/theme";

describe("resolveThemeId", () => {
  it("returns light when mode is 'light' regardless of system scheme", () => {
    expect(resolveThemeId("light", "dark")).toBe("light");
    expect(resolveThemeId("light", "light")).toBe("light");
    expect(resolveThemeId("light", null)).toBe("light");
    expect(resolveThemeId("light", undefined)).toBe("light");
  });

  it("returns dark when mode is 'dark' regardless of system scheme", () => {
    expect(resolveThemeId("dark", "light")).toBe("dark");
    expect(resolveThemeId("dark", "dark")).toBe("dark");
  });

  it("follows system scheme when mode is 'system'", () => {
    expect(resolveThemeId("system", "light")).toBe("light");
    expect(resolveThemeId("system", "dark")).toBe("dark");
    expect(resolveThemeId("system", null)).toBe("dark");
  });

  it("returns named themes for olive and pookie", () => {
    expect(resolveThemeId("olive", "light")).toBe("olive");
    expect(resolveThemeId("pookie", "dark")).toBe("pookie");
  });

  it("falls back to dark for unknown modes", () => {
    expect(resolveThemeId("unknown" as any, "light")).toBe("dark");
  });
});
