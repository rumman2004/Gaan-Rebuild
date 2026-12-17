/**
 * Spotify integration & YTM track matching — mobile port of SOURCE electron/spotify.ts.
 * Uses Async WebView modal cookie capture (reads sp_dc via native CookieManager/WKHTTPCookieStore
 * inside audioBridge.ts) + expo-secure-store for sealing sp_dc cleanly on Keystore/Keychain.
 */
import type { ImportedPlaylist, ImportSong, SpotifyPlaylistInfo, SpotifyStatus, Track } from "../types";
import { bestMatch, MATCH_LANGUAGES, searchQueries } from "../utils/trackMatch";
import { clearWebViewCookies, readWebViewCookies } from "./audioBridge";
import * as music from "./musicService";
import { deleteSecret, getSecret, setSecret } from "./secure";
import * as web from "./spotifyWeb";
import { currentOwner, readData, writeData } from "./storage";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WEB = "https://open.spotify.com";
const PATHFINDER = "https://api-partner.spotify.com/pathfinder/v2/query";
const STORE = "spotify";
const MATCHES = "track-matches";
const TIMEOUT_MS = 15_000;
const MAX_SONGS = 5000;
const MAX_PLAYLISTS = 1000;
export const LIKED_ID = "liked";

const KNOWN_HASHES = {
  fetchPlaylist: "21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf",
  libraryV3: "390c78e5b951029bad359785e69b07b536a509c581cbcd0aded5e5067f187455",
  fetchLibraryTracks: "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240",
  profileAttributes: "08ffb4730af3746e04a8301396f20875dbbce10c75243803091a9274eacc8ac0",
  searchTracks: "bc1ca2fcd0ba1013a0fc88e6cc4f190af501851e3dafd3e1ef85840297694428",
  canvas: "575138ab27cd5c1b3e54da54d0a7cc8d85485402de26340c2145f0f6bb5e7a9f",
};
type Operation = keyof typeof KNOWN_HASHES;

interface Player {
  secret: { version: number; secret: string } | null;
  hashes: Partial<Record<Operation, string>>;
}
interface Account {
  hasCookie?: boolean;
  name?: string;
  playlists?: SpotifyPlaylistInfo[];
}
interface Saved {
  owners?: Record<string, Account>;
  player?: Player;
}

export class SpotifySessionError extends Error {}
const CHANGED = "Spotify changed something, so GAAN couldn't read it. Try again later, or reconnect Spotify.";
const EXPIRED = "Your Spotify session has ended. Connect Spotify again.";
const INVALID_GRANT = "invalid_grant";
const COOKIE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]{20,4096}$/;

let memSaved: Saved | null = null;

async function readSaved(): Promise<Saved> {
  if (!memSaved) memSaved = ((await readData(STORE)) as Saved | null) ?? {};
  return memSaved;
}

async function saveStore(patch: Partial<Saved>): Promise<void> {
  const cur = await readSaved();
  memSaved = { ...cur, ...patch };
  await writeData(STORE, memSaved);
}

async function readAccount(owner = currentOwner()): Promise<Account> {
  return (await readSaved()).owners?.[owner] ?? {};
}

async function saveAccount(patch: Partial<Account> | null, owner = currentOwner()): Promise<void> {
  const cur = await readSaved();
  const owners = { ...cur.owners };
  if (patch) owners[owner] = { ...owners[owner], ...patch };
  else delete owners[owner];
  await saveStore({ owners });
}

function secretKey(owner = currentOwner()): string {
  return `spotify_sp_dc_${owner.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

async function get(url: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, ...(init.headers as Record<string, string>) },
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

const live: { owner: string; access: { token: string; expiresAt: number } | null; problem: string | null; refreshPromise: Promise<{ token: string; expiresAt: number } | null> | null } = {
  owner: "",
  access: null,
  problem: null,
  refreshPromise: null,
};
function here(): typeof live {
  if (live.owner !== currentOwner()) Object.assign(live, { owner: currentOwner(), access: null, problem: null, refreshPromise: null });
  return live;
}

let player: Player | null = null;
let reading: Promise<Player> | null = null;

function readPlayer(): Promise<Player> {
  reading ??= (async () => {
    const page = await (await get(`${WEB}/`)).text();
    const url = web.playerScriptUrl(page);
    if (!url) throw new web.SpotifyFormatError("No web player script on Spotify's page");
    const script = await (await get(url)).text();
    const hashes: Partial<Record<Operation, string>> = {};
    for (const op of Object.keys(KNOWN_HASHES) as Operation[]) {
      const hash = web.queryHash(script, op);
      if (hash) hashes[op] = hash;
    }
    player = { secret: web.playerSecret(script), hashes };
    await saveStore({ player }).catch(() => undefined);
    return player;
  })().finally(() => (reading = null));
  return reading;
}

async function known(): Promise<Player | null> {
  return player ?? (await readSaved()).player ?? null;
}

async function hashOf(op: Operation): Promise<string> {
  return (await known())?.hashes[op] ?? KNOWN_HASHES[op];
}

async function query(op: Operation, variables: Record<string, unknown>, token: string, retried = false): Promise<unknown> {
  const res = await get(PATHFINDER, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json;charset=UTF-8",
      "App-Platform": "WebPlayer",
    },
    body: JSON.stringify({
      variables,
      operationName: op,
      extensions: { persistedQuery: { version: 1, sha256Hash: await hashOf(op) } },
    }),
  });
  if (res.status === 401) throw new SpotifySessionError(EXPIRED);
  const body = (await res.json().catch(() => null)) as { errors?: { message?: string }[]; data?: unknown } | null;
  if (!retried && body?.errors?.some((e) => /PersistedQueryNotFound/i.test(e?.message ?? ""))) {
    await readPlayer();
    return query(op, variables, token, true);
  }
  if (!res.ok || !body?.data) throw new web.SpotifyFormatError(`Spotify's ${op} answered ${res.status}`);
  return body;
}

