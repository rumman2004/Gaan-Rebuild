/** User settings store — ported verbatim from SOURCE src/stores/settings.ts. */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import {
  DEFAULT_COHERE_KEY,
  DEFAULT_GEMINI_KEY,
  DEFAULT_GROQ_KEY,
  DEFAULT_NVIDIA_KEY,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_KEY,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_OPENROUTER_KEY,
  DEFAULT_OPENROUTER_MODEL,
} from "../utils/config";
import type { MatchLanguage } from "../utils/trackMatch";

export type ThemeMode = "system" | "dark" | "light" | "olive" | "pookie";

export const THEME_LABELS: Record<ThemeMode, string> = {
  system: "System",
  dark: "Dark",
  light: "Light",
  olive: "Olive & Cream",
  pookie: "Rose Velvet",
};

export type StreamQuality = "low" | "medium" | "high" | "lossless";
export type DownloadQuality = "standard" | "high" | "lossless";

export type LoudnessLevel = "off" | "quiet" | "normal" | "loud";
export const LOUDNESS_LABEL: Record<LoudnessLevel, string> = {
  off: "Off",
  quiet: "Quiet",
  normal: "Normal",
  loud: "Loud",
};

export interface EqPreset {
  name: string;
  gains: number[];
}

export const EQ_PRESET_LIMIT = 20;
export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const STREAM_QUALITY_LABEL: Record<StreamQuality, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  lossless: "Lossless",
};

export const DOWNLOAD_QUALITY_LABEL: Record<DownloadQuality, string> = {
  standard: "Standard",
  high: "High",
  lossless: "Lossless",
};

export const ENV_GEMINI_KEY = DEFAULT_GEMINI_KEY.trim();
export const ENV_GROQ_KEY = DEFAULT_GROQ_KEY.trim();
export const ENV_NVIDIA_KEY = DEFAULT_NVIDIA_KEY.trim();
export const ENV_NVIDIA_MODEL = (DEFAULT_NVIDIA_MODEL || "meta/llama-3.3-70b-instruct").trim();
export const ENV_OPENROUTER_KEY = DEFAULT_OPENROUTER_KEY.trim();
export const ENV_OPENROUTER_MODEL = (DEFAULT_OPENROUTER_MODEL || "openrouter/free").trim();
export const ENV_COHERE_KEY = DEFAULT_COHERE_KEY.trim();
export const ENV_OPENAI_KEY = DEFAULT_OPENAI_KEY.trim();
export const ENV_OPENAI_BASE = (DEFAULT_OPENAI_BASE_URL || "https://api.xingchiapi.com/v1").trim();
export const ENV_OPENAI_MODEL = (DEFAULT_OPENAI_MODEL || "gpt-6.1-sol").trim();

export interface SettingsState {
  downloadDir: string | null;
  downloadQuality: DownloadQuality;
  exportDownloads: boolean;

  streamingQuality: StreamQuality;
  crossfadeSeconds: number;
  smartFade: boolean;
  skipSilence: boolean;
  autoplay: boolean;
  playbackSpeed: number;
  audioSinkId: string;
  eqEnabled: boolean;
  eqGains: number[];
  eqPresets: EqPreset[];
  eqAutoHeadroom: boolean;
  loudnessLevel: LoudnessLevel;

  matchLanguage: MatchLanguage | "";

  theme: ThemeMode;
  dynamicTheme: boolean;
  dynamicThemeIntensity: "low" | "medium";
  reduceAnimation: boolean;
  reduceDynamicBlur: boolean;
  liquidGlass: boolean;
  fullBleedArtwork: boolean;
  legacyMeshGradient: boolean;
  animatedCanvas: boolean;
  syncedLyrics: boolean;
  blurUnfocusedLyrics: boolean;
  romanizeLyrics: boolean;
  lyricsOffset: number;

  localMusicFolder: string | null;
  filterNonMusicAudio: boolean;

  aiProvider: "auto" | "gemini" | "groq" | "nvidia" | "openrouter" | "cohere" | "openai";
  geminiApiKey: string;
  groqApiKey: string;
  nvidiaApiKey: string;
  nvidiaModel: string;
  openrouterApiKey: string;
  openrouterModel: string;
  cohereApiKey: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  aiSmartShuffle: boolean;
  aiHomeRecs: boolean;

  dontRepeatSuggestions: boolean;
  hideVolumeBar: boolean;
  closeToTray: boolean;

