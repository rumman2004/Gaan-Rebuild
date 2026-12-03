/**
 * AI Music Recommendations & Smart Queue Shuffle
 *
 * Multi-tier recommendation architecture:
 *  - Tier 1 (AI Cascade): Groq, Google Gemini, NVIDIA NIM (Free API),
 *    OpenRouter (Free Models Cascade), Cohere, Custom OpenAI gateway
 *  - Tier 2 (Free API Fallback): iTunes free music recommendation endpoints
 *  - Tier 3 (Engine Fallback): Native YouTube Music Radio (getRadio)
 */

import {
  useSettings,
  ENV_GEMINI_KEY,
  ENV_GROQ_KEY,
  ENV_NVIDIA_KEY,
  ENV_NVIDIA_MODEL,
  ENV_OPENROUTER_KEY,
  ENV_OPENROUTER_MODEL,
  ENV_COHERE_KEY,
  ENV_OPENAI_KEY,
  ENV_OPENAI_BASE,
  ENV_OPENAI_MODEL,
} from "../store/settings";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import * as musicService from "./musicService";
import type { Track } from "../types";

export interface AISongSuggestion {
  title: string;
  artist: string;
  reason?: string;
  mood?: string;
}

export type SupportedAiProvider =
  | "gemini"
  | "groq"
  | "nvidia"
  | "openrouter"
  | "cohere"
  | "openai";

export const NVIDIA_FREE_MODELS = [
  "meta/llama-3.3-70b-instruct",
  "qwen/qwen2.5-72b-instruct",
  "nvidia/llama-3.1-nemotron-70b-instruct",
] as const;

export const OPENROUTER_FREE_MODELS = [
  "openrouter/free",
  "google/gemini-2.0-flash-exp:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "deepseek/deepseek-chat-v3-0324:free",
  "qwen/qwen3-32b:free",
  "mistralai/mistral-small-3.1-24b-instruct:free",
] as const;

export const PROVIDER_DISPLAY_LABEL: Record<SupportedAiProvider, string> = {
  gemini: "Gemini 2.5",
  groq: "Groq LPU",
  nvidia: "NVIDIA NIM",
  openrouter: "OpenRouter Free",
  cohere: "Cohere",
  openai: "Custom AI",
};

const OPENROUTER_HEADERS: Record<string, string> = {
  "HTTP-Referer": "https://gaan.app",
  "X-Title": "GAAN Music",
};

function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

/** Strips <think> reasoning traces & markdown fences before extracting valid JSON. */
export function extractJsonPayload<T = unknown>(raw: string): T {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    const arrMatch = cleaned.match(/\[[\s\S]*\]/);
    const slice =
      objMatch && arrMatch
        ? (objMatch.index ?? Infinity) <= (arrMatch.index ?? Infinity)
          ? objMatch[0]
          : arrMatch[0]
        : objMatch?.[0] ?? arrMatch?.[0];
    if (!slice) throw new Error("No JSON payload found in AI response");
    return JSON.parse(slice) as T;
  }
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

  return arr
    .map((item: unknown) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return {
        title: String(row.title ?? row.song ?? "").trim(),
        artist: String(row.artist ?? "").trim(),
        ...(typeof row.reason === "string" && row.reason.trim()
          ? { reason: row.reason.trim() }
          : {}),
        ...(typeof row.mood === "string" && row.mood.trim()
          ? { mood: row.mood.trim() }
          : {}),
      };
    })
    .filter((s) => s.title.length > 0 && s.artist.length > 0);
}

function providerKey(provider: SupportedAiProvider): string {
  const s = useSettings.getState();
  switch (provider) {
    case "gemini":
      return (s.geminiApiKey || ENV_GEMINI_KEY).trim();
    case "groq":
      return (s.groqApiKey || ENV_GROQ_KEY).trim();
    case "nvidia":
      return (s.nvidiaApiKey || ENV_NVIDIA_KEY).trim();
    case "openrouter":
      return (s.openrouterApiKey || ENV_OPENROUTER_KEY).trim();
    case "cohere":
      return (s.cohereApiKey || ENV_COHERE_KEY).trim();
    case "openai":
      return (s.openaiApiKey || ENV_OPENAI_KEY).trim();
  }
}

