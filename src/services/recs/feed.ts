/**
 * Multi-Wave Home Feed Orchestration — ported from SOURCE src/lib/recs/feed.ts.
 */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveArtistMeta } from "../../store/artistMeta";
import { hiddenNow, tapsNow, useHomeEngagement } from "../../store/homeEngagement";
import { useUI } from "../../store/ui";
import type { HomeShelf, PlaylistCard } from "../../types";
import { FALLBACK_MOODS } from "../../utils/moods";
import { coverRead } from "../../utils/palette";
import { getCharts, getHome, getMoods } from "../musicService";
import { curateHomePicks } from "../aiHomeCurator";
import { storage } from "../storage";
import { getArtistBundle, peekBundle, pruneBundles, useBundleCacheVersion, type ArtistBundle } from "./candidates";
import { useTasteProfile, type ArtistSignal, type TasteProfile } from "./profile";
import { buildHomeSections, type HomeSection } from "./sections";

const YT_TTL_MS = 3_600_000;
let ytShelvesCache: { shelves: HomeShelf[]; at: number } | null = null;
let ytShelvesStale = false;
let chartsCache: { shelves: HomeShelf[]; at: number } | null = null;
let chartsStale = false;

const MOODS_TTL_MS = 24 * 3_600_000;
let moodsCache: { titles: string[]; at: number } | null = null;

interface MarketCacheState {
  yt: { shelves: HomeShelf[]; at: number } | null;
  charts: { shelves: HomeShelf[]; at: number } | null;
  moods: { titles: string[]; at: number } | null;
  version: number;
  put(patch: {
    yt?: { shelves: HomeShelf[]; at: number };
    charts?: { shelves: HomeShelf[]; at: number };
    moods?: { titles: string[]; at: number };
  }): void;
  bump(): void;
}

export const useMarketCache = create<MarketCacheState>()(
  persist(
    (set, get) => ({
      yt: null,
      charts: null,
      moods: null,
      version: 0,
      put(patch) {
        set({ ...patch, version: get().version + 1 });
      },
      bump() {
        set({ version: get().version + 1 });
      },
    }),
    {
      name: "home-market-cache",
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        ytShelvesCache = state.yt ? { ...state.yt } : ytShelvesCache;
        chartsCache = state.charts ? { ...state.charts } : chartsCache;
        moodsCache = state.moods ? { ...state.moods } : moodsCache;
        state.bump();
      },
    }
  )
);

export function useMarketCacheVersion(): number {
  return useMarketCache((s) => s.version);
}

function shelvesUsable(cache: { at: number } | null, stale: boolean): boolean {
  return cache != null && (stale || Date.now() - cache.at < YT_TTL_MS);
}

async function loadYtShelves(): Promise<HomeShelf[] | null> {
  if (shelvesUsable(ytShelvesCache, ytShelvesStale)) return ytShelvesCache!.shelves;
  try {
    const shelves = await getHome();
    if (shelves && shelves.length > 0) {
      ytShelvesCache = { shelves, at: Date.now() };
      ytShelvesStale = false;
      useMarketCache.getState().put({ yt: { shelves, at: Date.now() } });
      return shelves;
    }
  } catch {
    /* keep fallback */
  }
  return ytShelvesCache?.shelves ?? null;
}

async function loadCharts(): Promise<HomeShelf[] | null> {
  if (shelvesUsable(chartsCache, chartsStale)) return chartsCache!.shelves;
  try {
    const shelves = await getCharts();
    if (shelves && shelves.length > 0) {
      chartsCache = { shelves, at: Date.now() };
      chartsStale = false;
      useMarketCache.getState().put({ charts: { shelves, at: Date.now() } });
      return shelves;
    }
  } catch {
    /* keep fallback */
  }
  return chartsCache?.shelves ?? null;
}

let marketInflight: Promise<HomeShelf[] | null> | null = null;

async function loadMarketShelves(): Promise<HomeShelf[] | null> {
  marketInflight ??= (async () => {
    try {
      const [charts, home] = await Promise.all([loadCharts(), loadYtShelves()]);
      return !charts && !home ? null : [...(charts ?? []), ...(home ?? [])];
    } finally {
      marketInflight = null;
    }
  })();
  return marketInflight;
}

function cachedMarketShelves(): HomeShelf[] | null {
  const charts = chartsCache?.shelves ?? [];
  const home = ytShelvesCache?.shelves ?? [];
  if (!charts.length && !home.length) return null;
  return [...charts, ...home];
}

async function loadMoodTitles(): Promise<string[] | null> {
  if (moodsCache && Date.now() - moodsCache.at < MOODS_TTL_MS) return moodsCache.titles;
  try {
    const moods = await getMoods();
    const titles = moods.filter((m) => m.browseId.includes("moods_and_genres_category")).map((m) => m.title);
    if (titles.length >= 6) {
      moodsCache = { titles, at: Date.now() };
      useMarketCache.getState().put({ moods: { titles, at: Date.now() } });
      return titles;
    }
  } catch {
    /* keep fallback */
  }
  return moodsCache?.titles ?? null;
}

function focusArtists(profile: TasteProfile): ArtistSignal[] {
  const out: ArtistSignal[] = [];
  for (const a of [...profile.lately.slice(0, 2), ...profile.artists.slice(0, 6)]) {
    if (!out.some((o) => o.key === a.key)) out.push(a);
  }
  return out;
}

