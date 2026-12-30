/**
 * Cross-device Realtime sync & stats revision tests for Gaan iOS:
 *  - Postgres Changes + private gaan-sync:<uid> broadcast sync_ping subscriptions
 *  - Server updated_at capture + own-echo suppression
 *  - Remote listening-history restore bumping useSyncRevision.statsVersion
 *  - emitPlayEvent flushing immediately on stop/pause and ignoring podcast episodes
 */

const USER_ID = "11111111-1111-4111-8111-111111111111";

const mockVfs = new Map<string, string>();
const mockDirs = new Set<string>(["file:///mock-docs/", "file:///mock-cache/"]);
const mockAsync = new Map<string, string>();
const mockSecure = new Map<string, string>();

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
    Paths: { document: { uri: "file:///mock-docs/" }, cache: { uri: "file:///mock-cache/" } },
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

const mockRtState = {
  rows: [] as { store_name: string; payload: unknown; updated_at: string }[],
  channels: new Map<string, { opts: unknown; handlers: { type: string; cb: (p: unknown) => void }[] }>(),
  sentPings: [] as { topic: string; msg: unknown }[],
  authTokens: [] as (string | null | undefined)[],
};

jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(() => ({
    realtime: {
      setAuth: jest.fn(async (t?: string | null) => {
        mockRtState.authTokens.push(t);
      }),
    },
    channel: jest.fn((topic: string, opts?: unknown) => {
      const ch = {
        topic,
        opts,
        handlers: [] as { type: string; cb: (p: unknown) => void }[],
        on(type: string, _filter: unknown, cb: (p: unknown) => void) {
          this.handlers.push({ type, cb });
          return this;
        },
        subscribe(cb?: (status: string) => void) {
          cb?.("SUBSCRIBED");
          return this;
        },
        async send(msg: unknown) {
          mockRtState.sentPings.push({ topic, msg });
          return "ok";
        },
      };
      mockRtState.channels.set(topic, ch);
      return ch;
    }),
    removeChannel: jest.fn(async (ch: { topic?: string }) => {
      if (ch?.topic) mockRtState.channels.delete(ch.topic);
      return "ok";
    }),
    auth: {
      onAuthStateChange: jest.fn(),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
      setSession: jest.fn(async ({ access_token, refresh_token }: { access_token: string; refresh_token: string }) => ({
        data: {
          session: {
            user: { id: USER_ID },
            access_token,
            refresh_token,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      })),
    },
    from: jest.fn((table: string) => {
      if (table === "user_data") {
        return {
          select: jest.fn((cols: string) => ({
            eq: jest.fn(async () => ({
              data:
                cols === "store_name,updated_at"
                  ? mockRtState.rows.map(({ store_name, updated_at }) => ({ store_name, updated_at }))
                  : mockRtState.rows.map((r) => ({ ...r, payload: JSON.parse(JSON.stringify(r.payload)) })),
              error: null,
            })),
          })),
          upsert: jest.fn((row: { store_name: string; payload: unknown; updated_at: string }) => {
            const saved = { ...row, updated_at: "2026-12-30T15:00:01.500+00:00" };
            const idx = mockRtState.rows.findIndex((r) => r.store_name === row.store_name);
            if (idx >= 0) mockRtState.rows[idx] = saved;
            else mockRtState.rows.push(saved);
            return {
              select: () => ({
                maybeSingle: async () => ({ data: { updated_at: saved.updated_at }, error: null }),
              }),
            };
          }),
        };
      }
      return {
        select: jest.fn(() => ({
          eq: jest.fn(() => ({ maybeSingle: jest.fn(async () => ({ data: null, error: null })) })),
        })),
      };
    }),
  })),
}));

