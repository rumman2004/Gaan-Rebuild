/**
 * Artist imagery & album recovery hook — mobile port of SOURCE src/lib/artistImage.ts.
 */
import { useEffect, useState } from "react";
import { getArtistPage, searchAll } from "../services/musicService";
import type { Track } from "../types";

export interface ArtistPanelData {
  artistImage: string | null;
  albumFill: string | null;
}

const cache = new Map<string, ArtistPanelData>();
const JUNK_ARTIST = "unknown artist";

async function resolveAlbumBySongSearch(track: Track): Promise<string | null> {
  try {
    const junkArtist = track.artist.trim().toLowerCase() === JUNK_ARTIST;
    const q = [track.title.trim(), junkArtist ? "" : track.artist.trim()].filter(Boolean).join(" ");
    const res = await searchAll(q, true);
    const norm = (s: string): string => s.trim().toLowerCase();
    const t = norm(track.title);
    const a = norm(track.artist);
    const match = (res?.songs ?? []).find((s) => {
      const st = norm(s.title ?? "");
      const titleHit = st === t || (Math.min(st.length, t.length) >= 6 && (st.includes(t) || t.includes(st)));
      const artistHit = junkArtist || norm(s.artist ?? "").includes(a) || a.includes(norm(s.artist ?? ""));
      return titleHit && artistHit;
    });
    const album = match?.album?.trim();
    return album && album !== "Unknown album" ? album : null;
  } catch {
    return null;
  }
}

async function resolve(track: Track): Promise<ArtistPanelData> {
  const needsAlbum = !track.album || track.album === "Unknown album";
  const out: ArtistPanelData = { artistImage: null, albumFill: null };
  try {
    if (track.artistId) {
      const page = await getArtistPage(track.artistId);
      out.artistImage = page?.artist?.thumb ?? null;
      const norm = track.title.trim().toLowerCase();
      const match = page?.songs?.find((s) => (s.title ?? "").trim().toLowerCase() === norm);
      out.albumFill = match?.album ?? null;
    } else if (track.artist && track.artist.trim().toLowerCase() !== JUNK_ARTIST) {
      const res = await searchAll(track.artist, true);
      out.artistImage = res?.artists?.[0]?.thumb ?? null;
      const norm = track.title.trim().toLowerCase();
      const match = res?.songs?.find(
        (s) =>
          (s.title ?? "").trim().toLowerCase() === norm &&
          (s.artist ?? "").toLowerCase().includes(track.artist.trim().toLowerCase())
      );
      out.albumFill = match?.album ?? null;
    }
  } catch {
    /* keep fallbacks */
  }
  if (needsAlbum && !out.albumFill) {
    out.albumFill = await resolveAlbumBySongSearch(track);
  }
  return out;
}

export function useArtistImage(track: Track | null): ArtistPanelData {
  const key = track ? `${track.artistId ?? `name:${track.artist}`}|${track.title}` : "";
  const [data, setData] = useState<ArtistPanelData>(() =>
    key && cache.has(key) ? cache.get(key)! : { artistImage: null, albumFill: null }
  );

  useEffect(() => {
    if (!track || track.artistImage || !key) {
      if (!track) setData({ artistImage: null, albumFill: null });
      return;
    }
    const cached = cache.get(key);
    if (cached) {
      setData(cached);
      return;
    }
    let cancelled = false;
    void resolve(track).then((res) => {
      cache.set(key, res);
      if (!cancelled) setData(res);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return data;
}
