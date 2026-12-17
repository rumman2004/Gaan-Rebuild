/**
 * GAAN music service — runs in the Electron main process on Node.
 *
 * Uses youtubei.js (InnerTube) for YouTube Music: search, albums, playlists,
 * home feed, lyrics and audio stream URLs.
 *
 * YouTube gates stream URLs behind BotGuard PO tokens for anonymous sessions,
 * so the InnerTube session is bootstrapped in two phases: get visitor data,
 * mint a PO token for it in a hidden Chromium window (see po-token.ts), then
 * create the real session with both attached. If stream resolution still
 * fails, we rotate InnerTube clients, then rebuild the session with a fresh
 * token, and finally fall back to public Piped mirrors.
 */
import { Innertube, Platform } from "youtubei.js";
import { localTrackById } from "./localLibrary";
import { pickAudio, streamTtlMs } from "../utils/audioFormat";
import { embeddedLrc, fetchLyrics } from "./lyrics";
import { largestThumbUrl, upgradeThumb } from "../utils/artwork";
import { getCachedPoToken, getPoToken, invalidatePoToken } from "./poToken";
import { resolveMarket, type ResolvedMarket } from "../utils/market";
import { base64DecodeBytes, base64EncodeBytes, concatBytes, utf8Encode } from "../utils/crypto";
import { SEARCH_FILTER_PARAMS, callBrowse, callBrowseContinuation, callSearch, callSearchContinuation, callSearchSuggestions, parseArtistPage, parseChartsShelves, pageCredit, parseMoodCovers, parseMoodPage, parseMoods, parsePodcastEpisodes, parsePodcastPage, parsePodcastShelves, parsePlaylistContinuation, parsePlaylistShelf, parseQueueCredits, parseRadioPage, parseRemotePlaylistPage, parseReleasePage, parseSearchPage, parseSearchSuggestions } from "./ytm";
import type { Credits, ParsedSong } from "./ytm";
import type { MoodEntry } from "../utils/moods";
import type {
  Album,
  PodcastPage,
  PodcastShelf,
  MoodPage,
  Artist,
  ArtistPageData,
  HomeItem,
  HomeShelf,
  LyricsResult,
  PlaylistCard,
  RadioPage,
  RemotePlaylistPage,
  SearchFilter,
  SearchPageResult,
  SearchResults,
  SearchRow,
  SearchSuggestion,
  SyncedLyricLine,
  TopResult,
  Track,
} from "../types";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type { Album, Artist, ArtistPageData, RemotePlaylistPage, SearchFilter, SearchPageResult, SearchRow, SearchResults, TopResult, Track };

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let evalShimInstalled = false;
export function installYoutubeJsEval(): void {
  if (evalShimInstalled) return;
  const shim = (Platform as { shim?: { eval?: (data: any, env: any) => Promise<any> } } | undefined)?.shim;
  if (!shim) return;
  evalShimInstalled = true;
  const prevEval = shim.eval;
  shim.eval = async (data: { output?: string }, env: Record<string, unknown>) => {
    if (typeof data?.output === "string" && data.output.trim()) {
      // youtubei.js v18 JsExtractor declares `const exportedVars = ...` inside `data.output`,
      // whereas unit snippets bind to a pre-provided `exportedVars` argument.
      if (/\b(?:const|let|var)\s+exportedVars\b/.test(data.output)) {
        return new Function(data.output)();
      }
      const exportedVars: Record<string, unknown> = {};
      const fn = new Function("exportedVars", data.output);
      return fn(exportedVars);
    }
    return typeof prevEval === "function" ? prevEval(data, env) : undefined;
  };
}
installYoutubeJsEval();

// VISIONOS serves plain, fully-streamable URLs without SABR gating;
// the others are fallbacks of varying usefulness.
const STREAM_CLIENTS = ["VISIONOS", "IOS", "ANDROID_VR", "WEB", "YTMUSIC", "ANDROID", "TV"] as const;
const PLAIN_FAST_CLIENTS = ["VISIONOS", "IOS", "ANDROID_VR"] as const;
const CLIENT_STREAM_UA: Partial<Record<string, string>> = {
  VISIONOS:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  IOS: "com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)",
  ANDROID_VR:
    "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
  ANDROID:
    "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip",
};
function streamHeadersForClient(client?: string): Record<string, string> {
  return { "User-Agent": (client && CLIENT_STREAM_UA[client]) || UA };
}
const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.private.coffee",
];

let preferredClientIdx = 0;
const retryClientIdxByVideo = new Map<string, number>();
let ytPromise: Promise<any> | null = null;
let ytSessionReady: any = null;
let browseYtPromise: Promise<any> | null = null;
let sessionGeneration = 0;
let sessionBuildTail: Promise<unknown> = Promise.resolve();
let sessionInFlight: { generation: number; promise: Promise<any> } | null = null;

/* ------------------------------------------------------------------ */
/* Market — the device's YTM region (InnerTube `gl`).                  */
/* Resolved once per boot from OS signals, never from the auth method: */
/* guest / password / OAuth sessions all get the same treatment.       */
/* ------------------------------------------------------------------ */

let marketValue: ResolvedMarket | null = null;

function resolveLocaleTag(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || "en-US";
  } catch {
    return "en-US";
  }
}

function resolveDeviceMarket(): ResolvedMarket {
  if (!marketValue) {
    const locale = resolveLocaleTag();
    const parts = locale.split(/[-_]/);
    const regionPart = parts.find((p, idx) => idx > 0 && /^[A-Za-z]{2}$/.test(p)) ?? null;
    marketValue = resolveMarket({
      osRegion: regionPart,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
      override: null,
      isDev: __DEV__,
    });
  }
  return marketValue;
}

export function currentMarket(): ResolvedMarket {
  return resolveDeviceMarket();
}

