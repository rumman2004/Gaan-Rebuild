/**
 * Collection sleeves (Liked Songs, Replay, Downloads, Local Music) — ported from SOURCE src/lib/libraryCovers.ts.
 * Provides both canonical SVG data URIs and React Native LinearGradient/mark definitions.
 */
export type CollectionSleeveKind = "liked" | "spotify-liked" | "replay" | "history" | "downloads" | "local";

export interface CollectionSleeveSpec {
  key: CollectionSleeveKind;
  stops: readonly [string, string, string];
  sentinel: string;
}

export const SLEEVE_SPECS: Record<CollectionSleeveKind, CollectionSleeveSpec> = {
  liked: {
    key: "liked",
    stops: ["#4310F5", "#8D85E5", "#B4F0D6"],
    sentinel: "sleeve://liked",
  },
  "spotify-liked": {
    key: "spotify-liked",
    stops: ["#0C120E", "#123C22", "#1ED760"],
    sentinel: "sleeve://spotify-liked",
  },
  replay: {
    key: "replay",
    stops: ["#E0135A", "#F77B7B", "#FFDDB0"],
    sentinel: "sleeve://replay",
  },
  history: {
    key: "history",
    stops: ["#312E81", "#6366F1", "#C4B5FD"],
    sentinel: "sleeve://history",
  },
  downloads: {
    key: "downloads",
    stops: ["#1238E6", "#3D8BF2", "#CDE9FF"],
    sentinel: "sleeve://downloads",
  },
  local: {
    key: "local",
    stops: ["#E2550B", "#F59A2F", "#FFEAB0"],
    sentinel: "sleeve://local",
  },
};

export const LIKED_COVER = SLEEVE_SPECS.liked.sentinel;
export const SPOTIFY_LIKED_COVER = SLEEVE_SPECS["spotify-liked"].sentinel;
export const REPLAY_COVER = SLEEVE_SPECS.replay.sentinel;
export const HISTORY_COVER = SLEEVE_SPECS.history.sentinel;
export const DOWNLOADS_COVER = SLEEVE_SPECS.downloads.sentinel;
export const LOCAL_COVER = SLEEVE_SPECS.local.sentinel;

export function sleeveKindFromSrc(src: string | null | undefined): CollectionSleeveKind | null {
  if (!src) return null;
  if (src === LIKED_COVER) return "liked";
  if (src === SPOTIFY_LIKED_COVER) return "spotify-liked";
  if (src === REPLAY_COVER) return "replay";
  if (src === HISTORY_COVER) return "history";
  if (src === DOWNLOADS_COVER) return "downloads";
  if (src === LOCAL_COVER) return "local";
  return null;
}
