/**
 * Convert LocalTrack to Track (stripping device file path) — ported verbatim from SOURCE src/lib/localTrack.ts.
 */
import type { LocalTrack, Track } from "../types";

export function localToTrack(t: LocalTrack): Track & { mtime: number } {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    duration: t.duration,
    thumb: t.art ?? "",
    mtime: t.mtime,
  };
}