function displayLanguage(): string {
  const base = resolveLocaleTag().split(/[-_]/)[0].toLowerCase();
  return /^[a-z]{2,3}$/.test(base) ? base : "en";
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const INNERTUBE_BOOTSTRAP_TIMEOUT_MS = 12_000;
const INNERTUBE_PLAYER_TIMEOUT_MS = 28_000;
const INNERTUBE_FETCH_TIMEOUT_MS = 10_000;
const INNERTUBE_SCRIPT_TIMEOUT_MS = 25_000;
const PO_TOKEN_TIMEOUT_MS = 22_000;
const BASIC_INFO_TIMEOUT_MS = 6_000;
const PICK_AUDIO_TIMEOUT_MS = 5_000;
const PROBE_TIMEOUT_MS = 5_000;
const PIPED_TIMEOUT_MS = 6_000;
const RESOLVE_BUDGET_MS = 45_000;

async function innertubeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : (input as Request).url;
  const headerMap: Record<string, string> = {};
  const collectHeaders = (h?: HeadersInit): void => {
    if (!h) return;
    if (Array.isArray(h)) {
      for (const [k, v] of h) headerMap[k] = v;
    } else if (typeof (h as Headers).forEach === "function") {
      (h as Headers).forEach((v, k) => {
        headerMap[k] = v;
      });
    } else {
      for (const [k, v] of Object.entries(h)) {
        if (v !== undefined) headerMap[k] = String(v);
      }
    }
  };
  if (typeof input !== "string" && !(input instanceof URL)) {
    collectHeaders((input as Request).headers);
  }
  collectHeaders(init?.headers);
  const method =
    init?.method ??
    (typeof input !== "string" && !(input instanceof URL) ? (input as Request).method : undefined);
  const body =
    init?.body ??
    (typeof input !== "string" && !(input instanceof URL) ? (input as any)._bodyInit : undefined);
  const fetchTimeoutMs =
    url.includes("/s/player/") || /\.js(?:$|[?#])/i.test(url)
      ? INNERTUBE_SCRIPT_TIMEOUT_MS
      : INNERTUBE_FETCH_TIMEOUT_MS;
  const ctrl = init?.signal ? null : new AbortController();
  const timer = ctrl ? setTimeout(() => ctrl.abort(), fetchTimeoutMs) : null;
  try {
    return await fetch(url, {
      method: method ?? "GET",
      headers: headerMap,
      ...(body !== undefined ? { body } : {}),
      ...(init?.redirect ? { redirect: init.redirect } : {}),
      signal: init?.signal ?? ctrl!.signal,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2, delayMs = 600): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < attempts - 1) await sleep(delayMs * (attempt + 1));
    }
  }
  throw lastErr;
}

async function createBrowseSession(): Promise<any> {
  const market = resolveDeviceMarket();
  const yt = await withTimeout(
    Innertube.create({
      retrieve_player: false,
      enable_session_cache: false,
      location: market.country,
      lang: displayLanguage(),
      fetch: innertubeFetch as any,
    }),
    INNERTUBE_BOOTSTRAP_TIMEOUT_MS,
    "Innertube browse init"
  );
  (yt as any).__visitorData = yt?.session?.context?.client?.visitorData;
  (yt as any).__market = market.country;
  return yt;
}

export function getBrowseYT(): Promise<any> {
  if (!browseYtPromise) {
    browseYtPromise = createBrowseSession().catch((err) => {
      browseYtPromise = null;
      throw err;
    });
  }
  return browseYtPromise;
}

async function createSession(generation: number): Promise<any> {
  // The market rides into the session's client context (`gl`), which is what
  // makes the home feed, charts and search results regional. Reuse the fast
  // browse session's visitorData so we don't repeat the initial bootstrap fetch.
  const market = resolveDeviceMarket();
  const bootstrap = await getBrowseYT();
  const visitorData: string | undefined =
    (bootstrap as any)?.__visitorData ?? bootstrap?.session?.context?.client?.visitorData;

  // Run PO token minting and web player JS extraction in parallel so startup
  // takes max(poToken, playerInit) instead of summing both waits sequentially.
  const poTask: Promise<string | undefined> = visitorData
    ? withTimeout(getPoToken(visitorData), PO_TOKEN_TIMEOUT_MS, "PO token minting")
        .then((tok) => {
          console.log("[GAAN] PO token ready");
          return tok;
        })
        .catch((err) => {
          console.warn(
            "[GAAN] PO token minting failed, continuing without:",
            err instanceof Error ? err.message : err
          );
          return undefined;
        })
    : Promise.resolve(undefined);

  const playerInit = Innertube.create({
    retrieve_player: true,
    enable_session_cache: false,
    visitor_data: visitorData,
    location: market.country,
    lang: displayLanguage(),
    fetch: innertubeFetch as any,
  });

  const [poToken, playerOutcome] = await Promise.all([
    poTask,
    withTimeout(playerInit, INNERTUBE_PLAYER_TIMEOUT_MS, "Innertube player init").then(
      (ok) => ({ ok: true as const, yt: ok }),
      (err) => ({ ok: false as const, err })
    ),
  ]);

  let yt: any;
  if (playerOutcome.ok) {
    yt = playerOutcome.yt;
  } else {
    const err = playerOutcome.err;
    console.warn(
      "[GAAN] player init failed, continuing without signature decipherer:",
      err instanceof Error ? err.message : err
    );
    yt = bootstrap;

    // A timeout only stops waiting; it cannot cancel the player-script fetch
    // or extraction. Keep using the fast session now, then upgrade future
    // stream resolutions if the decipherer eventually finishes.
    if (err instanceof Error && err.message.includes("timed out")) {
      void playerInit
        .then((lateYt: any) => {
          if (sessionGeneration !== generation) return;
          if (lateYt?.session && poToken) lateYt.session.po_token = poToken;
          lateYt.__visitorData = visitorData;
          lateYt.__poToken = poToken;
          lateYt.__market = market.country;
          ytSessionReady = lateYt;
          ytPromise = Promise.resolve(lateYt);
          console.log("[GAAN] player decipherer became ready after the startup timeout");
        })
        .catch((lateErr: unknown) => {
          console.warn(
            "[GAAN] delayed player init failed:",
            lateErr instanceof Error ? lateErr.message : lateErr
          );
        });
    }
  }
  if (yt?.session && poToken) yt.session.po_token = poToken;
  (yt as any).__visitorData = visitorData;
  (yt as any).__poToken = poToken;
  (yt as any).__market = market.country;
  if (sessionGeneration === generation) ytSessionReady = yt;
  console.log(
    `[GAAN] innertube session: gl=${yt.session?.context?.client?.gl ?? "?"} hl=${yt.session?.context?.client?.hl ?? "?"}`
  );
  return yt;
}

function serializeSessionBuild<T>(work: () => Promise<T>): Promise<T> {
  const next = sessionBuildTail.catch(() => undefined).then(work);
  sessionBuildTail = next;
  return next;
}

export function getYT(): Promise<any> {
  if (ytPromise) return ytPromise;
  const generation = sessionGeneration;
  const buildPromise: Promise<any> = serializeSessionBuild(async (): Promise<any> => {
    if (sessionGeneration !== generation && ytPromise && ytPromise !== buildPromise) {
      return ytPromise;
    }
    return await createSession(generation);
  }).catch((err) => {
    if (ytPromise === buildPromise) {
      ytPromise = null;
      ytSessionReady = null;
    }
    throw err;
  });
  ytPromise = buildPromise;
  sessionInFlight = { generation, promise: buildPromise };
  void buildPromise
    .catch(() => undefined)
    .finally(() => {
      if (sessionInFlight?.promise === buildPromise) sessionInFlight = null;
    });
  return buildPromise;
}

/** Kick off fast browse + background player session initialization without blocking UI mount. */
export function warmMusicSession(): void {
  // Warm only the lightweight browse session (`retrieve_player: false`). Eagerly calling
  // `getYT()` on startup triggers a 3 MB `base.js` AST parse in Hermes plus BotGuard minting,
  // which stalls JS timers and breaks concurrent `getBasicInfo` calls even though plain
  // clients like VISIONOS need neither. Full `getYT()` is created lazily only when needed.
  void getBrowseYT().catch(() => undefined);
}

async function resetSession(failedGeneration?: number): Promise<any> {
  // Share an already in-flight heavy session build across concurrent callers instead of
  // tearing it down or running two overlapping Innertube/BotGuard initializations.
  if (sessionInFlight) {
    return sessionInFlight.promise;
  }
  if (failedGeneration !== undefined && sessionGeneration !== failedGeneration && ytPromise) {
    return ytPromise;
  }
  invalidatePoToken();
  sessionGeneration += 1;
  browseYtPromise = null;
  ytPromise = null;
  ytSessionReady = null;
  return getYT();
}

export function resetMusicSessionForTests(): void {
  invalidatePoToken();
  sessionGeneration += 1;
  browseYtPromise = null;
  ytPromise = null;
  ytSessionReady = null;
  sessionInFlight = null;
  sessionBuildTail = Promise.resolve();
  preferredClientIdx = 0;
  retryClientIdxByVideo.clear();
  resolveCache.clear();
  resolving.clear();
}

/* ------------------------------------------------------------------ */
/* Parsing helpers (defensive — InnerTube shapes change often)         */
/* ------------------------------------------------------------------ */

function text(v: any): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v.text === "string") return v.text;
  if (Array.isArray(v.runs)) return v.runs.map((r: any) => r?.text ?? "").join("");
  return "";
}

export function parseDuration(v: any): number {
  if (v == null) return 0;
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
  if (typeof v.seconds === "number") return Math.round(v.seconds);
  const t = text(v);
  const parts = t.split(":").map((p) => parseInt(p, 10));
  if (parts.length >= 2 && parts.every((p) => Number.isFinite(p))) {
    return parts.reduce((acc, p) => acc * 60 + p, 0);
  }
  return 0;
}

/**
 * Largest offered rendition, at original quality — the rows only carry small
 * placeholders (`=w60-h60`, `=s60`, …) while the same photo serves up to
 * 1200px, so the URL is upgraded rather than taken verbatim.
 */
function pickThumb(th: any): string {
  if (typeof th === "string") return upgradeThumb(th);
  if (Array.isArray(th)) return upgradeThumb(largestThumbUrl(th));
  if (Array.isArray(th?.contents)) return upgradeThumb(largestThumbUrl(th.contents));
  if (Array.isArray(th?.thumbnails)) return upgradeThumb(largestThumbUrl(th.thumbnails));
  if (typeof th?.url === "string") return upgradeThumb(th.url);
  return "";
}

/** Swap low-res placeholder sizes for the original (both URL formats). */
function biggerThumb(url: string): string {
  return upgradeThumb(url);
}

