/**
 * App release awareness checker — mobile adaptation of SOURCE electron/updater.ts.
 * Checks GitHub Releases API against the installed app version and opens the
 * release download page in the OS browser when a newer build is published.
 */
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { create } from "zustand";
import pkg from "../../package.json";
import type { UpdateState } from "../types";

export const DOWNLOAD_PAGE = "https://github.com/rumman2004/Gaan-Rebuild/releases/latest";
const API_LATEST = "https://api.github.com/repos/rumman2004/Gaan-Rebuild/releases/latest";

const parts = (v: string): number[] | null => {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 0] : null;
};

export function newerVersion(tag: string, current: string): string | null {
  const a = parts(tag);
  const b = parts(current);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return a.join(".");
    if (a[i] < b[i]) return null;
  }
  return null;
}

const currentVersion = pkg.version || Constants.expoConfig?.version || "1.31";

interface UpdatesStore {
  state: UpdateState;
  checkForUpdates(): Promise<void>;
  openDownloadPage(): Promise<void>;
}

export const useUpdates = create<UpdatesStore>((set, get) => ({
  state: { status: "idle", current: currentVersion, installs: false },
  checkForUpdates: async () => {
    set({ state: { ...get().state, status: "checking", error: undefined } });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const res = await fetch(API_LATEST, {
        headers: { Accept: "application/vnd.github+json" },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { tag_name?: string; published_at?: string };
      const next = json.tag_name ? newerVersion(json.tag_name, currentVersion) : null;
      if (next) {
        set({
          state: {
            status: "available",
            current: currentVersion,
            version: next,
            publishedAt: json.published_at,
            installs: false,
          },
        });
      } else {
        set({ state: { status: "current", current: currentVersion, installs: false } });
      }
    } catch (err) {
      set({
        state: {
          status: "error",
          current: currentVersion,
          error: err instanceof Error ? err.message : "Could not check for updates",
          installs: false,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  },
  openDownloadPage: async () => {
    await Linking.openURL(DOWNLOAD_PAGE);
  },
}));
