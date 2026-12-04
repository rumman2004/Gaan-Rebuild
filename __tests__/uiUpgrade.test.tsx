import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { HeroSection, type HeroItem } from "../src/components/hero";
import { FloatingMiniPlayer, FloatingTabBar } from "../src/components/layout";
import { TopBar } from "../src/components/TopBar";
import {
  DownloadsSection,
  FavoritesSection,
  GreetingHeaderSection,
  YourPlaylistsSection,
} from "../src/components/sections";
import { BrandWordmark } from "../src/components/BrandMark";
import { THEMES } from "../src/theme";
import { computeDynamicColors, contrastRatio, hexToRgb } from "../src/theme/colorContrast";
import { useUpdates } from "../src/services/updates";
import { useLibrary } from "../src/store/library";
import { usePlayer } from "../src/store/player";
import { useSettings } from "../src/store/settings";
import { useUI } from "../src/store/ui";
import pkg from "../package.json";

const SAMPLE_ITEMS: HeroItem[] = [
  {
    id: "hero-1",
    kind: "track",
    title: "Starlight Echo",
    subtitle: "Glass Wave",
    badge: "For You",
    thumb: "https://example.com/1.jpg",
    track: { id: "t-1", title: "Starlight Echo", artist: "Glass Wave", thumb: "https://example.com/1.jpg", duration: 195 },
  },
  {
    id: "hero-2",
    kind: "track",
    title: "Neon Harbor",
    subtitle: "Night Drive",
    badge: "New",
    thumb: "https://example.com/2.jpg",
    track: { id: "t-2", title: "Neon Harbor", artist: "Night Drive", thumb: "https://example.com/2.jpg", duration: 210 },
  },
  {
    id: "hero-3",
    kind: "track",
    title: "Velvet Orbit",
    subtitle: "Solis",
    thumb: "https://example.com/3.jpg",
    track: { id: "t-3", title: "Velvet Orbit", artist: "Solis", thumb: "https://example.com/3.jpg", duration: 184 },
  },
];