function itemKind(item: any): string {
  return String(item?.item_type ?? item?.type ?? "").toLowerCase();
}

/**
 * A video upload hiding among songs: the row's kind
 * word ("Video") is the clean signal when the surface provides one, and a
 * widescreen (non-square) thumbnail gives a video upload away where a
 * catalogue track always carries square cover art.
 */
function isVideoItem(item: any): boolean {
  if (itemKind(item) === "video") return true;
  const thumbs = item?.thumbnail?.contents ?? item?.thumbnail?.thumbnails ?? item?.thumbnails ?? [];
  for (const t of thumbs) {
    const w = Number(t?.width);
    const h = Number(t?.height);
    if (w > 0 && h > 0 && w !== h) return true;
  }
  return false;
}

function authorNames(item: any): string {
  const listed = item?.authors ?? item?.artists;
  if (Array.isArray(listed) && listed.length) {
    const names = listed.map((a: any) => a?.name ?? text(a)).filter(Boolean);
    if (names.length) return names.join(", ");
  }
  // Fall back to the "Artist • Album • Year" subtitle column.
  const runs = item?.flex_columns?.[1]?.title?.runs;
  const joined = Array.isArray(runs) ? runs.map((r: any) => r?.text ?? "").join("") : text(item?.subtitle);
  return (joined.split(" • ")[0] ?? "").trim();
}

function parseTrackItem(item: any, kinds: string[] = ["song", "video"]): Track | null {
  try {
    // Mislabeled uploads (a video tagged "song", or a non-square thumbnail on
    // a songs-filter row) resolve to their true kind before the check — a
    // caller asking for songs therefore never receives a YouTube video.
    const kind = isVideoItem(item) ? "video" : itemKind(item);
    if (!kinds.includes(kind)) return null;
    const id = item?.id;
    if (!id) return null;
    const title = text(item?.title) || text(item?.flex_columns?.[0]?.title) || "";
    if (!title || /video unavailable/i.test(title)) return null;
    const duration = parseDuration(item?.duration) || parseDuration(item?.fixed_columns?.[0]?.title);
    return {
      id,
      title,
      artist: authorNames(item) || "Unknown artist",
      artistId: item?.authors?.[0]?.channel_id ?? item?.artists?.[0]?.channel_id ?? undefined,
      album: item?.album?.name ?? (text(item?.album) || undefined),
      albumId: item?.album?.id ?? undefined,
      duration,
      thumb: pickThumb(item?.thumbnail ?? item?.thumbnails),
    };
  } catch {
    return null;
  }
}

function parseAlbumItem(item: any): Album | null {
  try {
    if (itemKind(item) !== "album") return null;
    const id = item?.id;
    if (!id) return null;
    const title = text(item?.title) || text(item?.flex_columns?.[0]?.title) || "Unknown album";
    return {
      id,
      title,
      artist: authorNames(item) || "Unknown artist",
      year: item?.year ? String(item.year) : undefined,
      thumb: pickThumb(item?.thumbnail ?? item?.thumbnails),
    };
  } catch {
    return null;
  }
}

function parseArtistItem(item: any): Artist | null {
  try {
    if (itemKind(item) !== "artist") return null;
    const id = item?.id;
    if (!id) return null;
    return {
      id,
      name: text(item?.title) || text(item?.flex_columns?.[0]?.title) || "Unknown artist",
      thumb: pickThumb(item?.thumbnail ?? item?.thumbnails),
      subtitle: text(item?.subtitle) || undefined,
    };
  } catch {
    return null;
  }
}

function parsePlaylistItem(item: any): PlaylistCard | null {
  try {
    if (itemKind(item) !== "playlist") return null;
    const id = item?.id;
    if (!id) return null;
    // "Arijit Singh, Pritam, …" on YouTube's own playlists; "Name • 15M views" on community ones.
    const subtitle = text(item?.subtitle).trim();
    return {
      id,
      title: text(item?.title).trim() || "Playlist",
      thumb: pickThumb(item?.thumbnail ?? item?.thumbnails),
      count: undefined,
      ...(subtitle ? { subtitle } : {}),
    };
  } catch {
    return null;
  }
}

/** Walk any InnerTube payload and collect list items in encounter order. */
function collectItems(root: any): any[] {
  const items: any[] = [];
  const seen = new Set<any>();
  const visit = (node: any) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const type = String(node.type ?? "");
    if (type === "MusicResponsiveListItem" || type === "MusicTwoRowItem") {
      items.push(node);
      return;
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") visit(value);
    }
  };
  visit(root);
  return items;
}

/**
 * Locate YouTube's "Top result" card (MusicCardShelf) in a raw response.
 * collectItems deliberately skips it — it isn't a list item — so the card
 * needs its own walk.
 */
function findCardShelf(root: any): any {
  const seen = new Set<any>();
  const visit = (node: any): any => {
    if (!node || typeof node !== "object" || seen.has(node)) return null;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = visit(n);
        if (hit) return hit;
      }
      return null;
    }
    if (String(node.type ?? "") === "MusicCardShelf") return node;
    for (const value of Object.values(node)) {
      if (value && typeof value === "object") {
        const hit = visit(value);
        if (hit) return hit;
      }
    }
    return null;
  };
  return visit(root);
}

/** Home feed / shelf items → playable cards. */
function parseHomeItem(item: any): HomeItem | null {
  const kind = itemKind(item);
  // Home shelves stay music-only — video uploads are the version-mismatch
  // (intro before the vocals) that breaks sync.
  if (kind === "song") {
    const track = parseTrackItem(item, ["song"]);
    if (track) return { kind: "track", track };
  } else if (kind === "album") {
    const album = parseAlbumItem(item);
    if (album) return { kind: "album", album };
  } else if (kind === "artist") {
    const artist = parseArtistItem(item);
    if (artist) return { kind: "artist", artist };
  } else if (kind === "playlist") {
    const playlist = parsePlaylistItem(item);
    if (playlist) return { kind: "playlist", playlist };
  }
  return null;
}

function dedupeBy<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

function dedupeById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
}

/* ------------------------------------------------------------------ */
/* Search                                                             */
/* ------------------------------------------------------------------ */

/**
 * One page of search results: YouTube Music's own endpoint with the mobile
 * app's filter params, parsed by the ported InnertubeParser. The rows come
 * back in YouTube's own order and count — no re-ranking, no source mixing,
 * nothing added and nothing taken away.
 */
export async function searchPage(query: string, filter: SearchFilter): Promise<SearchPageResult> {
  const q = query.trim();
  if (!q) return { rows: [], continuation: null };
  const yt = await getBrowseYT();
  const response = await withRetry(() => callSearch(yt, q, SEARCH_FILTER_PARAMS[filter] ?? null));
  return parseSearchPage(response, filter === "videos");
}

/** The next page of the same search, via its continuation token. */
export async function searchMore(token: string, filter: SearchFilter): Promise<SearchPageResult> {
  const yt = await getBrowseYT();
  const response = await withRetry(() => callSearchContinuation(yt, token));
  return parseSearchPage(response, filter === "videos");
}

function emptySearch(): SearchResults {
  return { songs: [], videos: [], albums: [], artists: [], playlists: [], top: null, related: [] };
}

/**
 * Legacy combined search — still served to the few callers that want a flat
 * `SearchResults` (artist-album backfill), built on the same faithful parse.
 * Search is YouTube's alone: the catalogue has no other source.
 */
export async function searchAll(query: string, light = false): Promise<SearchResults> {
  const q = query.trim();
  if (!q) return emptySearch();
  const page = await searchPage(q, "all").catch(() => null);
  if (!page) return emptySearch();

  const topRow = page.rows.find((row): row is Extract<SearchRow, { kind: "top" }> => row.kind === "top") ?? null;
  const songs: Track[] = [
    ...(topRow ? [topRow.song] : []),
    ...page.rows.filter((r): r is Extract<SearchRow, { kind: "track" }> => r.kind === "track").map((r) => r.song),
  ];
  const browseOf = <K extends "album" | "artist" | "playlist">(type: K) =>
    page.rows.filter((r): r is Extract<SearchRow, { kind: "browse" }> => r.kind === "browse" && r.item.type === type);

  const result: SearchResults = {
    songs,
    videos: [],
    albums: browseOf("album").map((r) => ({
      id: r.item.browseId,
      title: r.item.title,
      artist: r.item.subtitle,
      thumb: r.item.thumb,
    })),
    artists: browseOf("artist").map((r) => ({
      id: r.item.browseId,
      name: r.item.title,
      thumb: r.item.thumb,
      subtitle: r.item.subtitle,
    })),
    playlists: browseOf("playlist").map((r) => ({
      id: r.item.browseId,
      title: r.item.title,
      thumb: r.item.thumb,
    })),
    top: topRow ? { kind: "track", track: topRow.song } : null,
    related: [],
  };
  // The shelves (per-filter pages) belong to the search page itself now; the
  // `light` flag is kept for signature compatibility and changes nothing.
  void light;
  return result;
}