export function activeAiProviders(): SupportedAiProvider[] {
  const order: SupportedAiProvider[] = [
    "groq",
    "gemini",
    "nvidia",
    "openrouter",
    "cohere",
    "openai",
  ];
  const preferred = useSettings.getState().aiProvider;
  const sorted =
    preferred !== "auto" && order.includes(preferred)
      ? [preferred, ...order.filter((p) => p !== preferred)]
      : order;
  return sorted.filter((p) => providerKey(p).length > 0);
}

export function hasConfiguredAiProvider(): boolean {
  return activeAiProviders().length > 0;
}

/** Shared helper for OpenAI-compatible chat completions (Groq, NVIDIA NIM, OpenRouter, Custom OpenAI). */
async function queryChatCompletions<T>(opts: {
  endpoint: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
  jsonMode?: boolean;
  temperature?: number;
}): Promise<T> {
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: [
      { role: "system", content: opts.systemPrompt },
      { role: "user", content: opts.userPrompt },
    ],
    temperature: opts.temperature ?? 0.7,
  };
  if (opts.jsonMode !== false) {
    body.response_format = { type: "json_object" };
  }

  const res = await fetchWithTimeout(
    opts.endpoint,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey.trim()}`,
        "Content-Type": "application/json",
        ...opts.extraHeaders,
      },
      body: JSON.stringify(body),
    },
    opts.timeoutMs ?? 9000
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const json = await res.json();
  const content = String(json?.choices?.[0]?.message?.content ?? "").trim();
  if (!content) throw new Error("Empty model response");
  return extractJsonPayload<T>(content);
}

/** Test an AI key to give instant feedback in Settings */
export async function testAiKey(
  provider: SupportedAiProvider,
  overrideKey?: string,
  extraOptions?: { baseUrl?: string; model?: string }
): Promise<{ ok: boolean; message: string }> {
  const settings = useSettings.getState();
  const key = (overrideKey !== undefined ? overrideKey : providerKey(provider)).trim();

  if (!key) return { ok: false, message: "Please enter an API key." };

  try {
    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
      const res = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Say 'OK' if you can read this." }] }],
          }),
        },
        8000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const msg = errorData?.error?.message || `HTTP ${res.status}`;
        return { ok: false, message: `Gemini API error: ${msg}` };
      }
      return { ok: true, message: "Google Gemini 2.5 Flash verified successfully." };
    }

    if (provider === "groq") {
      const res = await fetchWithTimeout(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "openai/gpt-oss-120b",
            messages: [{ role: "user", content: "Say OK" }],
            max_tokens: 10,
          }),
        },
        8000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const msg = errorData?.error?.message || `HTTP ${res.status}`;
        return { ok: false, message: `Groq error: ${msg}` };
      }
      return { ok: true, message: "Groq (Ultra-Fast LPU) verified successfully." };
    }

    if (provider === "nvidia") {
      const model = (extraOptions?.model || settings.nvidiaModel || ENV_NVIDIA_MODEL).trim();
      const res = await fetchWithTimeout(
        "https://integrate.api.nvidia.com/v1/chat/completions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: "Say OK" }],
            max_tokens: 10,
          }),
        },
        10000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const msg = errorData?.detail || errorData?.error?.message || `HTTP ${res.status}`;
        return { ok: false, message: `NVIDIA NIM error: ${msg}` };
      }
      return { ok: true, message: `NVIDIA NIM (${model}) verified successfully.` };
    }

    if (provider === "openrouter") {
      const model = (extraOptions?.model || settings.openrouterModel || ENV_OPENROUTER_MODEL).trim();
      const res = await fetchWithTimeout(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
            ...OPENROUTER_HEADERS,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: "user", content: "Say OK" }],
            max_tokens: 10,
          }),
        },
        10000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const msg = errorData?.error?.message || `HTTP ${res.status}`;
        return { ok: false, message: `OpenRouter error: ${msg}` };
      }
      return { ok: true, message: `OpenRouter (${model}) verified successfully.` };
    }

    if (provider === "cohere") {
      const res = await fetchWithTimeout(
        "https://api.cohere.com/v2/chat",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "command-r7b-12-2024",
            messages: [{ role: "user", content: "Say OK" }],
            max_tokens: 10,
          }),
        },
        8000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const msg = errorData?.message || `HTTP ${res.status}`;
        return { ok: false, message: `Cohere error: ${msg}` };
      }
      return { ok: true, message: "Cohere Command-R verified successfully." };
    }

    const baseUrl = (extraOptions?.baseUrl || settings.openaiBaseUrl || ENV_OPENAI_BASE).replace(/\/+$/, "");
    const isXingchi = baseUrl.includes("xingchiapi.com");
    const headers: Record<string, string> = {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    };
    if (isXingchi) {
      headers["x-openai-actor-authorization"] = "local-image-extension";
      headers["User-Agent"] = "Codex CLI";
    }
    const res = await fetchWithTimeout(`${baseUrl}/models`, { headers }, 8000);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || `HTTP ${res.status}`;
      return { ok: false, message: `OpenAI / Custom API error: ${msg}` };
    }
    return { ok: true, message: "OpenAI / Custom provider connected successfully!" };
  } catch (err) {
    return {
      ok: false,
      message: `Connection error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function queryGeminiJson<T>(systemPrompt: string, userPrompt: string, apiKey: string): Promise<{ data: T; model: string }> {
  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  let lastErr: unknown;
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey.trim()}`;
      const res = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.75,
              responseMimeType: "application/json",
            },
          }),
        },
        9000
      );
      if (!res.ok) throw new Error(`Gemini ${model} status ${res.status}`);
      const json = await res.json();
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(`Gemini ${model} empty response`);
      return { data: extractJsonPayload<T>(text), model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error("Gemini failed");
}

async function queryOpenAIJson<T>(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  baseUrl: string,
  model: string
): Promise<{ data: T; model: string }> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const isXingchi = cleanBase.includes("xingchiapi.com");
  if (isXingchi) {
    const resolvedModel = model || "gpt-6.1-sol";
    const res = await fetchWithTimeout(
      `${cleanBase}/responses`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "Content-Type": "application/json",
          "x-openai-actor-authorization": "local-image-extension",
          "User-Agent": "Codex CLI",
        },
        body: JSON.stringify({
          model: resolvedModel,
          input: `${systemPrompt}\n\n${userPrompt}`,
        }),
      },
      14000
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`xingchiapi status ${res.status}: ${errText}`);
    }
    const json = await res.json();
    let content = "";
    if (Array.isArray(json.output)) {
      const msgItem = json.output.find((o: any) => o.type === "message" || o.role === "assistant");
      content = msgItem?.content?.[0]?.text || "";
    } else if (typeof json.output === "string") {
      content = json.output;
    } else if (json.text) {
      content = json.text;
    }
    if (!content) throw new Error("Empty xingchiapi response");
    return { data: extractJsonPayload<T>(content), model: resolvedModel };
  }

  const resolvedModel = model || "gpt-4o-mini";
  const data = await queryChatCompletions<T>({
    endpoint: `${cleanBase}/chat/completions`,
    apiKey,
    model: resolvedModel,
    systemPrompt,
    userPrompt,
    timeoutMs: 9000,
  });
  return { data, model: resolvedModel };
}

/**
 * Executes a structured JSON prompt across the active AI cascade:
 * Preferred provider first -> Groq -> Gemini -> NVIDIA NIM -> OpenRouter free cascade -> Cohere -> OpenAI.
 */
export async function queryAiJson<T>(
  systemPrompt: string,
  userPrompt: string,
  opts?: { requireSmartShuffleEnabled?: boolean }
): Promise<{ data: T; provider: SupportedAiProvider; model: string } | null> {
  const settings = useSettings.getState();
  if (opts?.requireSmartShuffleEnabled && !settings.aiSmartShuffle) return null;

  const providers = activeAiProviders();
  for (const provider of providers) {
    const key = providerKey(provider);
    if (!key) continue;

    try {
      if (provider === "groq") {
        const model = "openai/gpt-oss-120b";
        const data = await queryChatCompletions<T>({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: key,
          model,
          systemPrompt,
          userPrompt,
          timeoutMs: 7000,
        });
        return { data, provider, model };
      }

      if (provider === "gemini") {
        const res = await queryGeminiJson<T>(systemPrompt, userPrompt, key);
        return { ...res, provider };
      }

      if (provider === "nvidia") {
        const preferred = (settings.nvidiaModel || ENV_NVIDIA_MODEL).trim();
        const candidates = [preferred, ...NVIDIA_FREE_MODELS.filter((m) => m !== preferred)].filter(Boolean);
        for (const model of candidates.slice(0, 2)) {
          try {
            const data = await queryChatCompletions<T>({
              endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
              apiKey: key,
              model,
              systemPrompt,
              userPrompt,
              timeoutMs: 10000,
              jsonMode: false,
            });
            return { data, provider, model };
          } catch (err) {
            console.warn(`[GAAN][AI] NVIDIA model ${model} failed:`, err);
          }
        }
        continue;
      }

      if (provider === "openrouter") {
        const preferred = (settings.openrouterModel || ENV_OPENROUTER_MODEL).trim();
        const candidates = [preferred, ...OPENROUTER_FREE_MODELS.filter((m) => m !== preferred)].filter(Boolean);
        for (const model of candidates.slice(0, 3)) {
          try {
            const data = await queryChatCompletions<T>({
              endpoint: "https://openrouter.ai/api/v1/chat/completions",
              apiKey: key,
              model,
              systemPrompt,
              userPrompt,
              extraHeaders: OPENROUTER_HEADERS,
              timeoutMs: 11000,
              jsonMode: false,
            });
            return { data, provider, model };
          } catch (err) {
            console.warn(`[GAAN][AI] OpenRouter model ${model} failed:`, err);
          }
        }
        continue;
      }

      if (provider === "cohere") {
        const model = "command-r7b-12-2024";
        const res = await fetchWithTimeout(
          "https://api.cohere.com/v2/chat",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              response_format: { type: "json_object" },
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
            }),
          },
          8000
        );
        if (!res.ok) throw new Error(`Cohere status ${res.status}`);
        const json = await res.json();
        const text = json.message?.content?.[0]?.text;
        if (!text) throw new Error("Empty Cohere response");
        return { data: extractJsonPayload<T>(text), provider, model };
      }

      if (provider === "openai") {
        const base = (settings.openaiBaseUrl || ENV_OPENAI_BASE).trim();
        const model = (settings.openaiModel || ENV_OPENAI_MODEL).trim();
        const res = await queryOpenAIJson<T>(systemPrompt, userPrompt, key, base, model);
        return { ...res, provider };
      }
    } catch (err) {
      console.warn(`[GAAN][AI] Provider ${provider} failed, cascading:`, err);
    }
  }

  return null;
}

const SONG_SYSTEM_PROMPT =
  'You are an expert music curator. Respond strictly with valid JSON: {"songs": [{"title": "Song Title", "artist": "Artist Name", "reason": "3-5 word vibe reason"}]}';

async function queryAiCascade(prompt: string): Promise<AISongSuggestion[]> {
  const result = await queryAiJson<unknown>(SONG_SYSTEM_PROMPT, prompt, {
    requireSmartShuffleEnabled: true,
  });
  return result ? normalizeSuggestions(result.data) : [];
}

/** Free fallback: iTunes API for similar tracks by artist/genre */
async function queryFreeFallback(track: Track, count: number): Promise<AISongSuggestion[]> {
  try {
    const term = encodeURIComponent(track.artist || track.title);
    const url = `https://itunes.apple.com/search?term=${term}&entity=song&limit=${count * 2}`;
    const res = await fetchWithTimeout(url, {}, 4000);
    if (!res.ok) return [];
    const json = await res.json();
    const results = json.results ?? [];
    const suggestions: AISongSuggestion[] = [];
    const seen = new Set<string>();

    for (const r of results) {
      const title = r.trackName?.trim();
      const artist = r.artistName?.trim();
      if (!title || !artist) continue;
      if (title.toLowerCase() === track.title.toLowerCase()) continue;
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

/** Resolves an array of { title, artist } to playable Track objects via bridge */
export async function resolveSuggestionsToTracks(
  suggestions: AISongSuggestion[],
  excludeIds: Set<string>
): Promise<Track[]> {
  const resolved: Track[] = [];
  const searches = suggestions.map(async (s) => {
    try {
      const query = `${s.title} ${s.artist}`;
      const searchRes = await musicService.searchAll(query, true);
      const song = searchRes?.songs?.[0];
      if (song && !excludeIds.has(song.id)) return song;
    } catch {
      /* ignore individual search failures */
    }
    return null;
  });

  const results = await Promise.all(searches);
  for (const song of results) {
    if (song && !resolved.some((t) => t.id === song.id)) resolved.push(song);
  }
  return resolved;
}

/**
 * Get intelligent recommendations for a single track.
 */
export async function getSmartRecommendations(track: Track, count = 5): Promise<Track[]> {
  const prompt = `Recommend ${count + 2} songs that match the style, genre, vibe, and energy of "${track.title}" by "${track.artist}".
Respond with JSON: {"songs": [{"title": "Song Title", "artist": "Artist Name"}]}`;

  const excludeIds = new Set<string>([track.id]);
  let suggestions = await queryAiCascade(prompt);

  if (!suggestions.length) suggestions = await queryFreeFallback(track, count);

  if (suggestions.length) {
    const tracks = await resolveSuggestionsToTracks(suggestions, excludeIds);
    if (tracks.length >= 2) return tracks.slice(0, count);
  }

  try {
    const radio = await musicService.getRadio(track.id);
    if (radio?.tracks?.length) {
      return radio.tracks.filter((t) => t.id !== track.id).slice(0, count);
    }
  } catch (err) {
    console.warn("[GAAN][AI] Radio fallback failed:", err);
  }
  return [];
}

/**
 * Get intelligent AI recommendations for a playlist.
 */
export async function getPlaylistRecommendations(
  playlist: { id: string; name: string; tracks: Track[] },
  count = 5,
  excludeIds?: Set<string>
): Promise<Track[]> {
  const excluded = new Set<string>([
    ...playlist.tracks.map((t) => t.id),
    ...(excludeIds ? Array.from(excludeIds) : []),
  ]);

  const sample =
    playlist.tracks.length > 0
      ? [...playlist.tracks].sort(() => Math.random() - 0.5).slice(0, 5)
      : [];

  const sampleStr = sample.map((t) => `"${t.title}" by ${t.artist}`).join(", ");
  const prompt =
    sample.length > 0
      ? `The user has a music playlist titled "${playlist.name}" containing tracks like: ${sampleStr}.
Recommend ${count + 3} fresh complementary songs that match this vibe, style, and genre.
Do not recommend any of the sample songs.
Respond strictly with JSON: {"songs": [{"title": "Song Title", "artist": "Artist Name"}]}`
      : `Recommend ${count + 3} popular great songs for a playlist titled "${playlist.name}".
Respond strictly with JSON: {"songs": [{"title": "Song Title", "artist": "Artist Name"}]}`;

  let suggestions = await queryAiCascade(prompt);

  if (!suggestions.length && sample.length > 0) {
    const pick = sample[Math.floor(Math.random() * sample.length)];
    suggestions = await queryFreeFallback(pick, count + 2);
  }

  if (suggestions.length) {
    const tracks = await resolveSuggestionsToTracks(suggestions, excluded);
    if (tracks.length >= count) return tracks.slice(0, count);
    if (tracks.length > 0) return tracks;
  }

  try {
    if (sample.length > 0) {
      const radio = await musicService.getRadio(sample[0].id);
      if (radio?.tracks?.length) {
        return radio.tracks.filter((t) => !excluded.has(t.id)).slice(0, count);
      }
    } else {
      const searchRes = await musicService.searchAll(playlist.name, true);
      if (searchRes?.songs?.length) {
        return (searchRes.songs as Track[]).filter((t: Track) => !excluded.has(t.id)).slice(0, count);
      }
    }
  } catch (err) {
    console.warn("[GAAN][AI] Playlist fallback failed:", err);
  }
  return [];
}

function artistVarietyShuffle(tracks: Track[]): Track[] {
  if (tracks.length <= 2) return [...tracks].reverse();
  const groups: Record<string, Track[]> = {};
  for (const t of tracks) {
    const artist = (t.artist || "unknown").toLowerCase();
    if (!groups[artist]) groups[artist] = [];
    groups[artist].push(t);
  }
  for (const key of Object.keys(groups)) groups[key].sort(() => Math.random() - 0.5);
  const sortedKeys = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const result: Track[] = [];
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const key of sortedKeys) {
      if (groups[key].length > 0) {
        result.push(groups[key].shift()!);
        remaining = true;
      }
    }
  }
  return result;
}

