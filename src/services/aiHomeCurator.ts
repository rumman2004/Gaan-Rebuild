/**
 * AI Home Curator — generates & caches tailored Home screen song recommendations
 * from the listener's real history, liked tracks, taste profile, time of day, and language
 * using the configured multi-provider AI cascade (Gemini, Groq, NVIDIA NIM, OpenRouter free models, Cohere, OpenAI).
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { hiddenNow, useHomeEngagement } from "../store/homeEngagement";
import { useLibrary } from "../store/library";
import { useSettings } from "../store/settings";
import type { Track } from "../types";
import {
  hasConfiguredAiProvider,
  PROVIDER_DISPLAY_LABEL,
  queryAiJson,
  resolveSuggestionsToTracks,
  type SupportedAiProvider,
} from "./aiRecs";
import type { TasteProfile } from "./recs/profile";
import { storage } from "./storage";

const AI_HOME_TTL_MS = 4 * 3_600_000; // 4 hours cache per taste bucket
const MANUAL_COOLDOWN_MS = 45_000; // avoid accidental key spam on rapid pull-to-refresh

export interface AICuratedPick {
  track: Track;
  reason?: string;
  mood?: string;
}

interface AIHomePayload {
  headline?: string;
  subtitle?: string;
  songs?: {
    title?: string;
    artist?: string;
    reason?: string;
    mood?: string;
  }[];
}

export interface AIHomePicksState {
  headline: string | null;
  subtitle: string | null;
  picks: AICuratedPick[];
  provider: SupportedAiProvider | null;
  model: string | null;
  tasteSignature: string;
  curatedAt: number;
  loading: boolean;
  error: string | null;
}

const INITIAL_STATE: AIHomePicksState = {
  headline: null,
  subtitle: null,
  picks: [],
  provider: null,
  model: null,
  tasteSignature: "",
  curatedAt: 0,
  loading: false,
  error: null,
};

export const useAIHomePicks = create<AIHomePicksState>()(
  persist(
    () => INITIAL_STATE,
    {
      name: "ai-home-picks",
      version: 2,
      migrate: () => INITIAL_STATE,
      storage: createJSONStorage(() => storage),
      partialize: (s) => ({
        headline: s.headline,
        subtitle: s.subtitle,
        picks: s.picks,
        provider: s.provider,
        model: s.model,
        tasteSignature: s.tasteSignature,
        curatedAt: s.curatedAt,
      }),
    }
  )
);

function dayPeriodLabel(now = new Date()): "morning" | "afternoon" | "evening" | "late night" {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "late night";
}

export function compactTasteSummary(profile: { artists?: readonly { name: string }[] } | null): {
  genres: string[];
  artists: { name: string; affinity: "strong" | "medium" | "light" }[];
} {
  const artists = (profile?.artists ?? [])
    .slice(0, 12)
    .map((artist) => artist.name.trim())
    .filter(Boolean);
  const tierSize = Math.max(1, Math.ceil(artists.length / 3));
  return {
    genres: [],
    artists: artists.map((name, index) => ({
      name,
      affinity: index < tierSize ? "strong" : index < tierSize * 2 ? "medium" : "light",
    })),
  };
}

function buildCuratorPrompt(profile: TasteProfile | null): { prompt: string; bucketKey: string; excludeIds: Set<string> } {
  const settings = useSettings.getState();
  const period = dayPeriodLabel();
  const hidden = hiddenNow(useHomeEngagement.getState().hiddenTracks, Date.now());

  const lib = useLibrary.getState();

  const excludeIds = new Set<string>([
    ...hidden,
    ...(settings.dontRepeatSuggestions ? lib.history.slice(0, 20).map((t) => t.id) : []),
    ...(profile?.recentlyPlayed ?? []).slice(0, 8).map((t) => t.id),
  ]);

  const prompt = JSON.stringify({
    timeOfDay: period,
    language: settings.matchLanguage || null,
    taste: {
      ...compactTasteSummary(profile),
      likedSongs: (profile?.liked ?? []).slice(0, 6).map(({ title, artist }) => ({ title, artist })),
      searchInterests: (profile?.searches ?? []).slice(0, 5),
    },
    recentlyPlayedToAvoid: (profile?.recentlyPlayed ?? []).slice(0, 10).map(({ title, artist }) => ({ title, artist })),
    count: 8,
  });

  const bucketKey = `${profile?.signature ?? "cold"}::${period}::${settings.matchLanguage || "any"}`;
  return { prompt, bucketKey, excludeIds };
}

let inflight: Promise<void> | null = null;
let lastAttemptAt = 0;

export async function curateHomePicks(
  profile: TasteProfile | null,
  opts?: { force?: boolean }
): Promise<void> {
  const settings = useSettings.getState();
  if (!settings.aiHomeRecs || !hasConfiguredAiProvider()) return;

  const current = useAIHomePicks.getState();
  const { prompt, bucketKey, excludeIds } = buildCuratorPrompt(profile);
  const age = Date.now() - current.curatedAt;
  const fresh = current.picks.length >= 4 && current.tasteSignature === bucketKey && age < AI_HOME_TTL_MS;

  if (!opts?.force && fresh) return;
  if (opts?.force && Date.now() - lastAttemptAt < MANUAL_COOLDOWN_MS && current.picks.length > 0) return;
  if (inflight) return inflight;

  lastAttemptAt = Date.now();
  inflight = (async () => {
    useAIHomePicks.setState({ loading: true, error: null });
    try {
      const systemPrompt =
        'You are GAAN’s personal music curator. Use the listener signals to make specific, varied suggestions; avoid recently played songs. Return strictly valid JSON with "headline", "subtitle", and a "songs" array containing title, artist, reason, and mood.';
      const result = await queryAiJson<AIHomePayload>(systemPrompt, prompt);
      if (!result || !Array.isArray(result.data?.songs) || result.data.songs.length === 0) {
        useAIHomePicks.setState({ loading: false });
        return;
      }

      const rawSuggestions = result.data.songs
        .map((s) => ({
          title: String(s.title ?? "").trim(),
          artist: String(s.artist ?? "").trim(),
          reason: typeof s.reason === "string" ? s.reason.trim() : undefined,
          mood: typeof s.mood === "string" ? s.mood.trim() : undefined,
        }))
        .filter((s) => s.title && s.artist);

      if (rawSuggestions.length === 0) {
        useAIHomePicks.setState({ loading: false });
        return;
      }

      const resolved = await resolveSuggestionsToTracks(rawSuggestions, excludeIds);
      if (resolved.length === 0) {
        useAIHomePicks.setState({ loading: false });
        return;
      }

      const picks: AICuratedPick[] = resolved.slice(0, 10).map((track, idx) => {
        const match =
          rawSuggestions.find(
            (s) =>
              track.title.toLowerCase().includes(s.title.toLowerCase()) ||
              s.title.toLowerCase().includes(track.title.toLowerCase())
          ) ?? rawSuggestions[idx];
        return {
          track,
          reason: match?.reason,
          mood: match?.mood,
        };
      });

      useAIHomePicks.setState({
        headline: result.data.headline?.trim() || "Curated for you",
        subtitle:
          result.data.subtitle?.trim() ||
          `Tailored by ${PROVIDER_DISPLAY_LABEL[result.provider]}`,
        picks,
        provider: result.provider,
        model: result.model,
        tasteSignature: bucketKey,
        curatedAt: Date.now(),
        loading: false,
        error: null,
      });
    } catch (err) {
      useAIHomePicks.setState({
        loading: false,
        error: err instanceof Error ? err.message : "AI curation unavailable",
      });
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

export function aiProviderBadgeLabel(provider: SupportedAiProvider | null): string | null {
  return provider ? PROVIDER_DISPLAY_LABEL[provider] : null;
}