export interface SuggestionsResult {
  items: SearchSuggestion[];
}

/**
 * Type-ahead suggestions — YouTube Music's own typeahead: a few text
 * completions, then its rich rows (songs, videos, albums, artists, playlists,
 * podcasts, episodes) read by the search page's row parsers. The dropdown
 * tops the rich rows up from the search page itself (ytm.withSearchRows).
 */
export async function getSuggestions(query: string): Promise<SuggestionsResult> {
  const q = query.trim();
  if (!q) return { items: [] };
  const yt = await getBrowseYT();
  try {
    const response = await withRetry(() => callSearchSuggestions(yt, q));
    return { items: parseSearchSuggestions(response, q) };
  } catch {
    return { items: [] };
  }
}

/**
 * Artist page — the mobile app's parseArtistPage: profile (photo, subscribers,
 * monthly listeners), the "About the artist" blurb, the "Top songs" shelf and
 * the section carousels (Albums, Singles & EPs, Featured on, …) in YouTube's
 * own order.
 */
export async function getArtistPage(artistId: string): Promise<ArtistPageData> {
  const yt = await getBrowseYT();
  const response = await withRetry(() => callBrowse(yt, artistId));
  const parsed = parseArtistPage(response);
  const info: Artist = {
    id: artistId,
    name: parsed.name || "Unknown artist",
    thumb: parsed.thumb,
  };
  const songs: Track[] = parsed.songs.map((t) => ({
    ...t,
    // Rows on the artist's own shelf can ship without a credit — the page's
    // own header is the missing one, as on mobile.
    artist: t.artist && t.artist !== "Unknown artist" ? t.artist : info.name,
    artistId: t.artistId || artistId,
  }));
  return {
    artist: info,
    description: parsed.description,
    subscriberCount: parsed.subscriberCount,
    monthlyListeners: parsed.monthlyListeners,
    songs,
    shelves: parsed.shelves,
  };
}

const PODCAST_EPISODES_MAX = 100;

/** A podcast show with its episodes — the first page plus a few more, newest 100 at most. */
export async function getPodcast(browseId: string): Promise<PodcastPage> {
  const yt = await getBrowseYT();
  const response = await withRetry(() => callBrowse(yt, browseId));
  const { continuation, ...page } = parsePodcastPage(response, browseId);
  const seen = new Set(page.episodes.map((e) => e.id));
  let token = continuation;
  for (let n = 0; token && n < 4 && page.episodes.length < PODCAST_EPISODES_MAX; n++) {
    const more = await withRetry(() => callBrowseContinuation(yt, token as string)).catch(() => null);
    if (!more) break;
    const next = parsePodcastEpisodes(more, page);
    const fresh = next.episodes.filter((e) => !seen.has(e.id) && seen.add(e.id));
    if (!fresh.length) break;
    page.episodes.push(...fresh);
    token = next.continuation;
  }
  // Long-running shows have hundreds of episodes; the newest 100 keep the page light.
  page.episodes = page.episodes.slice(0, PODCAST_EPISODES_MAX);
  return page;
}

/**
 * YouTube Music's podcasts page (music.youtube.com/podcasts) for the device
 * market: popular shows, popular episodes and topic shelves. Anonymous, like
 * every other browse; any failure throws and Explore hides the section.
 */
export async function getPodcasts(): Promise<PodcastShelf[]> {
  const yt = await getBrowseYT();
  return parsePodcastShelves(await withRetry(() => callBrowse(yt, "FEmusic_non_music_audio")));
}

/** A long playlist/album is paged; this many pages (~100 songs each) at most. */
const MAX_SHELF_PAGES = 50;

/**
 * The rest of a paged shelf, following continuation tokens. A page that still
 * fails after its retry ends the list: the songs already fetched still show.
 */
async function restOfShelf(yt: any, token: string | null, credit: Credits): Promise<ParsedSong[]> {
  const out: ParsedSong[] = [];
  for (let page = 0; token && page < MAX_SHELF_PAGES; page++) {
    const response = await withRetry(() => callBrowseContinuation(yt, token as string)).catch(() => null);
    if (!response) break;
    const next = parsePlaylistContinuation(response, credit);
    if (!next.songs.length) break;
    out.push(...next.songs);
    token = next.continuation;
  }
  return out;
}

/**
 * Album page — the mobile app's pageOf: the page's own header (title, credit
 * line, cover, artist link), its track list and the "About the album" blurb.
 */
export async function getAlbum(albumId: string): Promise<{ album: Album; tracks: Track[] }> {
  const yt = await getBrowseYT();
  const response = await withRetry(() => callBrowse(yt, albumId));
  const parsed = parseReleasePage(response, albumId);
  if (parsed.continuation) {
    const more = await restOfShelf(yt, parsed.continuation, pageCredit(response));
    const seen = new Set(parsed.tracks.map((t) => t.id));
    const thumb = parsed.header?.thumb ?? "";
    for (const t of more) if (!seen.has(t.id) && seen.add(t.id)) parsed.tracks.push({ ...t, thumb: t.thumb || thumb });
  }
  // The header line reads "Album • Artist • 2014" (older shape) or the strapline
  // carries the artist while the subtitle keeps "Album • 2014". Split like the
  // mobile DetailScreen does.
  const lines = (parsed.header?.subtitle ?? "")
    .split("•")
    .map((p) => p.trim())
    .filter(Boolean);
  const releaseType = lines.find((l) => ["album", "single", "ep"].includes(l.toLowerCase()));
  const year = [...lines].reverse().find((l) => /^\d{4}$/.test(l));
  const artist = lines.find((l) => l !== releaseType && l !== year) || parsed.tracks[0]?.artist || "Unknown artist";
  const albumInfo: Album = {
    id: albumId,
    title: parsed.header?.title || parsed.tracks[0]?.album || "Unknown album",
    artist,
    year,
    thumb: parsed.header?.thumb || parsed.tracks[0]?.thumb || "",
    releaseType: releaseType ? releaseType[0].toUpperCase() + releaseType.slice(1).toLowerCase() : undefined,
    description: parsed.description,
    artistId: parsed.header?.artistId,
  };
  return { album: albumInfo, tracks: parsed.tracks };
}

/**
 * A remote (YouTube) playlist page — title, curator/views credit line,
 * "PLAYLIST • N TRACKS" metadata and its own track list, scoped so YouTube's
 * "Suggestions" shelf stays out (the mobile app's parsePlaylistShelf).
 */
export async function getPlaylistPage(playlistId: string): Promise<RemotePlaylistPage> {
  const yt = await getBrowseYT();
  const id = /^VL|^PL|^OLAK5uy/.test(playlistId) ? playlistId : `VL${playlistId}`;
  const response = await withRetry(() => callBrowse(yt, id));
  const more = await restOfShelf(yt, parsePlaylistShelf(response)?.continuation ?? null, pageCredit(response));
  return parseRemotePlaylistPage(response, id, more);
}

export async function getPlaylist(
  playlistId: string
): Promise<{ title: string; tracks: Track[] }> {
  const yt = await getBrowseYT();
  const pl: any = await withRetry(() => (yt.music as any).getPlaylist(playlistId));
  const items = [...collectItems(pl)];
  // Follow the pages: imports and Home playlist cards used to stop at ~100 songs.
  let page: any = pl;
  for (let n = 0; page?.has_continuation && n < MAX_SHELF_PAGES; n++) {
    page = await withRetry(() => page.getContinuation()).catch(() => null);
    if (!page) break;
    items.push(...collectItems(page));
  }
  const tracks = dedupeById(
    items
      .map((i) => parseTrackItem(i, ["song", "video"]))
      .filter(Boolean) as Track[]
  );
  const title = text(pl?.header?.title) || text(pl?.title) || "Playlist";
  return { title, tracks };
}