async function allSongs(read: (offset: number) => Promise<ImportedPlaylist>): Promise<ImportedPlaylist> {
  const first = await read(0);
  const songs = [...first.songs];
  for (let offset = 100; offset < Math.min(first.total, MAX_SONGS); offset += 100) {
    const page = await read(offset);
    if (!page.songs.length) break;
    songs.push(...page.songs);
  }
  return { ...first, songs: songs.slice(0, MAX_SONGS) };
}

const readPlaylist = (id: string, token: string) =>
  allSongs(async (offset) =>
    web.parsePlaylistPage(
      await query("fetchPlaylist", { uri: `spotify:playlist:${id}`, offset, limit: 100, enableWatchFeedEntrypoint: false }, token)
    )
  );

async function followShortLink(link: string): Promise<string | null> {
  const res = await get(link, { redirect: "manual" });
  const target =
    res.headers.get("location") ?? (await res.text()).match(/https:\/\/open\.spotify\.com\/[^"'\s<>]+/)?.[0] ?? "";
  return web.spotifyPlaylistId(target);
}

export async function publicPlaylist(link: string): Promise<ImportedPlaylist> {
  const id = web.spotifyPlaylistId(link) ?? (web.isSpotifyShortLink(link) ? await followShortLink(link) : null);
  if (!id) throw new Error("That isn't a link to a Spotify playlist.");
  const res = await get(`${WEB}/embed/playlist/${id}`);
  if (res.status === 404) throw new Error("That playlist is private or no longer exists.");
  if (!res.ok) throw new Error(`Spotify didn't answer (HTTP ${res.status}). Try again in a moment.`);
  const { token, ...embed } = web.parseEmbedPage(await res.text());
  if (token) {
    try {
      const full = await readPlaylist(id, token);
      return { ...embed, songs: full.songs, total: full.total };
    } catch {
      /* fallback to embed tracks */
    }
  }
  return embed;
}

async function mint(cookie: string, fresh = false): Promise<{ token: string; expiresAt: number }> {
  const k = await known();
  const p = fresh || !k?.secret ? await readPlayer() : k;
  if (!p.secret) throw new web.SpotifyFormatError("No token secret in the web player's script");
  const code = web.playerTotp(p.secret.secret, Date.now());
  const params = new URLSearchParams({
    reason: "init",
    productType: "web-player",
    totp: code,
    totpServer: code,
    totpVer: String(p.secret.version),
  });
  const res = await get(`${WEB}/api/token?${params}`, { headers: { Cookie: `sp_dc=${cookie}` } });
  const body = (await res.json().catch(() => ({}))) as {
    accessToken?: unknown;
    accessTokenExpirationTimestampMs?: unknown;
    isAnonymous?: unknown;
    totpVerExpired?: unknown;
  };
  if (res.status === 401 || body.isAnonymous === true) throw new SpotifySessionError(EXPIRED);
  if (!fresh && (res.status === 400 || body.totpVerExpired)) return mint(cookie, true);
  if (typeof body.accessToken !== "string") throw new web.SpotifyFormatError(`Spotify's token answered ${res.status}`);
  const expiresAt =
    typeof body.accessTokenExpirationTimestampMs === "number"
      ? body.accessTokenExpirationTimestampMs
      : Date.now() + 3_600_000;
  return { token: body.accessToken, expiresAt };
}

async function userToken(): Promise<string> {
  const s = here();
  if (s.access && Date.now() < s.access.expiresAt - 60_000) return s.access.token;
  const cookie = await getSecret(secretKey());
  if (!cookie) throw new SpotifySessionError("Connect Spotify first.");

  // Single-flight: if a refresh is already in progress, all callers await it.
  if (s.refreshPromise) {
    const refreshed = await s.refreshPromise;
    if (refreshed) return refreshed.token;
    throw new SpotifySessionError(EXPIRED);
  }

  s.refreshPromise = (async () => {
    try {
      const refreshed = await mint(cookie);
      s.access = refreshed;
      s.problem = null;
      return refreshed;
    } catch (err) {
      s.access = null;
      if (err instanceof SpotifySessionError) {
        s.problem = err.message;
      } else {
        s.problem = CHANGED;
      }
      return null;
    } finally {
      s.refreshPromise = null;
    }
  })();

  const refreshed = await s.refreshPromise;
  if (refreshed) return refreshed.token;
  throw new SpotifySessionError(EXPIRED);
}

async function signedIn<T>(read: (token: string) => Promise<T>): Promise<T> {
  const s = here();
  try {
    let result: T;
    try {
      result = await read(await userToken());
    } catch (err) {
      if (!(err instanceof SpotifySessionError) || !s.access) throw err;
      // Token expired or invalid — try one refresh, then give up.
      s.access = null;
      result = await read(await userToken());
    }
    s.problem = null;
    return result;
  } catch (err) {
    // Only real invalid_grant / session-ended errors trigger reconnect.
    // Transient network errors or 5xx keep the connection alive — the UI
    // shows "Refreshing" but does not ask the user to reconnect.
    if (err instanceof SpotifySessionError) {
      s.problem = err.message;
    } else {
      s.problem = CHANGED;
    }
    throw new Error(s.problem);
  }
}

const CANVAZ = "https://spclient.wg.spotify.com/canvaz-cache/v0/canvases";
const SPOTIFY_APP_UA = "Spotify/9.0.34.593 iOS/18.4 (iPhone15,3)";

async function canvaz(trackUri: string, token: string): Promise<string | null> {
  const res = await get(CANVAZ, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/protobuf",
      "Content-Type": "application/protobuf",
      "Accept-Language": "en",
      "User-Agent": SPOTIFY_APP_UA,
    },
    body: web.canvazRequest(trackUri) as unknown as BodyInit,
  });
  return res.ok ? web.canvazClip(new Uint8Array(await res.arrayBuffer()), trackUri) : null;
}

