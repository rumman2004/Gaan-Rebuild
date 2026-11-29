/** Backup serialization & schema guards — ported verbatim from SOURCE electron/backup-transfer.ts. */
import { MATCH_LANGUAGES } from "./trackMatch";

export const DEVICE_LOCAL_SETTINGS = new Set([
  "downloadDir",
  "localMusicFolder",
  "audioSinkId",
  "lyricsOffset",
  "closeToTray",
]);

export const SETTINGS_KEYS = new Set([
  "downloadDir",
  "downloadQuality",
  "exportDownloads",
  "streamingQuality",
  "crossfadeSeconds",
  "smartFade",
  "skipSilence",
  "autoplay",
  "playbackSpeed",
  "reduceAnimation",
  "reduceDynamicBlur",
  "liquidGlass",
  "fullBleedArtwork",
  "legacyMeshGradient",
  "animatedCanvas",
  "syncedLyrics",
  "blurUnfocusedLyrics",
  "romanizeLyrics",
  "localMusicFolder",
  "filterNonMusicAudio",
  "dontRepeatSuggestions",
  "hideVolumeBar",
  "closeToTray",
  "eqEnabled",
  "eqGains",
  "eqPresets",
  "eqAutoHeadroom",
  "audioSinkId",
  "lyricsOffset",
  "loudnessLevel",
  "matchLanguage",
]);

export function matchLanguageOk(v: unknown): boolean {
  return v === "" || (MATCH_LANGUAGES as readonly unknown[]).includes(v);
}

export function eqGainsOk(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length === 10 &&
    v.every((g) => typeof g === "number" && Number.isFinite(g) && g >= -12 && g <= 12)
  );
}

export function eqPresetsOk(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.length <= 20 &&
    v.every(
      (p) =>
        !!p &&
        typeof p === "object" &&
        typeof p.name === "string" &&
        p.name.trim().length > 0 &&
        p.name.length <= 40 &&
        eqGainsOk(p.gains)
    )
  );
}

function stateOf(payload: unknown): Record<string, unknown> {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const env = payload as { state?: unknown };
    if (env.state && typeof env.state === "object" && !Array.isArray(env.state)) {
      return env.state as Record<string, unknown>;
    }
    return payload as Record<string, unknown>;
  }
  return {};
}

export function envelope(state: Record<string, unknown>): { state: Record<string, unknown>; version: number } {
  return { state, version: 0 };
}

export function storeEnvelopeFromBackup(raw: unknown, name: string): { state: Record<string, unknown>; version: number } {
  const bad = (): Error => new Error(`That doesn't look like a GAAN backup (malformed ${name} section)`);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad();
  const env = raw as { state?: unknown; version?: unknown };
  if (!env.state || typeof env.state !== "object" || Array.isArray(env.state)) throw bad();
  if (typeof env.version !== "number" || !Number.isFinite(env.version)) throw bad();
  return { state: env.state as Record<string, unknown>, version: env.version };
}

export function settingsToBackup(envelopeOrState: unknown): Record<string, unknown> {
  const state = stateOf(envelopeOrState);
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) {
    if (DEVICE_LOCAL_SETTINGS.has(k)) continue;
    if (k in state) out[k] = state[k];
  }
  return out;
}

export function settingsFromBackup(incoming: unknown, currentEnvelope: unknown): Record<string, unknown> {
  const inc = stateOf(incoming);
  const cur = stateOf(currentEnvelope);
  const next: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) {
    if (DEVICE_LOCAL_SETTINGS.has(k)) {
      if (k in cur) next[k] = cur[k];
      continue;
    }
    if (
      k in inc &&
      (k !== "eqGains" || eqGainsOk(inc[k])) &&
      (k !== "eqPresets" || eqPresetsOk(inc[k])) &&
      (k !== "loudnessLevel" || ["off", "quiet", "normal", "loud"].includes(inc[k] as string)) &&
      (k !== "matchLanguage" || matchLanguageOk(inc[k]))
    ) {
      next[k] = inc[k];
    }
  }
  return next;
}

export function searchesToBackup(envelopeOrState: unknown): string[] {
  const searches = stateOf(envelopeOrState).searches;
  if (!Array.isArray(searches)) return [];
  return searches.filter((q): q is string => typeof q === "string" && q.trim().length > 0).slice(0, 50);
}

export function searchesFromBackup(raw: unknown): string[] {
  const searches = Array.isArray(raw) ? raw : stateOf(raw).searches;
  if (!Array.isArray(searches)) return [];
  return searches.filter((q): q is string => typeof q === "string").slice(0, 50);
}