  setDownloadDir(dir: string | null): void;
  setDownloadQuality(q: DownloadQuality): void;
  setExportDownloads(v: boolean): void;
  setStreamingQuality(q: StreamQuality): void;
  setCrossfadeSeconds(v: number): void;
  setSmartFade(v: boolean): void;
  setSkipSilence(v: boolean): void;
  setAutoplay(v: boolean): void;
  setPlaybackSpeed(v: number): void;
  setAudioSinkId(sinkId: string): void;
  setEqEnabled(v: boolean): void;
  setEqGains(gains: number[]): void;
  saveEqPreset(name: string, gains: number[]): void;
  renameEqPreset(from: string, to: string): void;
  deleteEqPreset(name: string): void;
  setEqAutoHeadroom(v: boolean): void;
  setLoudnessLevel(level: LoudnessLevel): void;
  setMatchLanguage(language: MatchLanguage | ""): void;
  setTheme(theme: ThemeMode): void;
  setDynamicTheme(v: boolean): void;
  setDynamicThemeIntensity(v: "low" | "medium"): void;
  setReduceAnimation(v: boolean): void;
  setReduceDynamicBlur(v: boolean): void;
  setLiquidGlass(v: boolean): void;
  setFullBleedArtwork(v: boolean): void;
  setLegacyMeshGradient(v: boolean): void;
  setAnimatedCanvas(v: boolean): void;
  setSyncedLyrics(v: boolean): void;
  setBlurUnfocusedLyrics(v: boolean): void;
  setRomanizeLyrics(v: boolean): void;
  setLyricsOffset(seconds: number): void;
  setLocalMusicFolder(v: string | null): void;
  setFilterNonMusicAudio(v: boolean): void;
  setAiProvider(provider: "auto" | "gemini" | "groq" | "nvidia" | "openrouter" | "cohere" | "openai"): void;
  setGeminiApiKey(key: string): void;
  setGroqApiKey(key: string): void;
  setNvidiaApiKey(key: string): void;
  setNvidiaModel(model: string): void;
  setOpenrouterApiKey(key: string): void;
  setOpenrouterModel(model: string): void;
  setCohereApiKey(key: string): void;
  setOpenaiApiKey(key: string): void;
  setOpenaiBaseUrl(url: string): void;
  setOpenaiModel(model: string): void;
  setAiSmartShuffle(v: boolean): void;
  setAiHomeRecs(v: boolean): void;
  setDontRepeatSuggestions(v: boolean): void;
  setHideVolumeBar(v: boolean): void;
  setCloseToTray(v: boolean): void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      downloadDir: null,
      downloadQuality: "lossless",
      exportDownloads: false,

      streamingQuality: "high",
      crossfadeSeconds: 0,
      smartFade: false,
      skipSilence: false,
      autoplay: true,
      playbackSpeed: 1,
      audioSinkId: "",
      eqEnabled: false,
      eqGains: Array(10).fill(0),
      eqPresets: [],
      eqAutoHeadroom: true,
      loudnessLevel: "loud",
      matchLanguage: "",

      theme: "dark",
      dynamicTheme: true,
      dynamicThemeIntensity: "low",
      reduceAnimation: false,
      reduceDynamicBlur: false,
      liquidGlass: true,
      fullBleedArtwork: true,
      legacyMeshGradient: false,
      animatedCanvas: false,
      syncedLyrics: true,
      blurUnfocusedLyrics: true,
      romanizeLyrics: false,
      lyricsOffset: 0,

      localMusicFolder: null,
      filterNonMusicAudio: true,

      aiProvider: "auto",
      geminiApiKey: ENV_GEMINI_KEY,
      groqApiKey: ENV_GROQ_KEY,
      nvidiaApiKey: ENV_NVIDIA_KEY,
      nvidiaModel: ENV_NVIDIA_MODEL,
      openrouterApiKey: ENV_OPENROUTER_KEY,
      openrouterModel: ENV_OPENROUTER_MODEL,
      cohereApiKey: ENV_COHERE_KEY,
      openaiApiKey: ENV_OPENAI_KEY,
      openaiBaseUrl: ENV_OPENAI_BASE,
      openaiModel: ENV_OPENAI_MODEL,
      aiSmartShuffle: true,
      aiHomeRecs: true,

      dontRepeatSuggestions: false,
      hideVolumeBar: false,
      closeToTray: true,