function collectBundles(profile: TasteProfile, ids: string[] | null): Map<string, ArtistBundle> {
  const map = new Map<string, ArtistBundle>();
  const seeds = focusArtists(profile).flatMap((a) => (a.artistId ? [a.artistId] : []));
  const scope =
    ids ?? [...seeds, ...seeds.flatMap((id) => peekBundle(id)?.related.slice(0, 2).map((r) => r.id) ?? [])];
  for (const id of scope) {
    const bundle = peekBundle(id);
    if (bundle) map.set(id, bundle);
  }
  return map;
}

async function orchestrate(profile: TasteProfile, apply: (sections: HomeSection[]) => void): Promise<void> {
  pruneBundles();
  const marketLoad = loadMarketShelves();

  const focus = focusArtists(profile);
  await Promise.all(
    focus.map(async (a) => {
      if (a.artistId) return;
      const meta = await resolveArtistMeta(a.name);
      if (meta) {
        a.artistId = meta.id;
        a.thumb = a.thumb ?? meta.thumb;
      }
    })
  );

  const seeds = focus.filter((a) => a.artistId);
  await Promise.all(seeds.map((a) => getArtistBundle(a.artistId as string)));

  const seedIds = seeds.map((a) => a.artistId as string);
  apply(
    buildHomeSections({
      profile,
      bundles: collectBundles(profile, seedIds),
      ytShelves: null,
      market: cachedMarketShelves(),
      ...yourHome(),
    })
  );

  const relatedIds = new Set<string>();
  for (const seedId of seedIds) {
    const bundle = peekBundle(seedId);
    for (const rel of bundle?.related.slice(0, 2) ?? []) relatedIds.add(rel.id);
  }
  await Promise.all([...relatedIds].slice(0, 6).map((id) => getArtistBundle(id)));

  const feedThin = collectBundles(profile, [...seedIds, ...relatedIds]).size < 2;
  const wantYt = feedThin || profile.maturity === "cold" || profile.maturity === "light";
  const market = await marketLoad;
  apply(
    buildHomeSections({
      profile,
      bundles: collectBundles(profile, [...seedIds, ...relatedIds]),
      ytShelves: wantYt ? market : null,
      market,
      ...yourHome(),
    })
  );
  void curateHomePicks(profile);
}

function yourHome(): { taps: Record<string, number>; hidden: Set<string> } {
  const s = useHomeEngagement.getState();
  const now = Date.now();
  return { taps: tapsNow(s.taps, now), hidden: hiddenNow(s.hiddenTracks, now) };
}

export function reloadHomeFeed(): void {
  ytShelvesStale = true;
  chartsStale = true;
  useUI.getState().bumpHomeReload();
}

export const useHomeLead = create<{ playlist: PlaylistCard | null }>(() => ({ playlist: null }));
const LEAD_COLOURED = 0.3;

async function homeLead(sections: HomeSection[]): Promise<PlaylistCard | null> {
  const picks = (sections.find((s) => s.layout === "crate")?.playlists ?? []).filter((p) => !!p.thumb).slice(0, 8);
  for (const p of picks) {
    const read = await coverRead(p.thumb).catch(() => null);
    if (read && read.colored >= LEAD_COLOURED) return p;
  }
  return picks[0] ?? null;
}

export function useHomeFeed(): { sections: HomeSection[]; profile: TasteProfile | null } {
  const profile = useTasteProfile();
  const reloadNonce = useUI((s) => s.homeReloadNonce);
  const bundlesVersion = useBundleCacheVersion();
  const marketVersion = useMarketCacheVersion();
  const hiddenVersion = useHomeEngagement((s) => s.hiddenVersion);
  const [sections, setSections] = useState<HomeSection[]>([]);
  const runSeq = useRef(0);
  const signature = profile?.signature ?? "";

  useEffect(() => {
    if (!profile) {
      setSections([]);
      return;
    }
    const seq = ++runSeq.current;
    const apply = (next: HomeSection[]): void => {
      if (runSeq.current !== seq) return;
      setSections(next);
      void homeLead(next).then((playlist) => {
        if (runSeq.current === seq) useHomeLead.setState({ playlist });
      });
    };

    apply(
      buildHomeSections({
        profile,
        bundles: collectBundles(profile, null),
        ytShelves: profile.maturity === "cold" || profile.maturity === "light" ? cachedMarketShelves() : null,
        moods: moodsCache?.titles ?? undefined,
        market: cachedMarketShelves(),
        ...yourHome(),
      })
    );

    if (profile.artists.length === 0) {
      void Promise.all([loadMarketShelves(), loadMoodTitles()]).then(([shelves, moodTitles]) => {
        apply(
          buildHomeSections({
            profile,
            bundles: collectBundles(profile, null),
            ytShelves: shelves,
            moods: moodTitles ?? FALLBACK_MOODS.map((m) => m.title),
            market: shelves,
            ...yourHome(),
          })
        );
        void curateHomePicks(profile);
      });
      return;
    }

    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void orchestrate(profile, apply);
    });
    return () => {
      cancelled = true;
    };
  }, [signature, reloadNonce, bundlesVersion, marketVersion, hiddenVersion]);

  return { sections, profile };
}