export async function spotifyCanvas(
  searchTerm: string,
  pick: (hit: web.SpotifyTrackHit) => boolean
): Promise<{ url: string; hit: web.SpotifyTrackHit } | null> {
  if (!(await readAccount()).hasCookie) return null;
  try {
    const token = await userToken();
    const search = await query(
      "searchTracks",
      { searchTerm, offset: 0, limit: 10, numberOfTopResults: 5, includeAudiobooks: false, includePreReleases: false },
      token
    );
    const hit = web.parseTrackSearch(search).find(pick);
    if (!hit) return null;
    let url: string | null = null;
    try {
      url = web.parseCanvasAnswer(await query("canvas", { trackUri: hit.uri }, token));
    } catch (err) {
      if (err instanceof SpotifySessionError) throw err;
    }
    url ??= await canvaz(hit.uri, token);
    return url ? { url, hit } : null;
  } catch (err) {
    if (err instanceof SpotifySessionError) here().access = null;
    return null;
  }
}

export async function spotifyStatus(): Promise<SpotifyStatus> {
  const a = await readAccount();
  if (!a.hasCookie) return { connected: false };
  const s = here();
  if (s.refreshPromise) {
    return { connected: true, ...(a.name ? { name: a.name } : {}), refreshing: true, ...(s.problem ? { problem: s.problem } : {}) };
  }
  return { connected: true, ...(a.name ? { name: a.name } : {}), ...(s.problem ? { problem: s.problem } : {}) };
}

export async function spotifyPlaylists(): Promise<SpotifyPlaylistInfo[]> {
  const owner = currentOwner();
  try {
    const lists = await signedIn(async (token) => {
      const out: SpotifyPlaylistInfo[] = [{ id: LIKED_ID, name: "Liked Songs" }];
      for (let offset = 0; offset < MAX_PLAYLISTS; ) {
        const page = web.parseLibraryPage(
          await query(
            "libraryV3",
            {
              filters: ["Playlists"],
              order: null,
              textFilter: "",
              features: ["LIKED_SONGS", "YOUR_EPISODES_V2", "PRERELEASES", "EVENTS"],
              limit: 50,
              offset,
              flatten: true,
              expandedFolders: [],
              folderUri: null,
              includeFoldersWhenFlattening: false,
            },
            token
          )
        );
        out.push(...page.playlists);
        offset += page.read;
        if (!page.read || offset >= page.total) break;
      }
      return out;
    });
    if ((await readAccount(owner)).hasCookie) await saveAccount({ playlists: lists }, owner);
    return lists;
  } catch (err) {
    const kept = (await readAccount(owner)).playlists;
    if (kept) return kept;
    throw err;
  }
}

