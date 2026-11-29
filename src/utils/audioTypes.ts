/** Audio format & extension helpers — ported from SOURCE electron/audio-types.ts without Node path dependency. */

export const PLAYABLE_AUDIO: Readonly<Record<string, string>> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
};

const UNPLAYABLE_BY_EXT: Readonly<Record<string, string>> = {
  ".wma": "WMA",
  ".aiff": "AIFF",
  ".aif": "AIFF",
  ".aifc": "AIFF",
};

export function extnameLower(file: string): string {
  const clean = file.split("?")[0].split("#")[0];
  const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

export function isPlayableAudio(file: string): boolean {
  return Object.hasOwn(PLAYABLE_AUDIO, extnameLower(file));
}

export function isKnownAudio(file: string): boolean {
  const e = extnameLower(file);
  return Object.hasOwn(PLAYABLE_AUDIO, e) || Object.hasOwn(UNPLAYABLE_BY_EXT, e);
}

export function audioMime(file: string): string {
  return PLAYABLE_AUDIO[extnameLower(file)] ?? "application/octet-stream";
}

export function unplayableFormat(file: string, codec?: string): string | null {
  if (codec === "alac") return "ALAC";
  return UNPLAYABLE_BY_EXT[extnameLower(file)] ?? null;
}
