import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Crate } from "../src/components/Crate";
import { extractJsonPayload, hasConfiguredAiProvider, queryAiJson } from "../src/services/aiRecs";
import { compactTasteSummary, curateHomePicks, useAIHomePicks } from "../src/services/aiHomeCurator";
import { useLibrary } from "../src/store/library";
import { useSettings } from "../src/store/settings";
import type { PlaylistCard } from "../src/types";

const SAMPLE_PLAYLISTS: PlaylistCard[] = [
  { id: "pl-1", title: "Bollywood Sangeet", subtitle: "Tanishk Bagchi, Badshah, Arijit Singh", thumb: "https://example.com/p1.jpg" },
  { id: "pl-2", title: "Bollywood Fire", subtitle: "Neha Kakkar, Honey Singh", thumb: "https://example.com/p2.jpg" },
  { id: "pl-3", title: "Midnight Lo-Fi Chill", subtitle: "Soft acoustic breeze", thumb: "https://example.com/p3.jpg" },
  { id: "pl-4", title: "Rainy Night Chill", subtitle: "Unplugged calm melodies", thumb: "https://example.com/p4.jpg" },
  { id: "pl-5", title: "90s Bollywood Dance", subtitle: "Kumar Sanu, Udit Narayan", thumb: "https://example.com/p5.jpg" },
];

describe("Playlists for you (Crate) and AI privacy boundary", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    useSettings.setState({
      aiSmartShuffle: true,
      aiHomeRecs: true,
    });
    useAIHomePicks.setState({
      headline: null,
      subtitle: null,
      picks: [],
      provider: null,
      model: null,
      tasteSignature: "",
      curatedAt: 0,
      loading: false,
      error: null,
    });
    useLibrary.setState({
      history: [{ id: "hist-1", title: "Channa Mereya", artist: "Arijit Singh", thumb: "", duration: 280 }],
      liked: [{ id: "like-1", title: "Tum Hi Ho", artist: "Arijit Singh", thumb: "", duration: 262 }],
    });
  });

  test("Crate renders visible playlist cards, dynamic vibe filter chips, and searchable full-grid modal", async () => {
    await render(<Crate title="Playlists for you" playlists={SAMPLE_PLAYLISTS} />);

    expect(screen.getByText("Playlists for you")).toBeTruthy();
    expect(screen.getByText("Bollywood Sangeet")).toBeTruthy();
    expect(screen.getByText("Tanishk Bagchi, Badshah, Arijit Singh")).toBeTruthy();
    expect(screen.getByText("Midnight Lo-Fi Chill")).toBeTruthy();
    expect(screen.getByText("All 5")).toBeTruthy();

    // Vibe chip filters playlists cleanly
    await fireEvent.press(screen.getByText("Chill"));
    expect(screen.getByText("Midnight Lo-Fi Chill")).toBeTruthy();
    expect(screen.queryByText("Bollywood Fire")).toBeNull();

    // Open searchable 2-column browser modal
    await fireEvent.press(screen.getByText("All 5"));
    const search = screen.getByPlaceholderText("Filter playlists by mood, genre, or artist");
    await fireEvent.changeText(search, "Kumar Sanu");
    expect(screen.getAllByText("90s Bollywood Dance").length).toBeGreaterThan(0);
  });

  test("extractJsonPayload strips <think> traces & markdown fences accurately", () => {
    const raw = `<think>Thinking about warm evening tracks...</think>\n\`\`\`json\n{"songs":[{"title":"Ilahi","artist":"Arijit Singh"}]}\n\`\`\``;
    const parsed = extractJsonPayload<{ songs: { title: string; artist: string }[] }>(raw);
    expect(parsed.songs).toEqual([{ title: "Ilahi", artist: "Arijit Singh" }]);
  });

  test("AI provider requests are disabled until the shared service is implemented", async () => {
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const fetchMock = jest.fn();
    Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: fetchMock });
    try {
      const result = await queryAiJson<{ ok: boolean; source: string }>(
        "Return JSON",
        "Recommend something"
      );
      expect(result).toBeNull();
      expect(hasConfiguredAiProvider()).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
    }
  });

  test("compact taste summaries contain at most 12 artists and no history or identifiers", async () => {
    const summary = compactTasteSummary({
      artists: Array.from({ length: 15 }, (_, index) => ({ name: `Artist ${index + 1}` })),
    });
    expect(summary.artists).toHaveLength(12);
    expect(summary.genres).toEqual([]);
    expect(new Set(summary.artists.map((artist) => artist.affinity))).toEqual(new Set(["strong", "medium", "light"]));
    expect(JSON.stringify(summary)).not.toContain("track-id");
    expect(JSON.stringify(summary)).not.toContain("recentlyPlayed");
    expect(JSON.stringify(summary)).not.toContain("Artist 13");
    await act(async () => {
      await curateHomePicks(null, { force: true });
    });
    expect(useAIHomePicks.getState().picks).toEqual([]);
  });
});