export function spotifyPlaylist(id: string): Promise<ImportedPlaylist> {
  return signedIn((token) =>
    id === LIKED_ID
      ? allSongs(async (offset) => web.parseLikedPage(await query("fetchLibraryTracks", { offset, limit: 100 }, token)))
      : readPlaylist(id, token)
  );
}

export async function adoptSpotifyCookie(cookie: string): Promise<SpotifyStatus> {
  if (!COOKIE.test(cookie)) throw new Error("Invalid Spotify session cookie.");
  const s = here();
  s.access = await mint(cookie);
  await saveAccount(null);
  await setSecret(secretKey(), cookie);
  await saveAccount({ hasCookie: true });
  try {
    const name = web.parseProfileName(await query("profileAttributes", {}, s.access.token));
    await saveAccount({ name });
  } catch {
    /* ignore missing profile display name */
  }
  s.problem = null;
  await clearWebViewCookies("spotify.com");
  return spotifyStatus();
}

export async function checkWebViewSpotifyCookie(): Promise<string | null> {
  const cookies = await readWebViewCookies(WEB);
  const dc = cookies.sp_dc;
  return dc && COOKIE.test(dc) ? dc : null;
}

type ConnectPromptHandler = () => Promise<string | null>;
let connectPromptHandler: ConnectPromptHandler | null = null;

export function setSpotifyConnectHandler(handler: ConnectPromptHandler | null): void {
  connectPromptHandler = handler;
}

export async function connectSpotify(): Promise<SpotifyStatus> {
  if (!connectPromptHandler) return spotifyStatus();
  const cookie = await connectPromptHandler();
  if (cookie) {
    try {
      await adoptSpotifyCookie(cookie);
    } catch (err) {
      here().problem = err instanceof SpotifySessionError ? err.message : CHANGED;
    }
  }
  return spotifyStatus();
}

export async function disconnectSpotify(): Promise<void> {
  await saveAccount(null).catch(() => undefined);
  await deleteSecret(secretKey()).catch(() => undefined);
  Object.assign(live, { owner: "", access: null, problem: null });
  matches = {};
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  await Promise.all([
    writeData(MATCHES, {}).catch(() => undefined),
    clearWebViewCookies("spotify.com"),
  ]);
}

export async function moveGuestSpotify(owner: string): Promise<void> {
  const guest = await readAccount("guest");
  const guestCookie = await getSecret(secretKey("guest"));
  if (!guest.hasCookie || !guestCookie || (await readAccount(owner)).hasCookie) return;
  await setSecret(secretKey(owner), guestCookie);
  await saveAccount(guest, owner);
  await saveAccount(null, "guest");
  await deleteSecret(secretKey("guest"));
}

interface Remembered {
  t: Track | null;
  at: number;
}
const FOUND_MS = 30 * 86_400_000;
const MISSED_MS = 86_400_000;
const MAX_REMEMBERED = 5000;
let matches: Record<string, Remembered> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const matching = new Map<string, Promise<Track | null>>();

function remember(key: string, t: Track | null): void {
  const all = (matches ??= {});
  all[key] = { t, at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > MAX_REMEMBERED) {
    for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX_REMEMBERED)) delete all[k];
  }
  saveTimer ??= setTimeout(() => {
    saveTimer = null;
    void writeData(MATCHES, matches ?? {}).catch(() => undefined);
  }, 2000);
}

let searching = 0;
const queue: (() => void)[] = [];
async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (searching >= 4) await new Promise<void>((go) => queue.push(go));
  searching++;
  try {
    return await run();
  } finally {
    searching--;
    queue.shift()?.();
  }
}

export async function matchSong(song: ImportSong, prefer: string): Promise<Track | null> {
  const lang = (MATCH_LANGUAGES as readonly string[]).includes(prefer) ? prefer : "";
  const key = `${song.spotifyId ? `sp:${song.spotifyId}` : `t:${song.title}|${song.artist}|${song.duration}`.toLowerCase()}|${lang}`;
  matches ??= ((await readData(MATCHES)) as Record<string, Remembered> | null) ?? {};
  const hit = matches[key];
  if (hit && Date.now() - hit.at < (hit.t ? FOUND_MS : MISSED_MS)) return hit.t;
  const running = matching.get(key);
  if (running) return running;
  const search = slot(async () => {
    let found: Track | null = null;
    for (const q of searchQueries(song)) {
      const { rows } = await music.searchPage(q, "songs");
      found = bestMatch(
        song,
        rows.flatMap((r) => (r.kind === "track" || r.kind === "top" ? [r.song] : [])),
        lang
      );
      if (found) break;
    }
    remember(key, found);
    return found;
  }).finally(() => matching.delete(key));
  matching.set(key, search);
  return search;
}