/** The feed's first page is Quick picks and community playlists; YouTube's own playlist shelves follow on the next ones. */
const HOME_PAGES = 4;

export async function getHome(): Promise<HomeShelf[]> {
  const yt = await getBrowseYT();
  let feed: any = await withRetry(() => (yt.music as any).getHomeFeed());
  const sections: any[] = [];
  for (let page = 0; feed; page++) {
    if (Array.isArray(feed.sections)) sections.push(...feed.sections);
    // A later page that fails just ends the feed: the shelves already read still show.
    feed = page + 1 < HOME_PAGES && feed.has_continuation ? await feed.getContinuation().catch(() => null) : null;
  }
  const shelves: HomeShelf[] = [];
  for (const section of sections) {
    const title = text(section?.header?.title) || text(section?.title) || "For you";
    const items: HomeItem[] = [];
    for (const item of collectItems(section)) {
      const parsed = parseHomeItem(item);
      if (parsed) items.push(parsed);
      if (items.length >= 24) break;
    }
    if (items.length >= 3) shelves.push({ title, items });
  }
  return shelves.slice(0, 8);
}

/**
 * YouTube Music's Charts page — the provider's own per-region popularity
 * ranking. The region comes from the session's `gl` (the resolved device
 * market), so this is REAL market data, not a hand-built list. Any failure
 * throws — the feed composes without the shelf.
 */
export async function getCharts(): Promise<HomeShelf[]> {
  const yt = await getBrowseYT();
  const [res, explore] = await Promise.all([
    withRetry(() => callBrowse(yt, "FEmusic_charts")),
    // New albums & singles for this market ride along as "New releases".
    withRetry(() => callBrowse(yt, "FEmusic_explore")).catch(() => null),
  ]);
  const shelves = parseChartsShelves(res) as HomeShelf[];
  const fresh = explore
    ? (parseChartsShelves(explore) as HomeShelf[]).find((s) => s.items.length >= 3 && s.items.every((i) => i.kind === "album"))
    : undefined;
  return fresh ? [...shelves, { ...fresh, title: "New releases" }] : shelves;
}

/**
 * The provider's per-region moods & genres catalog (Explore page). The list
 * follows the session's `gl` — the resolved device market — so each market
 * gets its own browse suggestions. Any failure throws; callers fall back.
 */
export async function getMoods(): Promise<MoodEntry[]> {
  const yt = await getBrowseYT();
  // The moods page heads its grids ("Moods & moments", "Genres"); Explore's
  // carousel, the same buttons without headings, is the fallback.
  try {
    const grouped = parseMoods(await withRetry(() => callBrowse(yt, "FEmusic_moods_and_genres")));
    if (grouped.length >= 6) return grouped;
  } catch {
    /* the carousel below */
  }
  const res = await withRetry(() => callBrowse(yt, "FEmusic_explore"));
  return parseMoods(res);
}

/** A mood or genre page: its title and every shelf, for the category's own page. */
export async function getMoodPage(browseId: string, params: string): Promise<MoodPage> {
  const yt = await getBrowseYT();
  return parseMoodPage(await withRetry(() => callBrowse(yt, browseId, params)));
}

/** A mood or genre page's first playlist covers: the art on its Explore card. */
export async function getMoodCovers(browseId: string, params: string): Promise<string[]> {
  const yt = await getBrowseYT();
  return parseMoodCovers(await withRetry(() => callBrowse(yt, browseId, params)));
}

/* ------------------------------------------------------------------ */
/* Lyrics: the provider sweep — word-synced Apple TTML                 */
/* (lrc.red/BetterLyrics/PaxSenix/LyricsPlus), QQ karaoke, then the   */
/* video's captions, line-synced KuGou/LRCLIB, and Genius's plain    */
/* text last. Returns time-synced lines when any source has them.     */
/* ------------------------------------------------------------------ */

export interface LyricsMeta {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
}

const lyricCache = new Map<string, LyricsResult | null>();
const LYRIC_CACHE_MAX = 400;
const QUEUE_CREDITS_CACHE_MAX = 600;
const DURATION_CACHE_MAX = 2000;
const RESOLVE_CACHE_MAX = 500;

/** Keep session Maps bounded: FIFO-evict the oldest entry past max. */
export function evictOldest<T>(map: Map<string, T>, max: number): void {
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) return;
    map.delete(oldest);
  }
}

/** Credit placeholders a bare search row can carry — never a real artist. */
const PLACEHOLDER_ARTISTS = new Set(["unknown artist", "unknown", "various artists", "artist"]);

const queueCreditsCache = new Map<string, { artist: string; album?: string; durationSec: number } | null>();

/**
 * The track's real artist/album/duration off its own watch-queue row — one
 * `next` call, cached for the session. This is what makes lyrics resolve for
 * tracks the search page could only credit "Unknown artist".
 */