      setDownloadDir: (downloadDir) => set({ downloadDir }),
      setDownloadQuality: (downloadQuality) => set({ downloadQuality }),
      setExportDownloads: (exportDownloads) => set({ exportDownloads }),
      setStreamingQuality: (streamingQuality) => set({ streamingQuality }),
      setCrossfadeSeconds: (crossfadeSeconds) => set({ crossfadeSeconds }),
      setSmartFade: (smartFade) => set({ smartFade }),
      setSkipSilence: (skipSilence) => set({ skipSilence }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed: Math.min(2, Math.max(0.5, playbackSpeed)) }),
      setAudioSinkId: (audioSinkId) => set({ audioSinkId }),
      setEqEnabled: (eqEnabled) => set({ eqEnabled }),
      setEqGains: (eqGains) => set({ eqGains: eqGains.map((g) => Math.min(12, Math.max(-12, g))) }),
      saveEqPreset: (name, gains) =>
        set((s) => ({
          eqPresets: [...s.eqPresets.filter((p) => p.name !== name), { name, gains: [...gains] }].slice(-EQ_PRESET_LIMIT),
        })),
      renameEqPreset: (from, to) =>
        set((s) => ({
          eqPresets: s.eqPresets
            .filter((p) => p.name !== to || p.name === from)
            .map((p) => (p.name === from ? { ...p, name: to } : p)),
        })),
      deleteEqPreset: (name) => set((s) => ({ eqPresets: s.eqPresets.filter((p) => p.name !== name) })),
      setEqAutoHeadroom: (eqAutoHeadroom) => set({ eqAutoHeadroom }),
      setLoudnessLevel: (loudnessLevel) => set({ loudnessLevel }),
      setMatchLanguage: (matchLanguage) => set({ matchLanguage }),
      setTheme: (theme) => set({ theme }),
      setDynamicTheme: (dynamicTheme) => set({ dynamicTheme }),
      setDynamicThemeIntensity: (dynamicThemeIntensity) => set({ dynamicThemeIntensity }),
      setReduceAnimation: (reduceAnimation) => set({ reduceAnimation }),
      setReduceDynamicBlur: (reduceDynamicBlur) => set({ reduceDynamicBlur }),
      setLiquidGlass: (liquidGlass) => set({ liquidGlass }),
      setFullBleedArtwork: (fullBleedArtwork) => set({ fullBleedArtwork }),
      setLegacyMeshGradient: (legacyMeshGradient) => set({ legacyMeshGradient }),
      setAnimatedCanvas: (animatedCanvas) => set({ animatedCanvas }),
      setSyncedLyrics: (syncedLyrics) => set({ syncedLyrics }),
      setBlurUnfocusedLyrics: (blurUnfocusedLyrics) => set({ blurUnfocusedLyrics }),
      setRomanizeLyrics: (romanizeLyrics) => set({ romanizeLyrics }),
      setLyricsOffset: (seconds) => set({ lyricsOffset: Math.round(Math.min(3, Math.max(-3, seconds)) * 20) / 20 }),
      setLocalMusicFolder: (localMusicFolder) => set({ localMusicFolder }),
      setFilterNonMusicAudio: (filterNonMusicAudio) => set({ filterNonMusicAudio }),
      setAiProvider: (aiProvider) => set({ aiProvider }),
      setGeminiApiKey: (geminiApiKey) => set({ geminiApiKey: geminiApiKey.trim() }),
      setGroqApiKey: (groqApiKey) => set({ groqApiKey: groqApiKey.trim() }),
      setNvidiaApiKey: (nvidiaApiKey) => set({ nvidiaApiKey: nvidiaApiKey.trim() }),
      setNvidiaModel: (nvidiaModel) => set({ nvidiaModel: nvidiaModel.trim() }),
      setOpenrouterApiKey: (openrouterApiKey) => set({ openrouterApiKey: openrouterApiKey.trim() }),
      setOpenrouterModel: (openrouterModel) => set({ openrouterModel: openrouterModel.trim() }),
      setCohereApiKey: (cohereApiKey) => set({ cohereApiKey: cohereApiKey.trim() }),
      setOpenaiApiKey: (openaiApiKey) => set({ openaiApiKey: openaiApiKey.trim() }),
      setOpenaiBaseUrl: (openaiBaseUrl) => set({ openaiBaseUrl: openaiBaseUrl.trim() }),
      setOpenaiModel: (openaiModel) => set({ openaiModel: openaiModel.trim() }),
      setAiSmartShuffle: (aiSmartShuffle) => set({ aiSmartShuffle }),
      setAiHomeRecs: (aiHomeRecs) => set({ aiHomeRecs }),
      setDontRepeatSuggestions: (dontRepeatSuggestions) => set({ dontRepeatSuggestions }),
      setHideVolumeBar: (hideVolumeBar) => set({ hideVolumeBar }),
      setCloseToTray: (closeToTray) => set({ closeToTray }),
    }),
    {
      name: "settings",
      storage: createJSONStorage(() => storage),
    }
  )
);
