/**
 * Spotify persistence, token refresh, and owner isolation regression tests.
 */

const VALID_COOKIE = "AQD_test_sp_dc_cookie_value_1234567890_abcdef";
const PLAYER_HTML = `<html><script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.deadbeef.js"></script></html>`;
const PLAYER_JS = `window.__TEST__={secret:"1234567890abcdef",version:9};`;

const PLAYLISTS_BODY = {
  data: {
    me: {
      libraryV3: {
        items: [
          {
            item: {
              _uri: "spotify:playlist:1234567890123456789012",
              data: {
                __typename: "Playlist",
                name: "Late Night",
                ownerV2: { data: { name: "Rumman" } },
                images: { items: [{ sources: [{ url: "https://i.scdn.co/image/p1", width: 640 }] }] },
              },
            },
          },
        ],
        totalCount: 1,
      },
    },
  },
};

interface FetchRecord {
  url: string;
  init?: RequestInit;
}

const mockVfs = new Map<string, string>();
const mockDirs = new Set<string>(["file:///mock-docs/", "file:///mock-cache/"]);
const mockAsync = new Map<string, string>();
const mockSecure = new Map<string, string>();

const mockSupabaseState = {
  existingUser: true,
  currentUserId: "user-1",
  username: "rumman",
};

jest.mock("expo-file-system", () => {
  function joinUri(base: string, ...parts: string[]): string {
    let out = base.endsWith("/") ? base.slice(0, -1) : base;
    for (const p of parts) {
      const clean = p.replace(/^\/+|\/+$/g, "");
      if (clean) out += `/${clean}`;
    }
    return out;
  }

  class MockDirectory {
    uri: string;
    constructor(...args: (string | { uri: string })[]) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      this.uri = joinUri(strs[0] ?? "file:///mock-docs", ...strs.slice(1));
      if (!this.uri.endsWith("/")) this.uri += "/";
    }
    get exists(): boolean {
      return mockDirs.has(this.uri);
    }
    create() {
      mockDirs.add(this.uri);
    }
    delete() {
      mockDirs.delete(this.uri);
      for (const k of [...mockVfs.keys()]) {
        if (k.startsWith(this.uri)) mockVfs.delete(k);
      }
    }
    list() {
      return [];
    }
  }

  class MockFile {
    uri: string;
    size = 0;
    constructor(...args: (string | { uri: string })[]) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      this.uri = joinUri(strs[0] ?? "file:///mock-docs", ...strs.slice(1));
    }
    get exists(): boolean {
      return mockVfs.has(this.uri);
    }
    write(content: string) {
      const s = String(content);
      mockVfs.set(this.uri, s);
      this.size = s.length;
    }
    writeSync(content: string) {
      this.write(content);
    }
    move(dest: MockFile) {
      const data = mockVfs.get(this.uri);
      if (data !== undefined) {
        mockVfs.set(dest.uri, data);
        dest.size = data.length;
        mockVfs.delete(this.uri);
      }
    }
    textSync(): string {
      return mockVfs.get(this.uri) ?? "";
    }
    async text(): Promise<string> {
      return mockVfs.get(this.uri) ?? "";
    }
    delete() {
      mockVfs.delete(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      document: { uri: "file:///mock-docs/" },
      cache: { uri: "file:///mock-cache/" },
    },
  };
});

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockAsync.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockAsync.set(k, v);
    }),
    removeItem: jest.fn(async (k: string) => {
      mockAsync.delete(k);
    }),
    getAllKeys: jest.fn(async () => [...mockAsync.keys()]),
    multiRemove: jest.fn(async (keys: string[]) => {
      keys.forEach((k) => mockAsync.delete(k));
    }),
    clear: jest.fn(async () => {
      mockAsync.clear();
    }),
  },
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => mockSecure.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockSecure.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    mockSecure.delete(k);
  }),
}));

jest.mock("../src/utils/config", () => {
  const actual = jest.requireActual("../src/utils/config");
  return {
    ...actual,
    SUPABASE_URL: "https://hbzwisaftgjkcnnknhou.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_test_key",
  };
});

jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(() => ({
    auth: {
      onAuthStateChange: jest.fn(),
      setSession: jest.fn(async ({ access_token, refresh_token }: { access_token: string; refresh_token: string }) => ({
        data: {
          session: {
            user: { id: mockSupabaseState.currentUserId },
            access_token,
            refresh_token,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      })),
      signUp: jest.fn(async () => ({
        data: {
          user: { id: mockSupabaseState.currentUserId },
          session: {
            user: { id: mockSupabaseState.currentUserId },
            access_token: "sb-acc",
            refresh_token: "sb-ref",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      })),
      signInWithPassword: jest.fn(async () => ({
        data: {
          user: { id: mockSupabaseState.currentUserId },
          session: {
            user: { id: mockSupabaseState.currentUserId },
            access_token: "sb-acc",
            refresh_token: "sb-ref",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      })),
      signOut: jest.fn(async () => ({ error: null })),
    },
    from: jest.fn(() => ({
      select: jest.fn(() => ({
        eq: jest.fn(() => ({
          maybeSingle: jest.fn(async () => ({
            data: mockSupabaseState.existingUser ? { username: mockSupabaseState.username } : null,
            error: null,
          })),
        })),
      })),
      insert: jest.fn(async () => ({ error: null })),
      upsert: jest.fn(async () => ({ error: null })),
    })),
  })),
}));

function jsonResponse(body: unknown, status = 200, setCookie: string | null = null): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => (k.toLowerCase() === "set-cookie" ? setCookie : null) },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function textResponse(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => body,
    json: async () => JSON.parse(body),
  } as unknown as Response;
}

function resetPersistentDisk(): void {
  mockVfs.clear();
  mockDirs.clear();
  mockDirs.add("file:///mock-docs/");
  mockDirs.add("file:///mock-cache/");
  mockAsync.clear();
  mockSecure.clear();
}

function loadStack(): {
  storage: typeof import("../src/services/storage");
  auth: typeof import("../src/services/auth");
  spotify: typeof import("../src/services/spotify");
} {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const storage = require("../src/services/storage") as typeof import("../src/services/storage");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const auth = require("../src/services/auth") as typeof import("../src/services/auth");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const spotify = require("../src/services/spotify") as typeof import("../src/services/spotify");
  return { storage, auth, spotify };
}

function loadSpotify(): typeof import("../src/services/spotify") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../src/services/spotify") as typeof import("../src/services/spotify");
}

function installSpotifyFetch(opts?: {
  tokenMode?: "ok" | "offline" | "503" | "revoked";
  libraryMode?: "ok" | "offline" | "401-once" | "401-always";
  expiresInMs?: number;
  rotateCookie?: string;
}): { calls: FetchRecord[]; tokenCalls: () => number; libraryCalls: () => number } {
  const calls: FetchRecord[] = [];
  let tokenCount = 0;
  let libraryCount = 0;

  const mockFetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });

    if (url === "https://open.spotify.com/") {
      return textResponse(PLAYER_HTML);
    }
    if (url.includes("open.spotifycdn.com/cdn/build/web-player/")) {
      return textResponse(PLAYER_JS);
    }
    if (url.startsWith("https://open.spotify.com/api/token")) {
      tokenCount += 1;
      const mode = opts?.tokenMode ?? "ok";
      if (mode === "offline") throw new TypeError("Network request failed");
      if (mode === "503") return jsonResponse({ error: "unavailable" }, 503);
      if (mode === "revoked") return jsonResponse({ isAnonymous: true }, 401);
      const exp = Date.now() + (opts?.expiresInMs ?? 3_600_000);
      const setCookie = opts?.rotateCookie ? `sp_dc=${opts.rotateCookie}; Path=/; HttpOnly` : null;
      return jsonResponse({ accessToken: `spotify-tok-${tokenCount}`, accessTokenExpirationTimestampMs: exp }, 200, setCookie);
    }
    if (url === "https://api-partner.spotify.com/pathfinder/v2/query") {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { operationName?: string };
      if (parsed.operationName === "profileAttributes") {
        return jsonResponse({ data: { me: { profile: { name: "Rumman" } } } });
      }
      if (parsed.operationName === "libraryV3" || parsed.operationName === "fetchPlaylist") {
        libraryCount += 1;
        const lMode = opts?.libraryMode ?? "ok";
        if (lMode === "offline") throw new TypeError("Network request failed");
        if (lMode === "401-always" || (lMode === "401-once" && libraryCount === 1)) {
          return jsonResponse({ error: "unauthorized" }, 401);
        }
        return jsonResponse(
          parsed.operationName === "libraryV3"
            ? PLAYLISTS_BODY
            : { data: { playlistV2: { name: "Late Night", content: { items: [], totalCount: 0 } } } }
        );
      }
    }
    throw new Error(`Unexpected fetch URL in test: ${url}`);
  });

  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: mockFetch,
  });

  return {
    calls,
    tokenCalls: () => tokenCount,
    libraryCalls: () => libraryCount,
  };
}

