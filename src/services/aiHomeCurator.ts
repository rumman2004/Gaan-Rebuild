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

function buildCuratorPrompt(profile: TasteProfile | null): { prompt: string; bucketKey: string; excludeIds: Set<string> } {
  const lib = useLibrary.getState();
  const settings = useSettings.getState();
  const period = dayPeriodLabel();
  const hidden = hiddenNow(useHomeEngagement.getState().hiddenTracks, Date.now());

  const topArtists = (profile?.artists ?? [])
    .slice(0, 8)
    .map((a) => a.name)
    .filter(Boolean);

  const recentTracks = (profile?.recentlyPlayed?.length ? profile.recentlyPlayed : lib.history)
    .slice(0, 8)
    .map((t) => `"${t.title}" by ${t.artist}`);

  const likedTracks = lib.liked
    .slice(0, 8)
    .map((t) => `"${t.title}" by ${t.artist}`);

  const excludeIds = new Set<string>([
    ...hidden,
    ...(settings.dontRepeatSuggestions ? lib.history.slice(0, 20).map((t) => t.id) : []),
    ...(profile?.recentlyPlayed ?? []).slice(0, 8).map((t) => t.id),
  ]);

  const langHint = settings.matchLanguage
    ? `Preferred language/region focus: ${settings.matchLanguage}.`
    : "Match the listener's natural languages & cultural mix shown in their history.";

  const hasSignals = topArtists.length > 0 || recentTracks.length > 0 || likedTracks.length > 0;
  const seedSection = hasSignals
    ? [
        topArtists.length ? `Top artists: ${topArtists.join(", ")}` : "",
        recentTracks.length ? `Recently played: ${recentTracks.join(", ")}` : "",
        likedTracks.length ? `Liked favorites: ${likedTracks.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("\n")
    : "No personal play history yet (cold start): curate standout, critically acclaimed tracks across Indie, Pop, R&B, Bollywood Soul, and Acoustic Chill.";

  const prompt = `Time of day: ${period}.
${langHint}
Listener profile:
${seedSection}

Curate 8 fresh music recommendations tailored for this listener's Home screen right now.
Rules:
1. Blend familiar artists/styles they love with adjacent discoveries (never repeat two tracks from the exact same artist back-to-back, and avoid suggesting the exact recently played titles above).
2. Provide a sleek personalized shelf headline (2-4 words, e.g. "Velvet Dusk Rotation", "Bollywood Evening Pulse") and short subtitle (4-8 words).
3. For each song include exact "title", "artist", and a concise 3-5 word "reason" describing why it fits (e.g. "Warm acoustic evening vibe", "Shares dreamy synth texture").
4. Respond strictly with valid JSON matching:
{"headline": "...", "subtitle": "...", "songs": [{"title": "...", "artist": "...", "reason": "...", "mood": "..."}]}`;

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
        'You are a world-class music editorial curator (Spotify/Apple Music standard). Return strictly valid JSON with "headline", "subtitle", and "songs".';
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
