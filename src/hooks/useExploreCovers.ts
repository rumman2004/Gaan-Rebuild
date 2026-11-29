/**
 * Explore Card Art cache & lazy fetcher — mobile port of SOURCE src/lib/exploreCovers.ts.
 * Concurrency-limited (3 in-flight) with 7-day persisted cache.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { storage } from "../services/storage";
import { artworkUrlOk } from "../utils/artwork";

const FRESH_MS = 7 * 24 * 3_600_000;
const KEEP = 200;
const AT_ONCE = 3;

interface CoverEntry {
  covers: string[];
  at: number;
}

interface CoversState {
  byKey: Record<string, CoverEntry>;
  put(key: string, covers: string[]): void;
  drop(key: string): void;
}

export const useExploreCovers = create<CoversState>()(
  persist(
    (set, get) => ({
      byKey: {},
      put(key, covers) {
        const byKey = { ...get().byKey, [key]: { covers, at: Date.now() } };
        const keys = Object.keys(byKey);
        if (keys.length > KEEP) {
          keys
            .sort((a, b) => byKey[a].at - byKey[b].at)
            .slice(0, keys.length - KEEP)
            .forEach((k) => delete byKey[k]);
        }
        set({ byKey });
      },
      drop(key) {
        const byKey = { ...get().byKey };
        delete byKey[key];
        set({ byKey });
      },
    }),
    { name: "explore-covers", storage: createJSONStorage(() => storage) }
  )
);

let running = 0;
const waiting: Array<() => void> = [];
const asking = new Set<string>();
const reasked = new Set<string>();

function queue(job: () => Promise<void>): void {
  const start = (): void => {
    running++;
    void job().finally(() => {
      running--;
      waiting.shift()?.();
    });
  };
  if (running < AT_ONCE) start();
  else waiting.push(start);
}

export function useCovers(
  key: string,
  load: () => Promise<string[]>,
  visible = true
): { covers: string[]; onError: () => void } {
  const entry = useExploreCovers((s) => (key ? s.byKey[key] : undefined));
  const fresh = !!entry && Date.now() - entry.at < FRESH_MS;
  const [hydrated, setHydrated] = useState(() => useExploreCovers.persist.hasHydrated());
  useEffect(
    () => (hydrated ? undefined : useExploreCovers.persist.onFinishHydration(() => setHydrated(true))),
    [hydrated]
  );
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!key || fresh || !hydrated || !visible || asking.has(key)) return;
    asking.add(key);
    queue(async () => {
      try {
        const covers = (await loadRef.current()).filter(artworkUrlOk);
        if (covers.length) useExploreCovers.getState().put(key, covers);
      } catch {
        /* retried next visit */
      } finally {
        asking.delete(key);
      }
    });
  }, [key, fresh, hydrated, visible]);

  const onError = useCallback(() => {
    if (!key || reasked.has(key)) return;
    reasked.add(key);
    useExploreCovers.getState().drop(key);
  }, [key]);

  return { covers: entry?.covers ?? [], onError };
}
