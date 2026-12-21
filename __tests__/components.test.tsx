import React, { createRef, type ComponentRef } from "react";
import { AccessibilityInfo, Platform, View } from "react-native";
import * as glassEffect from "expo-glass-effect";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccountModals } from "../src/components/AccountModals";
import { SPOTIFY_GREEN } from "../src/components/BrandMark";
import { BlurTargetContext } from "../src/components/layout/BlurTargetContext";
import { FloatingMiniPlayer } from "../src/components/layout/FloatingMiniPlayer";
import { FloatingTabBar } from "../src/components/layout/FloatingTabBar";
import { CollectionSleeveArt } from "../src/components/primitives";
import { PlayerBar } from "../src/components/PlayerBar";
import { OnboardingScreen } from "../src/screens/OnboardingScreen";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import { SpotifyScreen } from "../src/screens/SpotifyScreen";
import * as spotifySvc from "../src/services/spotify";
import * as cloudSync from "../src/services/sync";
import { useLibrary } from "../src/store/library";
import { usePlayer } from "../src/store/player";
import { useSession } from "../src/store/session";
import { useSettings } from "../src/store/settings";
import { useSpotify } from "../src/store/spotify";
import { useUI } from "../src/store/ui";
import { SPOTIFY_LIKED_COVER, sleeveKindFromSrc } from "../src/utils/libraryCovers";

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

  test("OnboardingScreen displays welcome options with Google icon and transitions to Create account step", async () => {
    await render(<OnboardingScreen />);
    expect(screen.getByText("Continue with Google")).toBeTruthy();
    expect(screen.getByTestId("google-brand-icon")).toBeTruthy();
    expect(screen.getByText("Create an account")).toBeTruthy();
    expect(screen.getByText("Sign in")).toBeTruthy();
    expect(screen.getByText("Continue as guest")).toBeTruthy();

    await fireEvent.press(screen.getByText("Create an account"));
    expect(screen.getByPlaceholderText("Letters, numbers, _ and @")).toBeTruthy();
    expect(screen.getByText("Continue with Google")).toBeTruthy();
    expect(screen.getByTestId("google-brand-icon")).toBeTruthy();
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

  test("FloatingMiniPlayer uses native GlassView with cover tint when Liquid Glass is available and falls back when disabled", async () => {
    const origOs = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
    const rtSpy = jest.spyOn(AccessibilityInfo, "isReduceTransparencyEnabled").mockResolvedValue(false);
    const rtSubSpy = jest
      .spyOn(AccessibilityInfo, "addEventListener")
      .mockReturnValue({ remove: jest.fn() } as never);
    const lgSpy = jest.spyOn(glassEffect, "isLiquidGlassAvailable").mockReturnValue(true);
    const apiSpy = jest.spyOn(glassEffect, "isGlassEffectAPIAvailable").mockReturnValue(true);
    const prevSettings = {
      liquidGlass: useSettings.getState().liquidGlass,
      reduceDynamicBlur: useSettings.getState().reduceDynamicBlur,
      theme: useSettings.getState().theme,
    };

    let rendered: Awaited<ReturnType<typeof render>> | null = null;
    try {
      await act(async () => {
        useSettings.setState({ liquidGlass: true, reduceDynamicBlur: false, theme: "dark" });
        usePlayer.setState({
          queue: [{ id: "lg-1", title: "Liquid Song", artist: "Artist", thumb: "", duration: 180 }],
          index: 0,
          playing: true,
        });
      });

      rendered = await render(<FloatingMiniPlayer />);
      const glass = screen.getByTestId("glass-surface-native");
      expect(glass.props.glassEffectStyle).toBe("regular");
      expect(glass.props.isInteractive).toBe(true);
      expect(glass.props.colorScheme).toBe("dark");
      expect(glass.props.tintColor).toBe("rgba(255, 255, 255, 0.16)");

      await act(async () => {
        useSettings.setState({ liquidGlass: false });
      });
      expect(screen.queryByTestId("glass-surface-native")).toBeNull();
      expect(screen.getByTestId("glass-surface-flat")).toBeTruthy();

      await act(async () => {
        useSettings.setState({ liquidGlass: true, reduceDynamicBlur: true });
      });
      expect(screen.queryByTestId("glass-surface-native")).toBeNull();
      expect(screen.getByTestId("glass-surface-flat")).toBeTruthy();
    } finally {
      await rendered?.unmount();
      Object.defineProperty(Platform, "OS", { configurable: true, value: origOs });
      useSettings.setState(prevSettings);
      rtSpy.mockRestore();
      rtSubSpy.mockRestore();
      lgSpy.mockRestore();
      apiSpy.mockRestore();
    }
  });

  test("FloatingMiniPlayer uses dimezisBlurView with BlurTarget on Android 12+ and drops to flat on Android < 12 or missing target", async () => {
    const origOs = Platform.OS;
    const origVerDesc = Object.getOwnPropertyDescriptor(Platform, "Version");
    const targetRef = createRef<ComponentRef<typeof View> | null>();
    const prevSettings = {
      liquidGlass: useSettings.getState().liquidGlass,
      reduceDynamicBlur: useSettings.getState().reduceDynamicBlur,
      theme: useSettings.getState().theme,
    };

    let rendered: Awaited<ReturnType<typeof render>> | null = null;
    try {
      Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
      Object.defineProperty(Platform, "Version", { configurable: true, value: 34 });

      await act(async () => {
        useSettings.setState({ liquidGlass: true, reduceDynamicBlur: false, theme: "dark" });
        usePlayer.setState({
          queue: [{ id: "and-1", title: "Android Glass", artist: "Artist", thumb: "", duration: 200 }],
          index: 0,
          playing: true,
        });
      });

      rendered = await render(
        <BlurTargetContext.Provider value={targetRef}>
          <FloatingMiniPlayer />
        </BlurTargetContext.Provider>
      );
      expect(screen.getByTestId("glass-surface-blur")).toBeTruthy();
      const blur = screen.getByTestId("glass-surface-blur-view");
      expect(blur.props.blurMethod).toBe("dimezisBlurView");
      expect(blur.props.blurTarget).toBe(targetRef);
      expect(blur.props.intensity).toBe(72);

      // Without BlurTargetContext on Android, drops to flat tier cleanly
      await rendered.rerender(<FloatingMiniPlayer />);
      expect(screen.queryByTestId("glass-surface-blur")).toBeNull();
      expect(screen.getByTestId("glass-surface-flat")).toBeTruthy();

      // Android 11 (API 30) falls back to flat even with BlurTargetContext
      Object.defineProperty(Platform, "Version", { configurable: true, value: 30 });
      await rendered.rerender(
        <BlurTargetContext.Provider value={targetRef}>
          <FloatingMiniPlayer />
        </BlurTargetContext.Provider>
      );
      expect(screen.queryByTestId("glass-surface-blur")).toBeNull();
      expect(screen.getByTestId("glass-surface-flat")).toBeTruthy();
    } finally {
      await rendered?.unmount();
      Object.defineProperty(Platform, "OS", { configurable: true, value: origOs });
      if (origVerDesc) Object.defineProperty(Platform, "Version", origVerDesc);
      else Reflect.deleteProperty(Platform, "Version");
      useSettings.setState(prevSettings);
    }
  });

  test("SpotifyScreen renders Liked Songs with the green-glow heart sleeve matching desktop", async () => {
    expect(SPOTIFY_LIKED_COVER).toBe("sleeve://spotify-liked");
    expect(sleeveKindFromSrc(SPOTIFY_LIKED_COVER)).toBe("spotify-liked");

    const statusSpy = jest
      .spyOn(spotifySvc, "spotifyStatus")
      .mockResolvedValue({ connected: true, name: "Rumman" });
    const playlistsData = [
      { id: "liked", name: "Liked Songs" },
      { id: "pl-1", name: "Roadtrip", owner: "Alex", thumb: "https://i.scdn.co/image/p1" },
    ];
    const playlistsSpy = jest.spyOn(spotifySvc, "spotifyPlaylists").mockResolvedValue(playlistsData);
    const prevState = useSpotify.getState();

    await act(async () => {
      useSpotify.setState({
        status: { connected: true, name: "Rumman" },
        playlists: playlistsData,
        connecting: false,
      });
    });

    const rendered = await render(<SpotifyScreen />);
    try {
      expect(screen.getAllByText("Liked Songs").length).toBeGreaterThan(0);
      expect(screen.getByText("Liked on Spotify")).toBeTruthy();
      expect(screen.getAllByText("Roadtrip").length).toBeGreaterThan(0);
      expect(screen.getByTestId("spotify-liked-sleeve")).toBeTruthy();
      expect(screen.queryByText("Reconnect Spotify")).toBeNull();

      const direct = await render(<CollectionSleeveArt kind="spotify-liked" size={120} radius={12} />);
      expect(direct.getByTestId("spotify-liked-sleeve")).toBeTruthy();
      await direct.unmount();
    } finally {
      await rendered.unmount();
      statusSpy.mockRestore();
      playlistsSpy.mockRestore();
      useSpotify.setState({
        status: prevState.status,
        playlists: prevState.playlists,
        connecting: prevState.connecting,
      });
    }
  });

  test("SettingsScreen backup actions trigger real restoreNow, backupNow, and syncNow", async () => {
    const syncSpy = jest.spyOn(cloudSync, "syncNow").mockResolvedValue({ pushed: [], pulled: ["library"], merged: [] });
    const backupSpy = jest.spyOn(cloudSync, "backupNow").mockResolvedValue();
    const restoreSpy = jest.spyOn(cloudSync, "restoreNow").mockResolvedValue(["library"]);
    const prevLib = useLibrary.getState();

    await act(async () => {
      useSession.setState({
        mode: "account",
        userId: "11111111-1111-4111-8111-111111111111",
        username: "rumman",
        displayName: "Rumman",
        freshInstall: false,
        needsUsername: false,
        loaded: true,
      });
      useUI.setState({ settingsOpen: true, settingsCategory: "account" });
    });

    const rendered = await render(<SettingsScreen />);
    try {
      await fireEvent.press(screen.getByText("Sync now"));
      expect(syncSpy).toHaveBeenCalledTimes(1);

      await fireEvent.press(screen.getByText("Back up now"));
      expect(backupSpy).toHaveBeenCalledTimes(1);

      await fireEvent.press(screen.getByText("Restore from cloud"));
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    } finally {
      await rendered.unmount();
      syncSpy.mockRestore();
      backupSpy.mockRestore();
      restoreSpy.mockRestore();
      useLibrary.setState({ liked: prevLib.liked, playlists: prevLib.playlists, history: prevLib.history });
    }
  });

  test("FloatingTabBar shows Explore when Spotify is disconnected and replaces it with green Spotify icon in dark & light themes", async () => {
    const prevSpotify = useSpotify.getState();
    const prevView = useUI.getState().view;
    const prevTheme = useSettings.getState().theme;

    await act(async () => {
      useUI.setState({ settingsOpen: false, lyricsOpen: false, view: { name: "home" } });
      useSpotify.setState({ status: { connected: false } });
      useSettings.setState({ theme: "dark" });
    });

    const rendered = await render(<FloatingTabBar />);
    try {
      expect(screen.getByText("Home")).toBeTruthy();
      expect(screen.getByText("Explore")).toBeTruthy();
      expect(screen.getByText("Search")).toBeTruthy();
      expect(screen.getByText("Library")).toBeTruthy();
      expect(screen.queryByText("Spotify")).toBeNull();

      await act(async () => {
        useSpotify.setState({ status: { connected: true, name: "Rumman" } });
      });

      expect(screen.queryByText("Explore")).toBeNull();
      expect(screen.getByText("Spotify")).toBeTruthy();
      expect(screen.getByTestId("spotify-brand-icon").props.fill).toBe(SPOTIFY_GREEN);

      // Spotify icon remains official green in Light theme when unselected and when active.
      await act(async () => {
        useSettings.setState({ theme: "light" });
      });
      expect(screen.getByTestId("spotify-brand-icon").props.fill).toBe(SPOTIFY_GREEN);

      await fireEvent.press(screen.getByLabelText("Spotify"));
      expect(useUI.getState().view).toEqual({ name: "spotify" });
      expect(screen.getByTestId("spotify-brand-icon").props.fill).toBe(SPOTIFY_GREEN);

      // Tapping Spotify while inside a nested Spotify playlist returns to the root Spotify view.
      await act(async () => {
        useUI.getState().navigate({ name: "spotify", param: "pl-123" });
      });
      await fireEvent.press(screen.getByLabelText("Spotify"));
      expect(useUI.getState().view).toEqual({ name: "spotify" });
    } finally {
      await rendered.unmount();
      useSettings.setState({ theme: prevTheme });
      useUI.setState({ view: prevView });
      useSpotify.setState({
        status: prevSpotify.status,
        playlists: prevSpotify.playlists,
        connecting: prevSpotify.connecting,
      });
    }
  });

  test("AccountModals displays Google brand icon on Continue with Google CTA", async () => {
    const prevModal = useUI.getState().accountModal;
    await act(async () => {
      useUI.setState({ accountModal: "signin" });
    });

    const rendered = await render(<AccountModals />);
    try {
      expect(screen.getByText("Continue with Google")).toBeTruthy();
      expect(screen.getByTestId("google-brand-icon")).toBeTruthy();
    } finally {
      await rendered.unmount();
      useUI.setState({ accountModal: prevModal });
    }
  });
});
