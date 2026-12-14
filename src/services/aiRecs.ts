/**
 * AI recommendation entry points and local non-AI fallbacks.
 * Provider requests use the authenticated shared AI Edge Function. Provider
 * credentials never enter the mobile client.
 */
import { useSettings } from "../store/settings";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import * as musicService from "./musicService";
import { authenticatedUserId, getSupabaseClient } from "./auth";
import type { Track } from "../types";

export interface AISongSuggestion {
  title: string;
  artist: string;
  reason?: string;
  mood?: string;
}

export type SupportedAiProvider = "gemini" | "groq" | "nvidia" | "openrouter" | "cohere" | "openai";

export const PROVIDER_DISPLAY_LABEL: Record<SupportedAiProvider, string> = {
  gemini: "Gemini",
  groq: "Groq",
  nvidia: "NVIDIA",
  openrouter: "OpenRouter",
  cohere: "Cohere",
  openai: "OpenAI",
};

function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

export function extractJsonPayload<T = unknown>(raw: string): T {
  const cleaned = raw
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?\s*([\s\S]*?)```/gi, "$1")
    .trim();

  const candidates = [cleaned];
  for (let start = 0; start < cleaned.length; start++) {
    if (cleaned[start] !== "{" && cleaned[start] !== "[") continue;
    const stack: string[] = [];
    let quoted = false;
    let escaped = false;
    for (let i = start; i < cleaned.length; i++) {
      const char = cleaned[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{" || char === "[") stack.push(char);
      else if (char === "}" || char === "]") {
        const opening = stack.pop();
        if ((char === "}" && opening !== "{") || (char === "]" && opening !== "[")) break;
        if (!stack.length) {
          candidates.push(cleaned.slice(start, i + 1));
          break;
        }
      }
    }
  }
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // Try the next JSON-shaped region.
    }
  }
  throw new Error("No valid JSON payload found in response");
}

function normalizeSuggestions(parsed: unknown): AISongSuggestion[] {
  const record = parsed as Record<string, unknown> | null;
  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(record?.songs)
      ? record.songs
      : Array.isArray(record?.recommendations)
        ? record.recommendations
        : [];
  return arr.flatMap((item): AISongSuggestion[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? row.song ?? "").trim();
    const artist = String(row.artist ?? "").trim();
    return title && artist
      ? [{ title, artist, reason: String(row.reason ?? "").trim(), mood: String(row.mood ?? "").trim() }]
      : [];
  });
}

export function hasConfiguredAiProvider(): boolean {
  return Boolean(authenticatedUserId() && getSupabaseClient());
}

export async function queryAiJson<T>(
  systemPrompt: string,
  userPrompt: string,
  opts?: { requireSmartShuffleEnabled?: boolean }
): Promise<{ data: T; provider: SupportedAiProvider; model: string } | null> {
  if (opts?.requireSmartShuffleEnabled && !useSettings.getState().aiSmartShuffle) return null;
  const client = getSupabaseClient();
  if (!client || !authenticatedUserId()) return null;
  try {
    const { data, error } = await client.functions.invoke("ai-home-recs", {
      body: { systemPrompt, userPrompt },
    });
    if (error || !data || typeof data !== "object" || !("data" in data)) return null;
    const result = data as { data: T; provider?: unknown; model?: unknown };
    if (result.data == null) return null;
    const provider = typeof result.provider === "string" && result.provider in PROVIDER_DISPLAY_LABEL
      ? result.provider as SupportedAiProvider
      : "openai";
    return { data: result.data, provider, model: typeof result.model === "string" ? result.model : "" };
  } catch {
    return null;
  }
}

async function queryAiCascade(prompt: string): Promise<AISongSuggestion[]> {
  if (!useSettings.getState().aiSmartShuffle) return [];
  const result = await queryAiJson<unknown>("Return valid JSON with a songs array.", prompt, {
    requireSmartShuffleEnabled: true,
  });
  return result ? normalizeSuggestions(result.data) : [];
}

/** Free fallback: iTunes API for similar tracks by artist/genre. */
async function queryFreeFallback(track: Track, count: number): Promise<AISongSuggestion[]> {
  try {
    const term = encodeURIComponent(track.artist || track.title);
    const res = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${term}&entity=song&limit=${count * 2}`,
      {},
      4000
    );
    if (!res.ok) return [];
    const json = await res.json();
    const suggestions: AISongSuggestion[] = [];
    const seen = new Set<string>();
    for (const item of json.results ?? []) {
      const title = item.trackName?.trim();
      const artist = item.artistName?.trim();
      if (!title || !artist || title.toLowerCase() === track.title.toLowerCase()) continue;
      const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({ title, artist });
      if (suggestions.length >= count) break;
    }
    return suggestions;
  } catch {
    return [];
  }
}

