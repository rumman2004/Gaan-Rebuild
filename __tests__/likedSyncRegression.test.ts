/**
 * Cross-device Liked Songs sync regression tests:
 *  - Expired JWT recovery on mobile foreground / offline startup preservation
 *  - Boot noteLocalWrite preserving sync-meta and merging instead of clobbering remote likes
 *  - Stale coalesced writes discarded on pull + live useLibrary rehydration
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
      for (const k of [...mockVfs.keys()]) if (k.startsWith(this.uri)) mockVfs.delete(k);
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

const mockAuthBehavior = {
  setSessionError: null as { message: string; status?: number } | Error | null,
  setSessionExpiresAtSec: Math.floor(Date.now() / 1000) + 3600,
  refreshExpiresInSec: 3600,
  refreshCalls: 0,
};

const mockCloudState = {
  rows: [] as { store_name: string; payload: unknown; updated_at: string }[],
  upsertCalls: [] as { store_name: string; payload: unknown; updated_at: string }[],
};

jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(() => ({
    auth: {
      onAuthStateChange: jest.fn(),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
      setSession: jest.fn(async ({ access_token, refresh_token }: { access_token: string; refresh_token: string }) => {
        if (mockAuthBehavior.setSessionError instanceof Error) throw mockAuthBehavior.setSessionError;
        if (mockAuthBehavior.setSessionError) {
          return { data: { session: null }, error: mockAuthBehavior.setSessionError };
        }
        return {
          data: {
            session: {
              user: { id: USER_ID },
              access_token,
              refresh_token,
              expires_at: mockAuthBehavior.setSessionExpiresAtSec,
            },
          },
          error: null,
        };
      }),
      refreshSession: jest.fn(async () => {
        mockAuthBehavior.refreshCalls += 1;
        return {
          data: {
            session: {
              user: { id: USER_ID },
              access_token: `fresh-acc-${mockAuthBehavior.refreshCalls}`,
              refresh_token: `fresh-ref-${mockAuthBehavior.refreshCalls}`,
              expires_at: Math.floor(Date.now() / 1000) + mockAuthBehavior.refreshExpiresInSec,
            },
          },
          error: null,
        };
      }),
    },
    from: jest.fn((table: string) => {
      if (table === "user_data") {
        return {
          select: jest.fn((cols: string) => ({
            eq: jest.fn(async () => ({
              data:
                cols === "store_name,updated_at"
                  ? mockCloudState.rows.map(({ store_name, updated_at }) => ({ store_name, updated_at }))
                  : mockCloudState.rows.map((r) => ({
                      ...r,
                      payload: JSON.parse(JSON.stringify(r.payload)),
                    })),
              error: null,
            })),
          })),
          upsert: jest.fn(async (row: { store_name: string; payload: unknown; updated_at: string }) => {
            mockCloudState.upsertCalls.push(row);
            const idx = mockCloudState.rows.findIndex((r) => r.store_name === row.store_name);
            if (idx >= 0) mockCloudState.rows[idx] = row;
            else mockCloudState.rows.push(row);
            return { error: null };
          }),
        };
      }
      return {
        select: jest.fn(() => ({
          eq: jest.fn(() => ({
            maybeSingle: jest.fn(async () => ({ data: null, error: null })),
          })),
        })),
      };
    }),
  })),
}));

function resetDiskAndState(): void {
  mockVfs.clear();
  mockDirs.clear();
  mockDirs.add("file:///mock-docs/");
  mockDirs.add("file:///mock-cache/");
  mockAsync.clear();
  mockSecure.clear();
  mockAuthBehavior.setSessionError = null;
  mockAuthBehavior.setSessionExpiresAtSec = Math.floor(Date.now() / 1000) + 3600;
  mockAuthBehavior.refreshExpiresInSec = 3600;
  mockAuthBehavior.refreshCalls = 0;
  mockCloudState.rows = [];
  mockCloudState.upsertCalls = [];
}

function loadSyncStack() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const storage = require("../src/services/storage") as typeof import("../src/services/storage");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const auth = require("../src/services/auth") as typeof import("../src/services/auth");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sync = require("../src/services/sync") as typeof import("../src/services/sync");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const syncRestore = require("../src/services/syncRestore") as typeof import("../src/services/syncRestore");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const libraryMod = require("../src/store/library") as typeof import("../src/store/library");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const deletionMod = require("../src/utils/deletionSync") as typeof import("../src/utils/deletionSync");
  return { storage, auth, sync, syncRestore, libraryMod, deletionMod };
}

async function waitUntil(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Timed out waiting for async sync state");
}

describe("Cross-device Liked Songs sync regressions", () => {
  beforeEach(() => {
    jest.resetModules();
    resetDiskAndState();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test("preserves stored session on transient initAuth error and refreshes expired JWT before pulling desktop likes", async () => {
    mockSecure.set(
      "gaan_supabase_session",
      JSON.stringify({ access_token: "stale-acc", refresh_token: "valid-ref" })
    );

    const { storage, auth, sync, syncRestore, libraryMod, deletionMod } = loadSyncStack();
    await storage.writeData("profile", {
      mode: "account",
      userId: USER_ID,
      username: "rumman",
      deviceId: "dev-1",
      createdAt: 1000,
    });
    await storage.initializeOwner();

    // 1. Transient network throw at cold boot must NOT delete Supabase session secret
    mockAuthBehavior.setSessionError = new TypeError("Network request failed");
    await auth.initAuth();
    expect(mockSecure.get("gaan_supabase_session")).toBeTruthy();

    // 2. Session restored with already-expired access token -> initAuth refreshes automatically & notifies syncRestore
    mockAuthBehavior.setSessionError = null;
    mockAuthBehavior.setSessionExpiresAtSec = Math.floor(Date.now() / 1000) - 600;
    const stopRestore = syncRestore.watchSyncRestores();

    const desktopTrack1 = { id: "desk-1", title: "Desktop Liked Song", artist: "Artist", thumb: "", duration: 205 };
    const desktopDel1 = deletionMod.recordDeletionChanges(
      {},
      { liked: [desktopTrack1] },
      [{ kind: "add", group: "liked", id: "desk-1" }]
    );
    mockCloudState.rows = [
      {
        store_name: "library",
        updated_at: new Date(Date.now() + 10_000).toISOString(),
        payload: {
          version: 1,
          state: { liked: [desktopTrack1], playlists: [], history: [], deletionSync: desktopDel1 },
        },
      },
    ];

    try {
      await auth.initAuth();
      expect(mockAuthBehavior.refreshCalls).toBe(1);
      expect(auth.authenticatedUserId()).toBe(USER_ID);

      await waitUntil(() => libraryMod.useLibrary.getState().liked.some((t) => t.id === "desk-1"));
      expect(libraryMod.useLibrary.getState().liked.map((t) => t.id)).toContain("desk-1");

      // 3. Simulate waking up with an expired JWT while Desktop liked another track:
      // Reset session expires_at to the past via a second expired-return init / refresh path
      const desktopTrack2 = { id: "desk-2", title: "Second Desktop Song", artist: "Artist 2", thumb: "", duration: 220 };
      const desktopDel2 = deletionMod.recordDeletionChanges(
        { deletionSync: desktopDel1, liked: [desktopTrack1] },
        { liked: [desktopTrack2, desktopTrack1] },
        [{ kind: "add", group: "liked", id: "desk-2" }]
      );
      mockCloudState.rows = [
        {
          store_name: "library",
          updated_at: new Date(Date.now() + 30_000).toISOString(),
          payload: {
            version: 1,
            state: { liked: [desktopTrack2, desktopTrack1], playlists: [], history: [], deletionSync: desktopDel2 },
          },
        },
      ];
      // Force currentSession to look expired by setting refreshExpiresInSec < 0 during an auth refresh
      mockAuthBehavior.refreshExpiresInSec = -300;
      await auth.ensureAuthenticatedUserId();
      mockAuthBehavior.refreshExpiresInSec = 3600;

      const didSync = await sync.syncIfRemoteNewer();
      expect(didSync).toBe(true);
      await waitUntil(() => libraryMod.useLibrary.getState().liked.some((t) => t.id === "desk-2"));
      expect(libraryMod.useLibrary.getState().liked.map((t) => t.id)).toEqual(["desk-2", "desk-1"]);
    } finally {
      stopRestore();
    }
  });

  test("boot noteLocalWrite preserves sync-meta and merges newer desktop likes instead of overwriting cloud", async () => {
    jest.useFakeTimers();
    mockSecure.set(
      "gaan_supabase_session",
      JSON.stringify({ access_token: "live-acc", refresh_token: "valid-ref" })
    );

    const { storage, auth, sync, deletionMod } = loadSyncStack();
    await storage.writeData("profile", {
      mode: "account",
      userId: USER_ID,
      username: "rumman",
      deviceId: "dev-1",
      createdAt: 1000,
    });
    await storage.initializeOwner();
    await auth.initAuth();

    const baseTime = Date.now() - 60_000;
    const localTrack = { id: "mob-1", title: "Mobile Track", artist: "M", thumb: "", duration: 180 };
    const localDel = deletionMod.recordDeletionChanges(
      {},
      { liked: [localTrack] },
      [{ kind: "add", group: "liked", id: "mob-1" }]
    );
    await storage.writeData(
      "library",
      { version: 1, state: { liked: [localTrack], playlists: [], history: [], deletionSync: localDel } },
      { silent: true }
    );
    await storage.writeData(
      "sync-meta",
      { lastUserId: USER_ID, stores: { library: { syncedAt: baseTime, changedAt: baseTime, remoteUpdatedAt: baseTime } } },
      { silent: true }
    );

    const desktopTrack = { id: "desk-new", title: "Desktop New Like", artist: "D", thumb: "", duration: 240 };
    const desktopDel = deletionMod.recordDeletionChanges(
      {},
      { liked: [desktopTrack, localTrack] },
      [
        { kind: "add", group: "liked", id: "mob-1" },
        { kind: "add", group: "liked", id: "desk-new" },
      ]
    );
    mockCloudState.rows = [
      {
        store_name: "library",
        updated_at: new Date(baseTime + 30_000).toISOString(),
        payload: {
          version: 1,
          state: { liked: [desktopTrack, localTrack], playlists: [], history: [], deletionSync: desktopDel },
        },
      },
    ];

    // Mobile records a local library write right on cold start (before syncNow ran)
    sync.noteLocalWrite("library");
    const metaAfterWrite = (await storage.readData("sync-meta")) as {
      stores?: Record<string, { remoteUpdatedAt?: number }>;
    };
    expect(metaAfterWrite.stores?.library?.remoteUpdatedAt).toBe(baseTime);

    await jest.advanceTimersByTimeAsync(2_100);
    await Promise.resolve();
    await Promise.resolve();

    const saved = (await storage.readData("library")) as { state?: { liked?: { id: string }[] } };
    const likedIds = (saved.state?.liked ?? []).map((t) => t.id);
    expect(likedIds).toContain("desk-new");
    expect(likedIds).toContain("mob-1");
  });

  test("stale queued coalescedStorage write cannot overwrite restored desktop likes", async () => {
    jest.useFakeTimers();
    mockSecure.set(
      "gaan_supabase_session",
      JSON.stringify({ access_token: "live-acc", refresh_token: "valid-ref" })
    );

    const { storage, auth, sync, deletionMod } = loadSyncStack();
    await storage.writeData("profile", {
      mode: "account",
      userId: USER_ID,
      username: "rumman",
      deviceId: "dev-1",
      createdAt: 1000,
    });
    await storage.initializeOwner();
    await auth.initAuth();

    const initial = { version: 1, state: { liked: [], playlists: [], history: [] } };
    await storage.writeData("library", initial, { silent: true });
    await storage.coalescedStorage.getItem("library");

    const staleDownloadPatch = {
      version: 1,
      state: { liked: [], playlists: [], history: [], downloads: { d1: { status: "downloading" } } },
    };
    storage.coalescedStorage.setItem("library", staleDownloadPatch as never);

    const desktopTrack = { id: "desk-pull", title: "Pulled Desktop Song", artist: "A", thumb: "", duration: 195 };
    const desktopDel = deletionMod.recordDeletionChanges(
      {},
      { liked: [desktopTrack] },
      [{ kind: "add", group: "liked", id: "desk-pull" }]
    );
    mockCloudState.rows = [
      {
        store_name: "library",
        updated_at: new Date(Date.now() + 20_000).toISOString(),
        payload: { version: 1, state: { liked: [desktopTrack], playlists: [], history: [], deletionSync: desktopDel } },
      },
    ];

    await sync.restoreNow();
    await jest.advanceTimersByTimeAsync(3_000);

    const saved = (await storage.readData("library")) as { state?: { liked?: { id: string }[] } };
    expect((saved.state?.liked ?? []).map((t) => t.id)).toContain("desk-pull");
  });
});
