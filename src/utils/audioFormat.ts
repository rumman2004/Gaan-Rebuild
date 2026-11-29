/** Audio rendition ranking & LUFS — ported verbatim from SOURCE electron/audio-format.ts. */

export async function formatUrl(format: any, yt: any): Promise<string | null> {
  if (typeof format?.url === "string" && format.url) return format.url;
  try {
    if (typeof format?.decipher === "function" && yt?.session?.player) {
      const out = await format.decipher(yt.session.player);
      if (typeof out === "string" && out) return out;
      if (typeof format?.url === "string" && format.url) return format.url;
    }
  } catch {
    /* fall through */
  }
  return null;
}

const AUDIO_ITAG_RANK: Record<number, number> = {
  141: 6,
  251: 5,
  140: 4,
  250: 3,
  249: 2,
  139: 1,
};

export function audioScore(f: any): number {
  const rank = AUDIO_ITAG_RANK[f?.itag] ?? 0;
  return rank * 1e9 + (f?.bitrate ?? 0);
}

export function formatLufs(f: any): number | null {
  const abs = f?.track_absolute_loudness_lkfs;
  if (typeof abs === "number" && Number.isFinite(abs)) return abs;
  const db = f?.loudness_db;
  if (typeof db === "number" && Number.isFinite(db)) return db - 14;
  return null;
}

export interface PickedAudio {
  url: string;
  mime: string;
  lufs: number | null;
  itag?: number;
  clen?: number;
}

export async function pickAudio(
  info: any,
  yt: any,
  maxKbps?: number,
  mp4Only = false,
  pin?: { itag?: number; clen?: number }
): Promise<PickedAudio | null> {
  const sd = info?.streaming_data;
  if (!sd) return null;
  const audioOnly: any[] = (sd.adaptive_formats ?? []).filter((f: any) => f?.has_audio && !f?.has_video);
  let candidates = audioOnly;
  if (!candidates.length) {
    const progressive: any[] = (sd.formats ?? []).filter((f: any) => f?.has_audio && !f?.has_video);
    candidates = progressive;
  }
  if (!candidates.length && typeof sd.url === "string") {
    return { url: sd.url, mime: String(sd.mime_type ?? "audio/mp4"), lufs: null };
  }
  if (!candidates.length) return null;

  const plain = candidates.filter((f) => !f.is_drc && f.is_original !== false);
  if (plain.length) candidates = plain;
  candidates.sort((a, b) => audioScore(b) - audioScore(a));

  const pinned = pin?.itag
    ? candidates.find(
        (f) => f.itag === pin.itag && (pin.clen == null || f.content_length == null || Number(f.content_length) === pin.clen)
      )
    : undefined;
  if (pinned) candidates = [pinned];

  if (!pinned && maxKbps && maxKbps > 0) {
    const kbps = (f: any): number => (f.average_bitrate ?? f.bitrate ?? 0) / 1000;
    const capped = candidates.filter((f) => kbps(f) <= maxKbps * 1.1);
    if (capped.length) candidates = capped;
  }
  if (!pinned && mp4Only) {
    const mp4s = candidates.filter((f) => String(f.mime_type ?? "").includes("mp4"));
    if (mp4s.length) candidates = mp4s;
  }
  const preferred = candidates[0];
  const url = await formatUrl(preferred, yt);
  if (!url) return null;
  const num = (v: unknown): number | undefined => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined);
  return {
    url,
    mime: String(preferred.mime_type ?? "audio/mp4"),
    lufs: formatLufs(preferred),
    itag: num(preferred.itag),
    clen: num(preferred.content_length),
  };
}

export function streamTtlMs(url: string, now: number): number {
  const expire = Number(/[?&/]expire[=/](\d{9,11})/.exec(url)?.[1]);
  if (!expire) return 10 * 60_000;
  return Math.min(6 * 3_600_000, Math.max(0, expire * 1000 - now - 5 * 60_000));
}