export async function resolveSuggestionsToTracks(
  suggestions: AISongSuggestion[],
  excludeIds: Set<string>
): Promise<Track[]> {
  const results = await Promise.all(suggestions.map(async (suggestion) => {
    try {
      const searchRes = await musicService.searchAll(`${suggestion.title} ${suggestion.artist}`, true);
      const song = searchRes?.songs?.[0];
      return song && !excludeIds.has(song.id) ? song : null;
    } catch {
      return null;
    }
  }));
  const resolved: Track[] = [];
  for (const song of results) {
    if (song && !resolved.some((track) => track.id === song.id)) resolved.push(song);
  }
  return resolved;
}

export async function getSmartRecommendations(track: Track, count = 5): Promise<Track[]> {
  const prompt = `Recommend ${count + 2} songs matching the style and mood of "${track.title}" by "${track.artist}". Return JSON with a songs array.`;
  const excludeIds = new Set([track.id]);
  let suggestions = await queryAiCascade(prompt);
  if (!suggestions.length) suggestions = await queryFreeFallback(track, count);
  if (suggestions.length) {
    const tracks = await resolveSuggestionsToTracks(suggestions, excludeIds);
    if (tracks.length >= 2) return tracks.slice(0, count);
  }
  try {
    const radio = await musicService.getRadio(track.id);
    if (radio?.tracks?.length) return radio.tracks.filter((item) => item.id !== track.id).slice(0, count);
  } catch (error) {
    console.warn("[GAAN][AI] Radio fallback failed:", error);
  }
  return [];
}

export async function getPlaylistRecommendations(
  playlist: { id: string; name: string; tracks: Track[] },
  count = 5,
  excludeIds?: Set<string>
): Promise<Track[]> {
  const excluded = new Set([...playlist.tracks.map((track) => track.id), ...(excludeIds ?? [])]);
  const sample = playlist.tracks.slice(0, 5);
  const samplePrompt = sample.map((track) => `"${track.title}" by ${track.artist}`).join(", ");
  const prompt = sample.length
    ? `Suggest ${count + 3} fresh songs complementary to these selected tracks: ${samplePrompt}. Return JSON with a songs array.`
    : `Suggest ${count + 3} popular songs. Return JSON with a songs array.`;

  let suggestions = await queryAiCascade(prompt);
  if (!suggestions.length && sample.length) {
    suggestions = await queryFreeFallback(sample[Math.floor(Math.random() * sample.length)], count + 2);
  }
  if (suggestions.length) {
    const tracks = await resolveSuggestionsToTracks(suggestions, excluded);
    if (tracks.length >= count) return tracks.slice(0, count);
    if (tracks.length) return tracks;
  }
  try {
    if (sample.length) {
      const radio = await musicService.getRadio(sample[0].id);
      if (radio?.tracks?.length) return radio.tracks.filter((track) => !excluded.has(track.id)).slice(0, count);
    } else {
      const searchRes = await musicService.searchAll(playlist.name, true);
      if (searchRes?.songs?.length) return searchRes.songs.filter((track) => !excluded.has(track.id)).slice(0, count);
    }
  } catch (error) {
    console.warn("[GAAN][AI] Playlist fallback failed:", error);
  }
  return [];
}

function artistVarietyShuffle(tracks: Track[]): Track[] {
  if (tracks.length <= 2) return [...tracks].reverse();
  const groups: Record<string, Track[]> = {};
  for (const track of tracks) {
    const artist = (track.artist || "unknown").toLowerCase();
    (groups[artist] ??= []).push(track);
  }
  for (const group of Object.values(groups)) group.sort(() => Math.random() - 0.5);
  const keys = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const result: Track[] = [];
  while (keys.some((key) => groups[key].length > 0)) {
    for (const key of keys) {
      const track = groups[key].shift();
      if (track) result.push(track);
    }
  }
  return result;
}

export async function applySmartShuffle(): Promise<{ success: boolean; count: number; mode: string }> {
  const player = usePlayer.getState();
  const upcoming = player.queue.slice(player.index + 1);
  if (upcoming.length <= 1) {
    useUI.getState().toast("Queue has fewer than 2 upcoming songs to shuffle", "info");
    return { success: false, count: 0, mode: "none" };
  }

  const reordered = artistVarietyShuffle(upcoming);
  usePlayer.setState({ queue: [...player.queue.slice(0, player.index + 1), ...reordered], shuffle: true });
  useUI.getState().toast("Queue shuffled with artist variety", "success");
  return { success: true, count: reordered.length, mode: "variety" };
}

export async function addAISuggestionsToQueue(count = 5): Promise<void> {
  const player = usePlayer.getState();
  const current = player.queue[player.index];
  if (!current) {
    useUI.getState().toast("Play a song first to get recommendations", "info");
    return;
  }
  useUI.getState().toast("Finding similar music…", "info", 2000);
  try {
    const recommendations = await getSmartRecommendations(current, count);
    if (!recommendations.length) {
      useUI.getState().toast("Could not find matching recommendations right now", "warning");
      return;
    }
    usePlayer.getState().addToQueue(recommendations);
    useUI.getState().toast(`Added ${recommendations.length} recommendations to queue`, "success");
  } catch (error) {
    console.error("[GAAN][AI] addAISuggestionsToQueue error:", error);
    useUI.getState().toast("Failed to generate recommendations", "error");
  }
}