async function resolveQueueCredits(
  videoId: string
): Promise<{ artist: string; album?: string; durationSec: number } | undefined> {
  if (!videoId) return undefined;
  if (queueCreditsCache.has(videoId)) return queueCreditsCache.get(videoId) ?? undefined;
  try {
    const yt = await getBrowseYT();
    const res = await yt.actions.execute("next", {
      videoId,
      playlistId: `RDAMVM${videoId}`,
      client: "YTMUSIC",
    });
    const credits = parseQueueCredits(res?.data ?? null, videoId);
    queueCreditsCache.set(videoId, credits ?? null);
    evictOldest(queueCreditsCache, QUEUE_CREDITS_CACHE_MAX);
    return credits ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * One page of YouTube Music's radio for a song — the endless AutoPlay source.
 * The first page asks for the RDAMVM<id> station; later pages resend the same
 * request with the continuation token the previous page returned.
 */
export async function getRadio(videoId: string, token?: string): Promise<RadioPage> {
  const yt = await getBrowseYT();
  const res: any = await withRetry(() =>
    yt.actions.execute("next", {
      videoId,
      playlistId: `RDAMVM${videoId}`,
      enablePersistentPlaylistPanel: true,
      tunerSettingValue: "AUTOMIX_SETTING_NORMAL",
      watchEndpointMusicSupportedConfigs: {
        watchEndpointMusicConfig: { hasPersistentPlaylistPanel: true, musicVideoType: "MUSIC_VIDEO_TYPE_ATV" },
      },
      ...(token ? { continuation: token } : {}),
      client: "YTMUSIC",
    })
  );
  return parseRadioPage(res?.data ?? null, videoId);
}

const lyricCacheAt = new Map<string, number>();
const LRCLIB_UA = "GAAN/1.0.0";

function primaryArtist(artist: string): string {
  return artist.split(/,|&|feat\.|ft\./i)[0].trim();
}

/** Strip parenthetical/bracket extras ("(From ...)", "(feat. X)", "[2012 Mix]") for better matching. */
function cleanTitle(title: string): string {
  return title
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/["“”']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripSyncedTimestamps(synced: string): string {
  return synced
    .replace(/\[\d+:\d+(?:[.:]\d+)?\]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Plain lyrics from YT Music's own Lyrics tab — ranked source and final fallback. */
async function ytMusicPlain(videoId: string): Promise<string | null> {
  try {
    const yt = await getBrowseYT();
    // A MusicDescriptionShelf: the words are its description (the footer names the licensor).
    const ytl: any = await withRetry(() => (yt.music as any).getLyrics(videoId));
    const text = ytl?.description?.toString()?.trim();
    return text || null;
  } catch {
    return null;
  }
}

function collectByName(node: unknown, key: string, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectByName(item, key, out);
    return out;
  }
  const obj = node as Record<string, unknown>;
  const value = obj[key];
  if (value && typeof value === "object" && !Array.isArray(value)) out.push(value);
  for (const item of Object.values(obj)) collectByName(item, key, out);
  return out;
}

function runsText(node: any): string {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (typeof node.simpleText === "string") return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r: any) => (typeof r?.text === "string" ? r.text : "")).join("");
  return "";
}

function msToSeconds(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? parseInt(value, 10) : NaN;
  return Number.isFinite(n) ? n / 1000 : null;
}

/** Caption lines that say nothing about the song. */
const CAPTION_NOISE = /^(\[(music|applause|laughter|cheering|instrumental)\]|[♪♫\s]*)$/i;

/**
 * Timed captions for the exact playing video — innertube's get_transcript,
 * asked straight from the video id (a tiny protobuf,
 * field 1 = the id), no watch-page lookup first. A video without captions is
 * a miss for that video only — nothing is switched off for the session.
 */
async function fetchYouTubeTranscriptCues(videoId: string): Promise<SyncedLyricLine[] | null> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  try {
    const yt = await getBrowseYT();
    const params = base64EncodeBytes(concatBytes(new Uint8Array([10, videoId.length]), utf8Encode(videoId)));
    const res: any = await yt.actions.execute("/get_transcript", { params });
    const body = res?.data ?? res;
    if (!body) return null;
    let lines: SyncedLyricLine[] = [];
    const segments = collectByName(body, "transcriptSegmentRenderer");
    if (segments.length) {
      for (const seg of segments) {
        const time = msToSeconds(seg.startMs);
        if (time == null) continue;
        const text = runsText(seg.snippet).replace(/[♪♫]/g, "").trim();
        if (!text || CAPTION_NOISE.test(text)) continue;
        const end = msToSeconds(seg.endMs);
        lines.push({ time, text, end: end != null && end > time ? end : undefined });
      }
    } else {
      for (const cue of collectByName(body, "transcriptCueRenderer")) {
        const time = msToSeconds(cue.startOffsetMs);
        if (time == null) continue;
        const text = runsText(cue.cue).replace(/[♪♫]/g, "").trim();
        if (!text || CAPTION_NOISE.test(text)) continue;
        lines.push({ time, text });
      }
    }
    lines = lines.filter((l) => Number.isFinite(l.time)).sort((a, b) => a.time - b.time);
    return lines.length ? lines : null;
  } catch {
    return null;
  }
}

/** Parse LRC-format synced lyrics into (time, text) lines. */
export async function getLyrics(meta: LyricsMeta): Promise<LyricsResult | null> {
  if (!meta?.id) return null;

  // A cached answer that only LINE-synced is retried after 10 minutes: the
  // word-synced providers are rate-limited flakier than KuGou/LRCLIB, and a
  // mediocre answer should never stick for the whole session.
  const cachedAt = lyricCacheAt.get(meta.id) ?? 0;
  if (lyricCache.has(meta.id)) {
    const cached = lyricCache.get(meta.id) ?? null;
    // A cached answer that only LINE-synced is retried after 10 minutes: the
    // word-synced providers are rate-limited flakier than KuGou/LRCLIB, and a
    // mediocre answer should never stick for the whole session. A MISS is
    // cached the same way — a track with no lyrics must not re-run the full
    // provider sweep every single play, but it stays retryable.
    if (cached && cached.synced && cached.wordSynced) return cached;
    if (Date.now() - cachedAt < 10 * 60 * 1000) return cached;
  }

  // A local file's own timed lyrics come before asking anybody; an untimed tag falls through to the sweep.
  const file = meta.id.startsWith("local:") ? localTrackById(meta.id)?.path : undefined;
  const embedded = file ? await readEmbeddedLyrics(file) : null;
  if (embedded) return rememberLyrics(meta.id, embedded);

  // The mixed "All" search page credits rows it has no links for "Unknown
  // artist". The lyric databases key on
  // artist + title, so recover the track's real credits from its own
  // watch-queue row before the lookup — the same fully-credited line the
  // mobile player is served for the same track.
  let artist = (meta.artist ?? "").trim();
  let album = meta.album;
  // A NaN duration serializes to JSON `null`, which the cloud validator (and
  // any consumer) reads back as a broken track — never let one through.
  let duration = typeof meta.duration === "number" && Number.isFinite(meta.duration) ? Math.round(meta.duration) : 0;
  const placeholder = !artist || PLACEHOLDER_ARTISTS.has(artist.toLowerCase());
  // Nothing matches without the length, and the "All" search tab and Home's quick picks queue songs with
  // none — so a YouTube track's length comes from the same row. Its album doesn't: a credited row keeps its own.
  if (placeholder || (!duration && /^[A-Za-z0-9_-]{11}$/.test(meta.id))) {
    const credits = await resolveQueueCredits(meta.id);
    if (credits) {
      if (placeholder) {
        if (credits.artist) artist = credits.artist;
        album = album || credits.album;
      }
      duration = duration || credits.durationSec;
    }
  }

  const found = await fetchLyrics(
    {
      id: meta.id,
      title: meta.title || "",
      artist,
      album,
      duration,
    },
    // The default: the highest-priority source with timed lyrics wins, word or line timing.
    { prioritizeWordSync: false },
    { ytMusicPlain, ytTranscript: fetchYouTubeTranscriptCues }
  );
  return rememberLyrics(
    meta.id,
    found ? { synced: found.synced, plain: found.plain, source: found.source, wordSynced: found.wordSynced } : null
  );
}

function rememberLyrics(id: string, result: LyricsResult | null): LyricsResult | null {
  // Misses included — see the read path in getLyrics.
  lyricCache.set(id, result);
  lyricCacheAt.set(id, Date.now());
  evictOldest(lyricCache, LYRIC_CACHE_MAX);
  evictOldest(lyricCacheAt, LYRIC_CACHE_MAX);
  return result;
}

/** A local file's own timed lyrics tag; null when untagged, unreadable or untimed. */
async function readEmbeddedLyrics(file: string): Promise<LyricsResult | null> {
  try {
    const { extractAudioMetadata } = await import("./audioBridge");
    const meta = await extractAudioMetadata(file);
    if (typeof meta?.lyrics === "string" && meta.lyrics.length > 0 && meta.lyrics.length <= 256 * 1024) {
      const found = embeddedLrc(meta.lyrics);
      if (found) return { synced: found.synced, plain: null, source: found.source, wordSynced: found.wordSynced };
    }
  } catch {
    /* unreadable or untagged */
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Duration enrichment                                                 */
/* ------------------------------------------------------------------ */

const durationCache = new Map<string, number>();

/**
 * YT Music search results for songs no longer include durations, so we look
 * them up via /player in small concurrent batches and cache the result.
 */
export async function enrichDurations(ids: string[]): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  const pending = [...new Set(ids.filter((id) => id && !durationCache.has(id)))].slice(0, 60);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < pending.length) {
      const id = pending[cursor++];
      try {
        const yt = await getBrowseYT();
        const info = await yt.getBasicInfo(id, { client: "VISIONOS" });
        const secs = Math.round(info?.basic_info?.duration ?? 0);
        if (secs > 0) {
          durationCache.set(id, secs);
          evictOldest(durationCache, DURATION_CACHE_MAX);
          result[id] = secs;
        }
      } catch {
        /* leave this one unknown */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
  for (const id of ids) {
    const cached = durationCache.get(id);
    if (cached) result[id] = cached;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Stream URL resolution                                               */
/* ------------------------------------------------------------------ */

/* Rendition ranking, loudness extraction and url deciphering live in
   audio-format.ts — pure logic, unit-tested in tests/format-pick.test.mjs. */

/**
 * Validate that a URL actually streams: request an open range and read the
 * first chunk. SABR-gated URLs answer tiny ranges with 206 but 403 real
 * streaming requests, so this catches them.
 */
async function fetchTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface ProbeResult {
  ok: boolean;
  reason?: string;
}

export interface StreamClientFailure {
  client: string;
  reason: string;
}

export function sanitizeResolutionReason(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? "unknown error");
  return msg
    .replace(/https?:\/\/([^/\s?#"')]+)[^\s)"'<>]*/gi, "$1")
    .replace(/([?&])(key|po|sig|lsig|s|n|expire|token|signature)=[^&\s)]+/gi, "$1$2=[redacted]")
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, "[redacted-key]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140) || "unknown error";
}

function failurePriority(f: StreamClientFailure): number {
  const r = f.reason.toLowerCase();
  let score = 0;
  if (/http\s*403|http\s*429|http\s*5\d\d|status code \d{3}|403|401/.test(r)) score += 60;
  if (/unplayable|login_required|age_check|unavailable|bot/.test(r)) score += 50;
  if (/timed out|timeout|network|abort|empty chunk/.test(r)) score += 40;
  if (/stream rejected|probe/.test(r)) score += 30;
  if (/no audio format/.test(r)) score += 10;
  if (f.client === "VISIONOS" || f.client === "IOS" || f.client === "ANDROID_VR") score += 15;
  return score;
}

export function summarizeStreamFailures(
  failures: readonly StreamClientFailure[],
  pipedReason: string | null
): { userMessage: string; devSummary: string } {
  const devParts = failures.map((f) => `${f.client}: ${f.reason}`);
  if (pipedReason) devParts.push(`Piped: ${pipedReason}`);
  const devSummary = devParts.join("; ") || "No playable stream available";

  if (!failures.length) {
    const fallback = pipedReason ? `No YouTube stream available (Piped: ${pipedReason})` : "Could not resolve a playable audio stream";
    return { userMessage: fallback, devSummary };
  }

  let best = failures[0];
  let bestScore = failurePriority(best);
  for (let i = 1; i < failures.length; i++) {
    const candidate = failures[i];
    const score = failurePriority(candidate);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  const primary = `${best.client}: ${best.reason}`;
  const userMessage = pipedReason ? `${primary} (Piped: ${pipedReason})` : primary;
  return { userMessage, devSummary };
}

async function probeUrlDetailed(
  url: string,
  streamHeaders: Record<string, string> = { "User-Agent": UA }
): Promise<ProbeResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    // Request an open range and inspect only the first chunk, matching Desktop's
    // probe: SABR-gated / client-mismatched URLs often answer tiny bounded ranges
    // with 206 but return 403 on open streaming requests (ExoPlayer Source error).
    const res = await fetch(url, {
      headers: { ...streamHeaders, Range: "bytes=0-" },
      signal: ctrl.signal,
    });
    if (res.status !== 206 && res.status !== 200) {
      console.warn(`[GAAN] probe HTTP ${res.status} (body=${Boolean(res.body)})`);
      return { ok: false, reason: `probe HTTP ${res.status}` };
    }
    if (res.body && typeof res.body.getReader === "function") {
      try {
        const reader = res.body.getReader();
        let gotBytes = false;
        let ended = false;
        for (let reads = 0; reads < 8; reads++) {
          const { done, value } = await reader.read();
          if (value && value.length > 0) {
            gotBytes = true;
            ended = Boolean(done);
            break;
          }
          if (done) {
            ended = true;
            break;
          }
        }
        if (!ended) await reader.cancel().catch(() => undefined);
        if (!gotBytes) {
          console.warn(`[GAAN] probe empty reader chunk (status=${res.status} done=${String(ended)})`);
          return { ok: false, reason: `empty chunk (HTTP ${res.status})` };
        }
        return { ok: true };
      } catch (err) {
        const msg = sanitizeResolutionReason(err);
        console.warn("[GAAN] probe reader error:", msg);
        return { ok: false, reason: `probe reader: ${msg}` };
      }
    }
    try {
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0) {
        console.warn(`[GAAN] probe empty arrayBuffer (status=${res.status})`);
        return { ok: false, reason: `empty response (HTTP ${res.status})` };
      }
      return { ok: true };
    } catch (err) {
      const msg = sanitizeResolutionReason(err);
      console.warn("[GAAN] probe arrayBuffer error:", msg);
      return { ok: false, reason: `probe read: ${msg}` };
    }
  } catch (err) {
    const msg = sanitizeResolutionReason(err);
    console.warn("[GAAN] probe fetch error:", msg);
    return { ok: false, reason: `probe fetch: ${msg}` };
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

async function probeUrl(url: string, streamHeaders: Record<string, string> = { "User-Agent": UA }): Promise<boolean> {
  return (await probeUrlDetailed(url, streamHeaders)).ok;
}

async function resolveViaPiped(videoId: string): Promise<string> {
  if (!/^[\w-]{6,20}$/.test(videoId)) throw new Error("Invalid video id");
  const mirrorErrors: string[] = [];
  for (const base of PIPED_INSTANCES) {
    const host = sanitizeResolutionReason(base);
    try {
      const res = await fetchTimeout(
        `${base}/streams/${videoId}`,
        { headers: { "User-Agent": UA } },
        PIPED_TIMEOUT_MS
      );
      if (!res.ok) {
        mirrorErrors.push(`${host} HTTP ${res.status}`);
        continue;
      }
      const data: any = await res.json();
      const audio: any[] = (data?.audioStreams ?? []).filter((s: any) => typeof s?.url === "string");
      if (!audio.length) {
        mirrorErrors.push(`${host} no audio`);
        continue;
      }
      audio.sort((a, b) => (b?.bitrate ?? 0) - (a?.bitrate ?? 0));
      const pick = audio.find((s) => /mp4|aac/i.test(String(s?.mimeType ?? ""))) ?? audio[0];
      const probe = await probeUrlDetailed(pick.url);
      if (probe.ok) return pick.url;
      mirrorErrors.push(`${host} ${probe.reason ?? "unplayable"}`);
    } catch (err) {
      mirrorErrors.push(`${host} ${sanitizeResolutionReason(err)}`);
    }
  }
  const detail = mirrorErrors.length ? `No Piped mirror worked (${mirrorErrors[0]})` : "No Piped mirror had a playable stream";
  throw new Error(detail);
}

export interface ResolvedStream {
  url: string;
  /** Container/codec of the picked rendition, e.g. `audio/mp4; codecs=...`. */
  mime: string;
  /** Integrated loudness in LUFS when YouTube reports it (null = unknown). */
  lufs: number | null;
  /** Request headers required by the resolved CDN rendition (e.g. matching User-Agent). */
  headers?: Record<string, string>;
  /** the picked file (see PickedAudio) */
  itag?: number;
  clen?: number;
}

/**
 * Resolved-stream cache. The media element re-requests the proxy for every
 * seek and buffer refill, and each request used to run the full client
 * rotation again; a URL is valid for hours, so the cache keeps it until a
 * little before its own expiry, makes repeat requests instant and lets the
 * renderer's `?meta=1` loudness lookup share a single resolution with the
 * playback request. `refresh` (the 403 self-heal) bypasses it, and both an
 * expired and a refreshed entry ask for the same file again.
 */
const resolveCache = new Map<string, { value: ResolvedStream; ts: number; expiresAt: number }>();
const resolving = new Map<string, Promise<ResolvedStream>>();

/** A local file's ReplayGain track gain from its tags, dB (null when it has none). */
export function localGainDb(id: string): number | null {
  return localTrackById(id)?.gainDb ?? null;
}

async function getBasicInfoWithTransientRetry(
  yt: any,
  videoId: string,
  client: string,
  poToken: string | undefined
): Promise<any> {
  const call = () =>
    withTimeout<any>(
      yt.getBasicInfo(videoId, { client, po_token: poToken }),
      BASIC_INFO_TIMEOUT_MS,
      `getBasicInfo(${client})`
    );
  try {
    return await call();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/\bstatus code 5\d\d\b/i.test(msg)) {
      await sleep(250);
      return await call();
    }
    throw err;
  }
}

async function tryResolveClient(
  yt: any,
  videoId: string,
  client: string,
  poToken: string | undefined,
  maxKbps?: number,
  mp4Only = false,
  pin?: ResolvedStream
): Promise<ResolvedStream> {
  const info = await getBasicInfoWithTransientRetry(yt, videoId, client, poToken);
  const sd: any = info?.streaming_data;
  const audioOnly: any[] = (sd?.adaptive_formats ?? []).filter((f: any) => f?.has_audio && !f?.has_video);
  const playabilityStatus = String((info as any)?.playability_status?.status ?? "?");
  const playabilityReason = (info as any)?.playability_status?.reason
    ? sanitizeResolutionReason((info as any).playability_status.reason)
    : "";
  console.log(
    `[GAAN] stream ${client}: playability=${playabilityStatus} audio=${audioOnly.length} plainUrl=${audioOnly.filter((f: any) => typeof f.url === "string").length} sig=${audioOnly.filter((f: any) => typeof f.signature_cipher === "string" || typeof f.cipher === "string").length} hls=${sd?.hls_manifest_url ? "y" : "n"}`
  );
  const headers = streamHeadersForClient(client);
  let lastProbeReason = "";
  const picked = await withTimeout(
    pickAudio(info, yt, maxKbps, mp4Only, pin),
    PICK_AUDIO_TIMEOUT_MS,
    `pickAudio(${client})`
  );
  if (picked) {
    // Validate with open-range streaming + the same User-Agent ExoPlayer will send.
    const probe = await probeUrlDetailed(picked.url, headers);
    if (probe.ok) {
      return {
        url: picked.url,
        mime: picked.mime,
        lufs: picked.lufs,
        headers,
        itag: picked.itag,
        clen: picked.clen,
      };
    }
    lastProbeReason = probe.reason ?? "";

    // If mp4Only filtered away non-MP4 streams and the MP4 rendition failed probe,
    // fall back to best available adaptive non-MP4 audio on the same client.
    if (mp4Only && !pin) {
      const anyPicked = await withTimeout(
        pickAudio(info, yt, maxKbps, false, pin),
        PICK_AUDIO_TIMEOUT_MS,
        `pickAudio(${client})`
      );
      if (anyPicked && anyPicked.url !== picked.url) {
        const anyProbe = await probeUrlDetailed(anyPicked.url, headers);
        if (anyProbe.ok) {
          return {
            url: anyPicked.url,
            mime: anyPicked.mime,
            lufs: anyPicked.lufs,
            headers,
            itag: anyPicked.itag,
            clen: anyPicked.clen,
          };
        }
        lastProbeReason = anyProbe.reason ?? lastProbeReason;
      }
    }

    if (!mp4Only && typeof sd?.hls_manifest_url === "string" && (await probeUrl(sd.hls_manifest_url, headers))) {
      return {
        url: sd.hls_manifest_url,
        mime: "application/x-mpegURL",
        lufs: picked.lufs,
        headers,
      };
    }
    throw new Error(lastProbeReason ? `stream rejected (${lastProbeReason}) for client ${client}` : `stream rejected for client ${client}`);
  }
  if (!mp4Only && typeof sd?.hls_manifest_url === "string" && (await probeUrl(sd.hls_manifest_url, headers))) {
    return {
      url: sd.hls_manifest_url,
      mime: "application/x-mpegURL",
      lufs: null,
      headers,
    };
  }
  if (playabilityStatus !== "?" && playabilityStatus !== "OK") {
    throw new Error(playabilityReason ? `${playabilityStatus}: ${playabilityReason}` : `playability ${playabilityStatus}`);
  }
  throw new Error(`no audio format for client ${client}`);
}

export function resolveStream(
  videoId: string,
  refresh = false,
  maxKbps?: number,
  mp4Only = false
): Promise<ResolvedStream> {
  const key = `${videoId}|${maxKbps ?? ""}|${mp4Only ? "mp4" : ""}`;
  if (!refresh) {
    const hit = resolveCache.get(key);
    if (hit && Date.now() < hit.expiresAt) return Promise.resolve(hit.value);
    const pending = resolving.get(key);
    if (pending) return pending;
  }
  const pin = resolveCache.get(key)?.value;
  const run = (async (): Promise<ResolvedStream> => {
    const failures: StreamClientFailure[] = [];

    // Cold-start fast path: while PO token / base.js are still initializing in the
    // background, try plain-URL clients sequentially on the fast browse session so the
    // first song begins in ~1-2s without stalling or flooding fallback CDNs in parallel.
    if (!refresh && !ytSessionReady) {
      try {
        const fastYt = await getBrowseYT();
        const cachedPo = typeof getCachedPoToken === "function" ? getCachedPoToken() : undefined;
        const preferred = STREAM_CLIENTS[preferredClientIdx];
        const startOffset = PLAIN_FAST_CLIENTS.includes(preferred as (typeof PLAIN_FAST_CLIENTS)[number])
          ? PLAIN_FAST_CLIENTS.indexOf(preferred as (typeof PLAIN_FAST_CLIENTS)[number])
          : 0;
        for (let i = 0; i < PLAIN_FAST_CLIENTS.length; i++) {
          const client = PLAIN_FAST_CLIENTS[(startOffset + i) % PLAIN_FAST_CLIENTS.length];
          try {
            const value = await tryResolveClient(fastYt, videoId, client, cachedPo, maxKbps, mp4Only, pin);
            const streamIdx = STREAM_CLIENTS.indexOf(client);
            if (streamIdx >= 0) {
              preferredClientIdx = streamIdx;
            }
            const ts = Date.now();
            resolveCache.set(key, { value, ts, expiresAt: ts + streamTtlMs(value.url, ts) });
            evictOldest(resolveCache, RESOLVE_CACHE_MAX);
            return value;
          } catch (err) {
            const reason = sanitizeResolutionReason(err);
            failures.push({ client, reason });
            console.warn(`[GAAN] fast stream ${client} failed:`, reason);
          }
        }
      } catch (err) {
        const reason = sanitizeResolutionReason(err);
        failures.push({ client: "BROWSE", reason });
      }
    }

    let clientDeadline = 0;
    const baseClientIdx = refresh ? (retryClientIdxByVideo.get(videoId) ?? preferredClientIdx) : preferredClientIdx;

    // Two rounds: the second one runs on a freshly built session (new PO token).
    for (let round = 0; round < 2; round++) {
      if (round > 0 && clientDeadline > 0 && Date.now() >= clientDeadline) break;
      const genBefore = sessionGeneration;
      const yt = await getYT();
      if (clientDeadline === 0) clientDeadline = Date.now() + RESOLVE_BUDGET_MS;
      const poToken: string | undefined = (yt as any).__poToken;
      for (let i = 0; i < STREAM_CLIENTS.length; i++) {
        // Always allow round 0 to try every fallback client at least once.
        if (round > 0 && i > 0 && Date.now() >= clientDeadline) break;
        const idx = (baseClientIdx + i) % STREAM_CLIENTS.length;
        const client = STREAM_CLIENTS[idx];
        try {
          const value = await tryResolveClient(yt, videoId, client, poToken, maxKbps, mp4Only, pin);
          if (!refresh) preferredClientIdx = idx;
          retryClientIdxByVideo.set(videoId, idx);
          const ts = Date.now();
          resolveCache.set(key, { value, ts, expiresAt: ts + streamTtlMs(value.url, ts) });
          evictOldest(resolveCache, RESOLVE_CACHE_MAX);
          return value;
        } catch (err) {
          const reason = sanitizeResolutionReason(err);
          failures.push({ client, reason });
          console.warn(`[GAAN] stream ${client} failed:`, reason);
        }
      }
      if (round === 0 && Date.now() < clientDeadline) {
        const tailErr = failures[failures.length - 1]?.reason ?? "unknown";
        console.warn("[GAAN] all clients failed, rebuilding session with a fresh PO token:", tailErr);
        await resetSession(genBefore);
      }
    }

    let pipedReason: string | null = null;
    try {
      const url = await resolveViaPiped(videoId);
      // Piped mirrors don't report loudness; the renderer keeps its fallback.
      const value: ResolvedStream = { url, mime: "audio/mp4", lufs: null };
      const ts = Date.now();
      resolveCache.set(key, { value, ts, expiresAt: ts + streamTtlMs(url, ts) });
      evictOldest(resolveCache, RESOLVE_CACHE_MAX);
      return value;
    } catch (err) {
      pipedReason = sanitizeResolutionReason(err);
    }

    const { userMessage, devSummary } = summarizeStreamFailures(failures, pipedReason);
    console.warn(`[GAAN] resolveStream(${videoId}) failed: ${devSummary}`);
    throw new Error(`Stream resolution failed: ${userMessage}`);
  })();
  resolving.set(key, run);
  // Drop the in-flight entry once settled; the side chain swallows the
  // rejection so the bookkeeping itself never goes unhandled — callers
  // awaiting `run` still see the error.
  void run
    .catch(() => undefined)
    .finally(() => {
      if (resolving.get(key) === run) resolving.delete(key);
    });
  return run;
}

/**
 * A fresh load after a playback/download 403 or expiry: forget this song's renditions
 * and rotate only this track's retry client index (never degrading concurrent songs).
 */
export function retryStream(videoId: string): void {
  for (const key of [...resolveCache.keys()]) if (key.startsWith(`${videoId}|`)) resolveCache.delete(key);
  const current = retryClientIdxByVideo.get(videoId) ?? preferredClientIdx;
  retryClientIdxByVideo.set(videoId, (current + 1) % STREAM_CLIENTS.length);
  evictOldest(retryClientIdxByVideo, 100);
}
