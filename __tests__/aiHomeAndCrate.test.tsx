import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Crate } from "../src/components/Crate";
import { RecommendedForYouSection } from "../src/components/sections/RecommendedForYouSection";
import { extractJsonPayload, queryAiJson } from "../src/services/aiRecs";
import { curateHomePicks, useAIHomePicks } from "../src/services/aiHomeCurator";
import * as musicService from "../src/services/musicService";
import { useLibrary } from "../src/store/library";
import { useSettings } from "../src/store/settings";
import type { PlaylistCard, Track } from "../src/types";

const SAMPLE_PLAYLISTS: PlaylistCard[] = [
  { id: "pl-1", title: "Bollywood Sangeet", subtitle: "Tanishk Bagchi, Badshah, Arijit Singh", thumb: "https://example.com/p1.jpg" },
  { id: "pl-2", title: "Bollywood Fire", subtitle: "Neha Kakkar, Honey Singh", thumb: "https://example.com/p2.jpg" },
  { id: "pl-3", title: "Midnight Lo-Fi Chill", subtitle: "Soft acoustic breeze", thumb: "https://example.com/p3.jpg" },
  { id: "pl-4", title: "Rainy Night Chill", subtitle: "Unplugged calm melodies", thumb: "https://example.com/p4.jpg" },
  { id: "pl-5", title: "90s Bollywood Dance", subtitle: "Kumar Sanu, Udit Narayan", thumb: "https://example.com/p5.jpg" },
];

const RESOLVED_TRACK: Track = {
  id: "trk-ai-1",
  title: "Kesariya",
  artist: "Arijit Singh",
  thumb: "https://example.com/t1.jpg",
  duration: 268,
};

function mockFetch(impl: (...args: any[]) => Promise<unknown>): void {
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: jest.fn(impl),
  });
}

describe("Playlists for you (Crate) & Multi-provider AI Home Recommendations", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    useSettings.setState({
      aiProvider: "auto",
      geminiApiKey: "",
      groqApiKey: "",
      nvidiaApiKey: "",
      nvidiaModel: "meta/llama-3.3-70b-instruct",
      openrouterApiKey: "",
      openrouterModel: "openrouter/free",
      cohereApiKey: "",
      openaiApiKey: "",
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

  afterEach(() => {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: jest.fn(),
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

  test("queryAiJson cascades through NVIDIA NIM and OpenRouter free model fallback on rate limits", async () => {
    useSettings.setState({
      aiProvider: "nvidia",
      nvidiaApiKey: "nvapi-test-123",
      openrouterApiKey: "sk-or-v1-test-456",
      openrouterModel: "openrouter/free",
    });

    const calledUrls: string[] = [];
    const calledModels: string[] = [];
    mockFetch(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      calledUrls.push(target);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calledModels.push(String(body.model ?? ""));

      // NVIDIA rate-limited -> cascades to OpenRouter first free model (also rate-limited) -> second free model succeeds
      if (target.includes("integrate.api.nvidia.com")) {
        return { ok: false, status: 429, text: async () => "rate limited" } as Response;
      }
      if (body.model === "openrouter/free") {
        return { ok: false, status: 429, text: async () => "busy" } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ ok: true, source: body.model }) } }],
        }),
      } as Response;
    });

    const result = await queryAiJson<{ ok: boolean; source: string }>(
      "Return JSON",
      "Recommend something"
    );

    expect(calledUrls.some((u) => u.includes("integrate.api.nvidia.com"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("openrouter.ai/api/v1/chat/completions"))).toBe(true);
    expect(calledModels).toContain("openrouter/free");
    expect(result).toMatchObject({
      provider: "openrouter",
      data: { ok: true },
    });
  });

  test("curateHomePicks resolves Gemini suggestions and displays AI Picks in RecommendedForYouSection", async () => {
    useSettings.setState({
      aiProvider: "gemini",
      geminiApiKey: "AIza-test-gemini",
      aiHomeRecs: true,
    });

    mockFetch(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    headline: "Velvet Evening Flow",
                    subtitle: "Curated around Arijit Singh",
                    songs: [{ title: "Kesariya", artist: "Arijit Singh", reason: "Warm acoustic romance" }],
                  }),
                },
              ],
            },
          },
        ],
      }),
    }));

    jest.spyOn(musicService, "searchAll").mockResolvedValue({
      songs: [RESOLVED_TRACK],
      albums: [],
      artists: [],
      playlists: [],
      videos: [],
    });

    await act(async () => {
      await curateHomePicks(null, { force: true });
    });

    const state = useAIHomePicks.getState();
    expect(state.headline).toBe("Velvet Evening Flow");
    expect(state.provider).toBe("gemini");
    expect(state.picks).toHaveLength(1);
    expect(state.picks[0].reason).toBe("Warm acoustic romance");

    await render(<RecommendedForYouSection />);
    expect(screen.getByText("Velvet Evening Flow")).toBeTruthy();
    expect(screen.getByText("Gemini 2.5")).toBeTruthy();
    expect(screen.getByText("AI Pick")).toBeTruthy();
    expect(screen.getByText("Warm acoustic romance")).toBeTruthy();
  });
});