describe("UI Upgrade: Dynamic Theme, Hero Gallery, Sections & Floating Chrome", () => {
  beforeEach(() => {
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      position: 0,
      duration: 200,
    });
    useUI.setState({
      view: { name: "home" },
      settingsOpen: false,
      lyricsOpen: false,
      nowPlayingOpen: false,
    });
    useLibrary.setState({
      liked: [],
      playlists: [],
      downloads: {},
    });
  });

  test("computeDynamicColors maintains WCAG AA contrast on both dark and light themes", () => {
    const darkAdjusted = computeDynamicColors({ r: 14, g: 12, b: 18 }, { r: 22, g: 18, b: 28 }, THEMES.dark, "medium");
    const darkRgb = hexToRgb(darkAdjusted.accent)!;
    expect(contrastRatio(darkRgb, THEMES.dark.surfaceRgb)).toBeGreaterThanOrEqual(4.49);

    const lightAdjusted = computeDynamicColors({ r: 245, g: 242, b: 235 }, { r: 230, g: 230, b: 240 }, THEMES.light, "medium");
    const lightRgb = hexToRgb(lightAdjusted.accent)!;
    expect(contrastRatio(lightRgb, THEMES.light.surfaceRgb)).toBeGreaterThanOrEqual(4.49);

    // Light theme stays bright white/near-white and avoids gray wash cast when no cover wash is active
    expect(THEMES.light.baseRgb.r).toBeGreaterThanOrEqual(248);
    expect(THEMES.light.panelRgb.r).toBeGreaterThanOrEqual(242);
    const neutralLight = computeDynamicColors(null, null, THEMES.light, "medium");
    expect(neutralLight.washTop).toContain(", 0)");
  });

  test("HeroSection supports accordion and carousel variants, empty/error states, and playing items", async () => {
    const onRetry = jest.fn();
    const errView = await render(<HeroSection items={[]} error="Network offline" onRetry={onRetry} />);
    expect(screen.getByText("Could not load highlights")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await errView.unmount();

    const emptyView = await render(<HeroSection items={[]} />);
    expect(screen.getByText("Fresh picks appear after a few plays")).toBeTruthy();
    await emptyView.unmount();

    const accView = await render(<HeroSection items={SAMPLE_ITEMS} variant="accordion" autoplayOnSelect />);
    expect(screen.getAllByText("Starlight Echo").length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByLabelText("Neon Harbor by Night Drive, tap to expand"));
    expect(usePlayer.getState().current()?.id).toBe("t-2");
    await accView.unmount();

    const carView = await render(<HeroSection items={SAMPLE_ITEMS} variant="carousel" />);
    await fireEvent.press(screen.getByLabelText("Play Starlight Echo by Glass Wave"));
    expect(usePlayer.getState().current()?.id).toBe("t-1");
    await carView.unmount();
  });

  test("FloatingTabBar navigates between top-level tabs and FloatingMiniPlayer skips tracks", async () => {
    await render(<FloatingTabBar />);
    await fireEvent.press(screen.getByLabelText("Search"));
    expect(useUI.getState().view.name).toBe("search");

    const emptyMini = await render(<FloatingMiniPlayer />);
    expect(emptyMini.toJSON()).toBeNull();
    await emptyMini.unmount();

    await act(async () => {
      usePlayer.setState({
        queue: [
          SAMPLE_ITEMS[0]!.track!,
          SAMPLE_ITEMS[1]!.track!,
        ],
        index: 0,
        playing: true,
      });
    });

    await render(<FloatingMiniPlayer />);
    expect(screen.getAllByText("Starlight Echo").length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByLabelText("Next track"));
    expect(usePlayer.getState().index).toBe(1);
  });

  test("TopBar renders Streak, Account, and Settings actions; Home sections render Greeting, Create playlist, Favorites and Downloads conditionally", async () => {
    const topView = await render(<TopBar />);
    expect(screen.getByLabelText("Sign in or account")).toBeTruthy();
    expect(screen.getByLabelText("Open settings")).toBeTruthy();
    await topView.unmount();

    await render(<GreetingHeaderSection />);
    expect(screen.getByText(/Good (morning|afternoon|evening)/)).toBeTruthy();

    await render(<YourPlaylistsSection />);
    expect(screen.getByLabelText("Create new playlist")).toBeTruthy();

    const favEmpty = await render(<FavoritesSection />);
    expect(favEmpty.toJSON()).toBeNull();
    await favEmpty.unmount();

    const dlEmpty = await render(<DownloadsSection />);
    expect(dlEmpty.toJSON()).toBeNull();
    await dlEmpty.unmount();

    await act(async () => {
      useLibrary.setState({
        liked: [SAMPLE_ITEMS[0]!.track!],
        downloads: {
          "t-2": {
            track: SAMPLE_ITEMS[1]!.track!,
            path: "file:///mock-docs/t-2.m4a",
            status: "done",
            progress: 1,
            downloaded: 1024,
            total: 1024,
          },
        },
      });
    });

    await render(<FavoritesSection />);
    expect(screen.getByText("Favorites")).toBeTruthy();
    await render(<DownloadsSection />);
    expect(screen.getByText("Offline downloads")).toBeTruthy();
  });

  test("BrandWordmark tints to inkHi in light mode and useUpdates reports package.json version", async () => {
    const prevTheme = useSettings.getState().theme;
    try {
      await act(async () => {
        useSettings.setState({ theme: "light" });
      });
      const lightTree = (await render(<BrandWordmark height={22} />)).toJSON() as {
        props?: { style?: { tintColor?: string } };
      };
      expect(lightTree.props?.style?.tintColor).toBe(THEMES.light.inkHi);

      const forcedTree = (await render(<BrandWordmark height={22} color="#FFFFFF" />)).toJSON() as {
        props?: { style?: { tintColor?: string } };
      };
      expect(forcedTree.props?.style?.tintColor).toBe("#FFFFFF");
      expect(useUpdates.getState().state.current).toBe(pkg.version);
    } finally {
      await act(async () => {
        useSettings.setState({ theme: prevTheme });
      });
    }
  });
});