async function waitUntil(label: string, check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for async realtime state: ${label}`);
}

describe("Gaan iOS Realtime Sync & Replay Revisions", () => {
  beforeEach(() => {
    jest.resetModules();
    mockVfs.clear();
    mockDirs.clear();
    mockDirs.add("file:///mock-docs/");
    mockDirs.add("file:///mock-cache/");
    mockAsync.clear();
    mockSecure.clear();
    mockRtState.rows = [];
    mockRtState.channels.clear();
    mockRtState.sentPings = [];
    mockRtState.authTokens = [];
  });

  test("subscribes to user_data & private gaan-sync, suppresses own echo, bumps statsVersion on sync_ping, and flushes stats on stop", async () => {
    mockSecure.set(
      "gaan_supabase_session",
      JSON.stringify({ access_token: "acc-live", refresh_token: "ref-live" })
    );

    const storage = require("../src/services/storage") as typeof import("../src/services/storage");
    const auth = require("../src/services/auth") as typeof import("../src/services/auth");
    const sync = require("../src/services/sync") as typeof import("../src/services/sync");
    const syncRestore = require("../src/services/syncRestore") as typeof import("../src/services/syncRestore");
    const playbackEvents = require("../src/services/playbackEvents") as typeof import("../src/services/playbackEvents");
    const stats = require("../src/services/stats") as typeof import("../src/services/stats");

    await storage.writeData("profile", {
      mode: "account",
      userId: USER_ID,
      username: "rumman",
      deviceId: "ios-1",
      createdAt: 1000,
    });
    await storage.initializeOwner();
    await auth.initAuth();

    const stopWatch = syncRestore.watchSyncRestores();
    try {
      await waitUntil("channels", () => mockRtState.channels.has(`user-data:${USER_ID}`) && mockRtState.channels.has(`gaan-sync:${USER_ID}`));
      const pingCh = mockRtState.channels.get(`gaan-sync:${USER_ID}`)!;
      expect((pingCh.opts as { config?: { private?: boolean; broadcast?: { self?: boolean } } })?.config?.private).toBe(true);
      expect((pingCh.opts as { config?: { broadcast?: { self?: boolean } } })?.config?.broadcast?.self).toBe(false);

      // Playing a track then stopping flushes stats immediately (and ignores episodes)
      playbackEvents.emitPlayEvent(
        "stop",
        { id: "ep1", title: "Pod", artist: "Host", duration: 600, thumb: "", episode: true },
        60,
        60,
        10_000
      );
      expect(stats.summary("all").totalMs).toBe(0);

      playbackEvents.emitPlayEvent(
        "stop",
        { id: "yt1", title: "Song 1", artist: "Artist 1", duration: 180, thumb: "" },
        15,
        15,
        15_000
      );
      await waitUntil("ping", () => mockRtState.sentPings.some((p) => (p.msg as { payload?: { store?: string } }).payload?.store === "listening-history"), 2500);
      expect(syncRestore.useSyncRevision.getState().statsVersion).toBeGreaterThanOrEqual(1);

      const versionAfterLocal = syncRestore.useSyncRevision.getState().statsVersion;

      // Simulate Android pushing an updated listening-history + sending sync_ping
      mockRtState.rows = [
        {
          store_name: "listening-history",
          updated_at: "2026-12-30T15:00:09.000+00:00",
          payload: {
            version: 1,
            state: {
              buckets: [
                {
                  month: "2026-12",
                  tracks: {
                    yt1: { title: "Song 1", artist: "Artist 1", thumb: "", ms: 15_000, plays: 1, lastAt: Date.now() },
                    and2: { title: "Android Song", artist: "Anirudh", thumb: "", ms: 90_000, plays: 1, lastAt: Date.now() },
                  },
                  artists: {
                    "artist 1": { name: "Artist 1", ms: 15_000, plays: 1 },
                    anirudh: { name: "Anirudh", ms: 90_000, plays: 1 },
                  },
                  albums: {},
                  hours: new Array(24).fill(0),
                  days: { "2026-12-30": 105_000 },
                },
              ],
            },
          },
        },
      ];

      const pingCb = pingCh.handlers.find((h) => h.type === "broadcast")!.cb;
      pingCb({ payload: { store: "listening-history", at: Date.now() } });

      await waitUntil("statsVersion", () => syncRestore.useSyncRevision.getState().statsVersion > versionAfterLocal);
      const todayKey = new Date().toISOString().slice(0, 10);
      const mergedDay =
        stats.summary("all").days.find((d) => d.date === "2026-12-30")?.ms ??
        stats.summary("all").days.find((d) => d.date === todayKey)?.ms;
      expect(mergedDay).toBeGreaterThanOrEqual(105_000);
    } finally {
      stopWatch();
      await sync.stopRealtimeSync();
      stats.resetStats();
    }
  }, 10_000);

  test("periodic stats progress respects 30s sync cadence without bumping statsVersion prematurely", async () => {
    mockSecure.set(
      "gaan_supabase_session",
      JSON.stringify({ access_token: "acc-live", refresh_token: "ref-live" })
    );

    const storage = require("../src/services/storage") as typeof import("../src/services/storage");
    const auth = require("../src/services/auth") as typeof import("../src/services/auth");
    const sync = require("../src/services/sync") as typeof import("../src/services/sync");
    const syncRestore = require("../src/services/syncRestore") as typeof import("../src/services/syncRestore");
    const playbackEvents = require("../src/services/playbackEvents") as typeof import("../src/services/playbackEvents");
    const stats = require("../src/services/stats") as typeof import("../src/services/stats");

    await storage.writeData("profile", {
      mode: "account",
      userId: USER_ID,
      username: "rumman",
      deviceId: "ios-1",
      createdAt: 1000,
    });
    await storage.initializeOwner();
    await auth.initAuth();

    const stopWatch = syncRestore.watchSyncRestores();
    try {
      await waitUntil("channels", () => mockRtState.channels.has(`user-data:${USER_ID}`));
      const beforeVer = syncRestore.useSyncRevision.getState().statsVersion;

      // Mid-song progress does not immediately bump statsVersion or push within 1.2s
      playbackEvents.emitPlayEvent(
        "progress",
        { id: "yt2", title: "Song 2", artist: "Artist 2", duration: 240, thumb: "" },
        20,
        20,
        10_000
      );
      sync.noteLocalWrite("listening-history", sync.STATS_BACKGROUND_DEBOUNCE_MS);
      await new Promise((r) => setTimeout(r, 1200));

      expect(syncRestore.useSyncRevision.getState().statsVersion).toBe(beforeVer);
      expect(mockRtState.sentPings.some((p) => (p.msg as { payload?: { store?: string } }).payload?.store === "listening-history")).toBe(false);
    } finally {
      stopWatch();
      await sync.stopRealtimeSync();
      stats.resetStats();
    }
  }, 10_000);
});