describe("Spotify session persistence & refresh regression tests", () => {
  const origFetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");

  beforeEach(() => {
    jest.resetModules();
    resetPersistentDisk();
    mockSupabaseState.existingUser = true;
    mockSupabaseState.currentUserId = "user-1";
    mockSupabaseState.username = "rumman";
  });

  afterEach(() => {
    if (origFetchDescriptor) {
      Object.defineProperty(globalThis, "fetch", origFetchDescriptor);
    }
    jest.clearAllMocks();
  });

  it("switches owner immediately on signIn so Spotify stays connected after app restart", async () => {
    const net1 = installSpotifyFetch();
    const { storage: storage1, auth: auth1, spotify: spotify1 } = loadStack();

    await storage1.initializeOwner();
    await auth1.signIn("rumman", "password123");
    expect(storage1.currentOwner()).toBe("user-1");

    const connected = await spotify1.adoptSpotifyCookie(VALID_COOKIE);
    expect(connected.connected).toBe(true);
    expect(connected.name).toBe("Rumman");
    const lists1 = await spotify1.spotifyPlaylists();
    expect(lists1.map((p) => p.id)).toEqual(["liked", "1234567890123456789012"]);

    // Verify secrets never leaked into spotify JSON store and credentials are omitted
    const rawStore = (await storage1.readData("spotify")) as { owners?: Record<string, Record<string, unknown>> };
    expect(rawStore.owners?.["user-1"]).toBeDefined();
    expect(JSON.stringify(rawStore)).not.toContain(VALID_COOKIE);
    expect(JSON.stringify(rawStore)).not.toContain("spotify-tok-");
    expect(net1.calls.every((c) => c.init?.credentials === "omit")).toBe(true);

    // Cold app restart: wipe module RAM, keep SecureStore + disk VFS
    jest.resetModules();
    const net2 = installSpotifyFetch();
    const { storage: storage2, auth: auth2, spotify: spotify2 } = loadStack();

    await storage2.initializeOwner();
    await auth2.initAuth();
    expect(storage2.currentOwner()).toBe("user-1");

    const status2 = await spotify2.spotifyStatus();
    expect(status2).toEqual({ connected: true, name: "Rumman" });

    // Cached encrypted access token avoids redundant /api/token minting on reopen
    const lists2 = await spotify2.spotifyPlaylists();
    expect(lists2.length).toBe(2);
    expect(net2.tokenCalls()).toBe(0);
    expect(net2.libraryCalls()).toBe(1);
  });

  it("carries a guest Spotify connection into a newly created account across restarts", async () => {
    installSpotifyFetch();
    mockSupabaseState.existingUser = false;
    mockSupabaseState.currentUserId = "user-new";
    const { storage: storage1, auth: auth1, spotify: spotify1 } = loadStack();

    await storage1.initializeOwner();
    await auth1.continueAsGuest("Guest Listener");
    expect(storage1.currentOwner()).toBe("guest");
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);

    await auth1.signUp("newuser", "password123", "New User");
    expect(storage1.currentOwner()).toBe("user-new");

    jest.resetModules();
    installSpotifyFetch();
    const { storage: storage2, spotify: spotify2 } = loadStack();
    await storage2.initializeOwner();
    expect(storage2.currentOwner()).toBe("user-new");
    expect((await spotify2.spotifyStatus()).connected).toBe(true);
  });

  it("self-heals legacy accounts whose Spotify was saved under guest before owner tracking existed", async () => {
    const { storage: storage1, spotify: spotify1 } = loadStack();

    mockSecure.set("gaan_spotify_sp_dc_guest", VALID_COOKIE);
    await storage1.writeData("spotify", {
      owners: {
        guest: { hasCookie: true, name: "Rumman", playlists: [{ id: "liked", name: "Liked Songs" }] },
      },
    });
    // Pre-fix build wrote profile.userId without writing data-owner
    await storage1.writeData("profile", {
      mode: "account",
      userId: "user-legacy",
      username: "rumman",
      deviceId: "dev-1",
    });

    await storage1.initializeOwner();
    expect(storage1.currentOwner()).toBe("user-legacy");

    const status = await spotify1.spotifyStatus();
    expect(status).toEqual({ connected: true, name: "Rumman" });
    expect(mockSecure.get("gaan_spotify_sp_dc_user-legacy")).toBe(VALID_COOKIE);
    expect(mockSecure.get("gaan_spotify_sp_dc_guest")).toBeUndefined();
  });

  it("isolates Spotify sessions on signOut and restores account Spotify on sign back in", async () => {
    installSpotifyFetch();
    const { storage: storage1, auth: auth1, spotify: spotify1 } = loadStack();

    await storage1.initializeOwner();
    await auth1.signIn("rumman", "password123");
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);
    expect((await spotify1.spotifyStatus()).connected).toBe(true);

    await auth1.signOut();
    expect(storage1.currentOwner()).toBe("guest");
    expect((await spotify1.spotifyStatus()).connected).toBe(false);

    await auth1.signIn("rumman", "password123");
    expect(storage1.currentOwner()).toBe("user-1");
    expect((await spotify1.spotifyStatus()).connected).toBe(true);
  });

  it("silently re-mints expired access token using sp_dc after restart and persists rotated cookie", async () => {
    installSpotifyFetch({ expiresInMs: 10_000 }); // already inside the 60s refresh window
    const spotify1 = loadSpotify();
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);
    await spotify1.spotifyPlaylists();

    // Simulate closing and reopening the app with a rotated sp_dc on re-mint
    jest.resetModules();
    const net2 = installSpotifyFetch({
      expiresInMs: 3_600_000,
      rotateCookie: "AQD_rotated_sp_dc_value_9876543210_xyz",
    });
    const spotify2 = loadSpotify();

    const lists = await spotify2.spotifyPlaylists();
    expect(lists.length).toBe(2);
    expect(net2.tokenCalls()).toBe(1);
    expect(await spotify2.spotifyStatus()).toEqual({ connected: true, name: "Rumman" });
    expect(mockSecure.get("gaan_spotify_sp_dc_guest")).toBe("AQD_rotated_sp_dc_value_9876543210_xyz");
  });

  it("deduplicates concurrent refreshes through a single /api/token call", async () => {
    installSpotifyFetch({ expiresInMs: 10_000 });
    const spotify1 = loadSpotify();
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);

    jest.resetModules();
    const net2 = installSpotifyFetch({ expiresInMs: 3_600_000 });
    const spotify2 = loadSpotify();

    const [a, b] = await Promise.all([spotify2.spotifyPlaylists(), spotify2.spotifyPlaylists()]);
    expect(a.length).toBe(2);
    expect(b.length).toBe(2);
    expect(net2.tokenCalls()).toBe(1);
  });

  it("keeps Spotify connected and serves cached playlists on offline or 503 errors during token refresh", async () => {
    installSpotifyFetch({ expiresInMs: 10_000 });
    const spotify1 = loadSpotify();
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);
    await spotify1.spotifyPlaylists();

    // Restart while offline — cached access token expired so mint() rejects with TypeError
    jest.resetModules();
    installSpotifyFetch({ tokenMode: "offline" });
    const spotifyOffline = loadSpotify();
    const offlineLists = await spotifyOffline.spotifyPlaylists();
    expect(offlineLists.length).toBe(2);
    const offlineStatus = await spotifyOffline.spotifyStatus();
    expect(offlineStatus.connected).toBe(true);
    expect(offlineStatus.problem).toBeUndefined();

    // Same for HTTP 503 from Spotify
    jest.resetModules();
    installSpotifyFetch({ tokenMode: "503" });
    const spotify503 = loadSpotify();
    const lists503 = await spotify503.spotifyPlaylists();
    expect(lists503.length).toBe(2);
    expect((await spotify503.spotifyStatus()).problem).toBeUndefined();
  });

  it("re-mints once when a cached access token receives 401, and triggers reconnect when sp_dc is truly revoked", async () => {
    installSpotifyFetch({ expiresInMs: 3_600_000 });
    const spotify1 = loadSpotify();
    await spotify1.adoptSpotifyCookie(VALID_COOKIE);

    // 1. Valid sp_dc + rejected cached access token -> purges access token, re-mints once, succeeds
    jest.resetModules();
    const netRetry = installSpotifyFetch({ libraryMode: "401-once" });
    const spotifyRetry = loadSpotify();
    const recovered = await spotifyRetry.spotifyPlaylists();
    expect(recovered.length).toBe(2);
    expect(netRetry.tokenCalls()).toBe(1);
    expect((await spotifyRetry.spotifyStatus()).problem).toBeUndefined();

    // 2. Genuine session revocation (401 / isAnonymous: true) -> clears cached access token and sets problem
    jest.resetModules();
    installSpotifyFetch({ tokenMode: "revoked", libraryMode: "401-always" });
    const spotifyRevoked = loadSpotify();
    await expect(spotifyRevoked.spotifyPlaylist("1234567890123456789012")).rejects.toThrow(/session has ended/i);
    const revokedStatus = await spotifyRevoked.spotifyStatus();
    expect(revokedStatus.connected).toBe(true);
    expect(revokedStatus.problem).toMatch(/session has ended/i);
    expect(mockSecure.get("gaan_spotify_access_guest")).toBeUndefined();
  });
});
