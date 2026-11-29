import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PlayerBar } from "../src/components/PlayerBar";
import { OnboardingScreen } from "../src/screens/OnboardingScreen";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import { usePlayer } from "../src/store/player";
import { useSession } from "../src/store/session";
import { useUI } from "../src/store/ui";

describe("RNTL Screen & Component Smoke + Interaction Tests", () => {
  beforeEach(() => {
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      position: 10,
      duration: 210,
      shuffle: false,
      repeat: "off",
      autoplayCount: 0,
      blendInto: null,
    });
    useSession.setState({
      mode: null,
      userId: null,
      username: null,
      displayName: null,
      freshInstall: false,
      needsUsername: false,
      loaded: true,
    });
    useUI.setState({
      settingsOpen: true,
      settingsCategory: "account",
    });
  });

  test("PlayerBar stays hidden on phone when nothing is queued and shows track controls when active", async () => {
    const emptyRender = await render(<PlayerBar />);
    expect(emptyRender.toJSON()).toBeNull();
    await emptyRender.unmount();

    await act(async () => {
      usePlayer.setState({
        queue: [{ id: "trk-1", title: "Midnight City", artist: "M83", thumb: "", duration: 243 }],
        index: 0,
        playing: true,
      });
    });

    await render(<PlayerBar />);
    expect(screen.getAllByText("Midnight City").length).toBeGreaterThan(0);
    expect(screen.getAllByText("M83").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Pause")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Pause"));
    expect(usePlayer.getState().playing).toBe(false);
  });

  test("OnboardingScreen displays welcome options and transitions to Create account step", async () => {
    await render(<OnboardingScreen />);
    expect(screen.getByText("Continue with Google")).toBeTruthy();
    expect(screen.getByText("Create an account")).toBeTruthy();
    expect(screen.getByText("Sign in")).toBeTruthy();
    expect(screen.getByText("Continue as guest")).toBeTruthy();

    await fireEvent.press(screen.getByText("Create an account"));
    expect(screen.getByPlaceholderText("Letters, numbers, _ and @")).toBeTruthy();
  });

  test("SettingsScreen renders categories and filters settings live via search input", async () => {
    await render(<SettingsScreen />);
    expect(screen.getByText("Settings")).toBeTruthy();
    expect(screen.getByLabelText("Sound")).toBeTruthy();

    const search = screen.getByPlaceholderText("Search settings");
    await fireEvent.changeText(search, "loudness");
    expect(screen.getAllByText("Sound").length).toBeGreaterThan(0);
    expect(screen.getByText("Quality, loudness, where it plays and how it's shaped")).toBeTruthy();
  });
});
