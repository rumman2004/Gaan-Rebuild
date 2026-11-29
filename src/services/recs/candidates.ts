/**
 * Artist Candidate Bundles Cache (12h TTL, persisted up to 24 artists) —
 * ported from SOURCE src/lib/recs/candidates.ts.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { seedArtistAbout } from "../../hooks/useArtistAbout";
import type { Album, Artist, ArtistPageData, HomeItem, Track } from "../../types";
import { getArtistPage } from "../musicService";
import { storage } from "../storage";

export interface ArtistBundle {
  artistId: string;
  name: string;
  thumb: string | null;
  topSongs: Track[];
  albums: Album[];
  related: Artist[];
  fetchedAt: number;
}

const TTL_MS = 12 * 3_600_000;
const MAX_BUNDLES = 24;

interface BundleEntry {
  bundle: ArtistBundle;
  at: number;
}

interface BundleCacheState {
  byId: Record<string, BundleEntry>;
  version: number;
  put(artistId: string, bundle: ArtistBundle): void;
  bump(): void;
}

export const useBundleCache = create<BundleCacheState>()(
  persist(
    (set, get) => ({
      byId: {},
      version: 0,
      put(artistId, bundle) {
        const byId = { ...get().byId, [artistId]: { bundle, at: Date.now() } };
        const keys = Object.keys(byId);
        if (keys.length > MAX_BUNDLES) {
          keys
            .sort((a, b) => byId[a].at - byId[b].at)
            .slice(0, keys.length - MAX_BUNDLES)
            .forEach((k) => delete byId[k]);
        }
        set({ byId, version: get().version + 1 });
      },
      bump() {
        set({ version: get().version + 1 });
      },
    }),
    {
      name: "artist-bundle-cache",
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => (state) => {
        state?.bump();
      },
    }
  )
);

export function useBundleCacheVersion(): number {
  return useBundleCache((s) => s.version);
}

const inflight = new Map<string, Promise<ArtistBundle | null>>();

function harvest(page: ArtistPageData, artistId: string): ArtistBundle {
  const items: HomeItem[] = page.shelves.flatMap((s) => s.items);

  const albums: Album[] = [];
  const seenAlbums = new Set<string>();
  for (const item of items) {
    const album = item.kind === "album" ? item.album : undefined;
    if (!album || seenAlbums.has(album.id)) continue;
    seenAlbums.add(album.id);
    albums.push(album);
  }

  const related: Artist[] = [];
  const seenRelated = new Set<string>([artistId]);
  for (const item of items) {
    const artist = item.kind === "artist" ? item.artist : undefined;
    if (!artist || seenRelated.has(artist.id)) continue;
    seenRelated.add(artist.id);
    related.push(artist);
  }

  return {
    artistId,
    name: page.artist.name,
    thumb: page.artist.thumb ?? null,
    topSongs: (page.songs ?? []).slice(0, 24),
    albums: albums.slice(0, 14),
    related: related.slice(0, 12),
    fetchedAt: Date.now(),
  };
}

export async function getArtistBundle(artistId: string): Promise<ArtistBundle | null> {
  if (!artistId) return null;
  const hit = useBundleCache.getState().byId[artistId];
  if (hit && Date.now() - hit.at < TTL_MS) return hit.bundle;

  const pending = inflight.get(artistId);
  if (pending) return pending;

  const task = (async () => {
    try {
      const page = await getArtistPage(artistId);
      if (!page?.artist) return null;
      const bundle = harvest(page, artistId);
      useBundleCache.getState().put(artistId, bundle);
      seedArtistAbout(page, artistId);
      return bundle;
    } catch {
      return null;
    } finally {
      inflight.delete(artistId);
    }
  })();
  inflight.set(artistId, task);
  return task;
}

export function peekBundle(artistId: string | null | undefined): ArtistBundle | null {
  if (!artistId) return null;
  return useBundleCache.getState().byId[artistId]?.bundle ?? null;
}

export function pruneBundles(): void {
  const { byId } = useBundleCache.getState();
  const keys = Object.keys(byId);
  if (keys.length <= MAX_BUNDLES) return;
  const next = { ...byId };
  keys
    .sort((a, b) => byId[a].at - byId[b].at)
    .slice(0, keys.length - MAX_BUNDLES)
    .forEach((k) => delete next[k]);
  useBundleCache.setState({ byId: next });
}
