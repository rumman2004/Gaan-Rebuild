/**
 * Artist Metadata Cache Store — ported from SOURCE src/stores/artistMeta.ts.
 * Resolves and caches YTM artist channel id + thumbnail per artist name.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { searchAll } from "../services/musicService";
import { storage } from "../services/storage";

export interface ArtistMeta {
  id: string;
  name: string;
  thumb: string | null;
  at: number;
}

const MAX_CACHE = 400;
const TTL_MS = 14 * 86_400_000;
const JUNK_ARTIST = "unknown artist";

interface ArtistMetaState {
  byKey: Record<string, ArtistMeta | null>;
  put(key: string, meta: ArtistMeta | null): void;
}

export const useArtistMeta = create<ArtistMetaState>()(
  persist(
    (set, get) => ({
      byKey: {},
      put(key, meta) {
        const byKey = { ...get().byKey, [key]: meta };
        const keys = Object.keys(byKey);
        if (keys.length > MAX_CACHE) {
          keys
            .sort((a, b) => (byKey[a]?.at ?? 0) - (byKey[b]?.at ?? 0))
            .slice(0, keys.length - MAX_CACHE)
            .forEach((k) => delete byKey[k]);
        }
        set({ byKey });
      },
    }),
    {
      name: "artist-meta-cache",
      storage: createJSONStorage(() => storage),
    }
  )
);

const norm = (s: string): string => s.trim().toLowerCase();

export function peekArtistMeta(name: string): { id: string; thumb: string | null } | null {
  const key = norm(name);
  if (!key || key === JUNK_ARTIST) return null;
  const hit = useArtistMeta.getState().byKey[key];
  if (!hit) return null;
  if (Date.now() - hit.at > TTL_MS) return null;
  return { id: hit.id, thumb: hit.thumb };
}

const inflight = new Map<string, Promise<{ id: string; thumb: string | null } | null>>();

export async function resolveArtistMeta(name: string): Promise<{ id: string; thumb: string | null } | null> {
  const key = norm(name);
  if (!key || key === JUNK_ARTIST) return null;
  const cached = peekArtistMeta(name);
  if (cached) return cached;
  const existing = inflight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await searchAll(name, true);
      const exact = res.artists.find((a) => norm(a.name) === key) ?? res.artists[0];
      if (!exact?.id) {
        useArtistMeta.getState().put(key, null);
        return null;
      }
      const meta: ArtistMeta = {
        id: exact.id,
        name: exact.name || name,
        thumb: exact.thumb || null,
        at: Date.now(),
      };
      useArtistMeta.getState().put(key, meta);
      return { id: meta.id, thumb: meta.thumb };
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}
