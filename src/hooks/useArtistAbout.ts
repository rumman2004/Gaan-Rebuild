/**
 * About-the-artist data hook & persisted cache — mobile port of SOURCE src/lib/artistAbout.ts.
 */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getArtistPage, searchAll } from "../services/musicService";
import { storage } from "../services/storage";
import type { Track } from "../types";

export interface ArtistAbout {
  artistId: string;
  name: string;
  thumb: string | null;
  description: string | null;
  monthlyListeners: string | null;
  subscriberCount: string | null;
}

const JUNK_ARTIST = "unknown artist";
const MAX_ABOUT = 120;

interface AboutEntry {
  about: ArtistAbout | null;
  at: number;
}

interface AboutCacheState {
  byKey: Record<string, AboutEntry>;
  version: number;
  put(key: string, about: ArtistAbout | null): void;
  bump(): void;
}

export const useAboutCache = create<AboutCacheState>()(
  persist(
    (set, get) => ({
      byKey: {},
      version: 0,
      put(key, about) {
        const byKey = { ...get().byKey, [key]: { about, at: Date.now() } };
        const keys = Object.keys(byKey);
        if (keys.length > MAX_ABOUT) {
          keys
            .sort((a, b) => byKey[a].at - byKey[b].at)
            .slice(0, keys.length - MAX_ABOUT)
            .forEach((k) => delete byKey[k]);
        }
        set({ byKey, version: get().version + 1 });
      },
      bump() {
        set({ version: get().version + 1 });
      },
    }),
    {
      name: "artist-about-cache",
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => (state) => {
        state?.bump();
      },
    }
  )
);

async function resolveAbout(track: Track): Promise<ArtistAbout | null> {
  try {
    let id = track.artistId ?? null;
    let name = track.artist;
    if (!id) {
      if (!track.artist || track.artist.trim().toLowerCase() === JUNK_ARTIST) return null;
      const res = await searchAll(track.artist, true);
      const top = res?.artists?.[0];
      if (!top?.id) return null;
      id = top.id;
      name = top.name || track.artist;
    }
    const page = await getArtistPage(id);
    if (!page?.artist) return null;
    return {
      artistId: id,
      name: page.artist.name || name,
      thumb: page.artist.thumb ?? null,
      description: page.description ?? null,
      monthlyListeners: page.monthlyListeners ?? null,
      subscriberCount: page.subscriberCount ?? null,
    };
  } catch {
    return null;
  }
}

export function seedArtistAbout(
  page: {
    artist?: { name?: string; thumb?: string };
    description?: string | null;
    monthlyListeners?: string | null;
    subscriberCount?: string | null;
  },
  artistId: string,
  fallbackName = ""
): void {
  if (!page?.artist || !artistId) return;
  useAboutCache.getState().put(artistId, {
    artistId,
    name: page.artist.name || fallbackName,
    thumb: page.artist.thumb ?? null,
    description: page.description ?? null,
    monthlyListeners: page.monthlyListeners ?? null,
    subscriberCount: page.subscriberCount ?? null,
  });
}

export function useArtistAbout(track: Track | null): ArtistAbout | null {
  const key = track && !track.episode ? track.artistId ?? `name:${track.artist}` : "";
  const cacheVersion = useAboutCache((s) => s.version);
  const [data, setData] = useState<ArtistAbout | null>(() => {
    if (!key) return null;
    return useAboutCache.getState().byKey[key]?.about ?? null;
  });

  useEffect(() => {
    if (!track || !key) {
      setData(null);
      return;
    }
    const hit = useAboutCache.getState().byKey[key];
    if (hit) {
      setData(hit.about);
      return;
    }
    let cancelled = false;
    setData(null);
    void resolveAbout(track).then((res) => {
      useAboutCache.getState().put(key, res);
      if (!cancelled) setData(res);
    });
    return () => {
      cancelled = true;
    };
  }, [key, cacheVersion]);

  return data;
}

export function monthlyListenersLabel(about: ArtistAbout | null): string | null {
  const count = about?.monthlyListeners?.split(" ")[0];
  return count ? `${count} monthly listeners` : null;
}
