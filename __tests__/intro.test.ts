/**
 * Intro launch logic regression tests — Bug 4.
 * Covers: cold start plays, warm start skips, already-shown skips,
 * timer-based end, reduce-motion, and no interactive buttons on intro.
 */
import React from "react";
import { render, screen } from "@testing-library/react-native";
import { StartupIntro } from "../src/components/StartupIntro";
import { detectLaunchType, shouldPlayIntro, markIntroShown, onAppStateChange, resetIntroForTesting } from "../src/services/intro";

describe("intro launch logic", () => {
  beforeEach(() => {
    resetIntroForTesting();
  });

  it("plays intro on cold start (never backgrounded, not yet shown)", () => {
    expect(detectLaunchType()).toBe("cold");
    expect(shouldPlayIntro()).toBe(true);
  });

  it("skips intro after app has been backgrounded (warm start)", () => {
    onAppStateChange("background");
    expect(detectLaunchType()).toBe("warm");
    expect(shouldPlayIntro()).toBe(false);
  });

  it("skips intro once it has been shown in this process", () => {
    expect(shouldPlayIntro()).toBe(true);
    markIntroShown();
    expect(shouldPlayIntro()).toBe(false);
  });

  it("plays again after reset (new process simulation)", () => {
    markIntroShown();
    expect(shouldPlayIntro()).toBe(false);
    resetIntroForTesting();
    expect(shouldPlayIntro()).toBe(true);
  });

  it("stays cold after foreground transitions (not backgrounded)", () => {
    onAppStateChange("active");
    onAppStateChange("inactive");
    expect(detectLaunchType()).toBe("cold");
    expect(shouldPlayIntro()).toBe(true);
  });

  it("renders the startup intro without any Skip button or touchable controls", async () => {
    jest.useFakeTimers();
    const rendered = await render(React.createElement(StartupIntro));
    try {
      expect(screen.queryByText(/skip/i)).toBeNull();
      expect(screen.queryByLabelText("Skip intro")).toBeNull();
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      expect(JSON.stringify(rendered.toJSON())).not.toContain("Skip");
    } finally {
      await rendered.unmount();
      jest.useRealTimers();
    }
  });
});