/**
 * Smart Queue Shuffle across full configured AI cascade (Groq, Gemini, NVIDIA, OpenRouter, Cohere, OpenAI).
 */
export async function applySmartShuffle(): Promise<{ success: boolean; count: number; mode: string }> {
  const player = usePlayer.getState();
  const current = player.queue[player.index];
  const upcoming = player.queue.slice(player.index + 1);

  if (upcoming.length <= 1) {
    useUI.getState().toast("Queue has fewer than 2 upcoming songs to shuffle", "info");
    return { success: false, count: 0, mode: "none" };
  }

  const settings = useSettings.getState();
  let reordered: Track[] | null = null;
  let mode = "variety";

  if (settings.aiSmartShuffle && current && upcoming.length <= 25) {
    try {
      const titles = upcoming.map((t, idx) => `${idx + 1}. "${t.title}" by ${t.artist}`).join("\n");
      const prompt = `Current track playing: "${current.title}" by ${current.artist}.
Below are ${upcoming.length} upcoming songs in the queue:
${titles}

Order these songs for a smooth listening flow (tempo, mood, and vibe transitions, with varied artists).
Respond strictly with JSON: {"order": [3, 1, 4, 2]}`;

      const res = await queryAiJson<unknown>(
        'You order songs for listening flow. Respond strictly with JSON: {"order": [1, 2, ...]}',
        prompt,
        { requireSmartShuffleEnabled: true }
      );

      if (res) {
        const parsed = res.data as Record<string, unknown>;
        const indices = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.order)
          ? parsed.order
          : Array.isArray(parsed?.indices)
          ? parsed.indices
          : [];
        if (indices.length === upcoming.length) {
          reordered = indices.map((i: number) => upcoming[i - 1]).filter(Boolean);
          if (reordered.length === upcoming.length) mode = "ai";
        }
      }
    } catch (err) {
      console.warn("[GAAN][AI] AI Smart Shuffle order failed, falling back to Variety Shuffle:", err);
    }
  }

  if (!reordered || reordered.length !== upcoming.length) {
    reordered = artistVarietyShuffle(upcoming);
  }

  const newQueue = [...player.queue.slice(0, player.index + 1), ...reordered];
  usePlayer.setState({ queue: newQueue, shuffle: true });

  const msg = mode === "ai" ? "Queue Smart-Shuffled with AI flow" : "Queue shuffled with artist variety";
  useUI.getState().toast(msg, "success");
  return { success: true, count: reordered.length, mode };
}

/**
 * Add AI Recommendations to upcoming queue
 */
export async function addAISuggestionsToQueue(count = 5): Promise<void> {
  const current = usePlayer.getState().queue[usePlayer.getState().index];
  if (!current) {
    useUI.getState().toast("Play a song first to get AI recommendations", "info");
    return;
  }

  useUI.getState().toast("Generating smart recommendations…", "info", 2000);

  try {
    const recs = await getSmartRecommendations(current, count);
    if (!recs.length) {
      useUI.getState().toast("Could not find matching recommendations right now", "warning");
      return;
    }
    usePlayer.getState().addToQueue(recs);
    useUI.getState().toast(`Added ${recs.length} smart recommendations to queue`, "success");
  } catch (err) {
    console.error("[GAAN][AI] addAISuggestionsToQueue error:", err);
    useUI.getState().toast("Failed to generate recommendations", "error");
  }
}
