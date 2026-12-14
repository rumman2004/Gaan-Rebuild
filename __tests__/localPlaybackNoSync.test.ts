import * as auth from "../src/services/auth";
import * as roomsSvc from "../src/services/rooms";
import * as persist from "../src/services/storage";
import * as cloudSync from "../src/services/sync";
import { engineBoot } from "../src/services/audio";
import * as musicSvc from "../src/services/musicService";
import * as audioBridge from "../src/services/audioBridge";
import { getHome, installYoutubeJsEval, resetMusicSessionForTests, resolveStream } from "../src/services/musicService";
import * as poTokenSvc from "../src/services/poToken";
import { Innertube, Platform as YtPlatform } from "youtubei.js";
import {
  classifyPlayOutcome,
  createClientEventId,
  emitPlayOutcome,
  onPlayOutcome,
  resetPlayOutcomeDedupeForTests,
} from "../src/services/playbackEvents";
import { usePlayer } from "../src/store/player";
import { inRoom, stopHere, stoppingHere, useRoom } from "../src/store/room";

describe("independent per-device playback (no playback sync)", () => {
  beforeEach(() => {
    resetPlayOutcomeDedupeForTests();
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      position: 0,
      duration: 0,
      buffering: false,
      error: null,
    });
    useRoom.setState({ view: { state: null, me: null, offsetMs: 0 }, busy: false });
  });

  test("never calls playback_request or playback: channels on startup or local playback", () => {
    const rpcSpy = jest.fn(async () => ({ data: null, error: null }));
    const channelSpy = jest.fn(() => ({
      on: jest.fn().mockReturnThis(),
      subscribe: jest.fn().mockReturnThis(),
    }));
    const clientSpy = { rpc: rpcSpy, channel: channelSpy };
    const getClientSpy = jest.spyOn(auth, "getSupabaseClient").mockReturnValue(clientSpy as never);

    try {
      engineBoot();
      usePlayer.getState().playQueue(
        [{ id: "t1", title: "Local Track", artist: "Artist", duration: 180, thumb: "" }],
        0
      );
      usePlayer.getState().setPlaying(false);

      expect(rpcSpy).not.toHaveBeenCalled();
      expect(channelSpy).not.toHaveBeenCalled();
    } finally {
      getClientSpy.mockRestore();
    }
  });

  test("plays and advances queue locally in guest/offline mode with no account or network required", () => {
    const track1 = { id: "mob-1", title: "Song One", artist: "Artist", duration: 200, thumb: "" };
    const track2 = { id: "mob-2", title: "Song Two", artist: "Artist", duration: 180, thumb: "" };

    usePlayer.getState().playQueue([track1, track2], 0);
    expect(usePlayer.getState().playing).toBe(true);
    expect(usePlayer.getState().queue[usePlayer.getState().index]?.id).toBe("mob-1");

    usePlayer.getState().setPlaying(false);
    expect(usePlayer.getState().playing).toBe(false);

    usePlayer.getState().next(true);
    expect(usePlayer.getState().queue[usePlayer.getState().index]?.id).toBe("mob-2");
    expect(usePlayer.getState().playing).toBe(true);
  });

  test("logs recommendation play outcomes on any device with <5s ignored, <30s skipped_early, >=80% completed, and clientEventId idempotency", () => {
    expect(classifyPlayOutcome(4.99, 200)).toBeNull();
    expect(classifyPlayOutcome(15, 200)).toBe("skipped_early");
    expect(classifyPlayOutcome(50, 200)).toBeNull();
    expect(classifyPlayOutcome(160, 200)).toBe("completed");
    expect(classifyPlayOutcome(16, 20)).toBe("completed");

    const received: string[] = [];
    const off = onPlayOutcome((ev) => received.push(`${ev.trackId}:${ev.outcome}:${ev.clientEventId}`));
    try {
      const id1 = createClientEventId();
      const id2 = createClientEventId();
      expect(id1).not.toBe(id2);

      const t1 = { id: "trk-1", title: "One", artist: "A", duration: 100, thumb: "" };
      const t2 = { id: "trk-2", title: "Two", artist: "B", duration: 120, thumb: "" };

      expect(emitPlayOutcome(t1, 3, "short-id")).toBeNull();
      const ev1 = emitPlayOutcome(t1, 82, id1);
      expect(ev1?.outcome).toBe("completed");
      // Duplicate event ID is ignored idempotently
      expect(emitPlayOutcome(t1, 82, id1)).toBeNull();

      // Independent stream on another track
      const ev2 = emitPlayOutcome(t2, 12, id2);
      expect(ev2?.outcome).toBe("skipped_early");
      expect(received).toHaveLength(2);
    } finally {
      off();
    }
  });

  test("Rooms service and store remain intact after sync removal", () => {
    expect(typeof roomsSvc.createRoom).toBe("function");
    expect(typeof roomsSvc.joinRoom).toBe("function");
    expect(inRoom()).toBe(false);

    useRoom.setState({
      view: {
        state: {
          id: "r1",
          code: "ABC234",
          hostId: "u1",
          hostOnly: false,
          track: null,
          positionMs: 0,
          anchorMs: 0,
          playing: false,
          queue: [],
          activity: [],
          seq: 1,
          members: [{ userId: "u1", name: "Alice", lastSeenMs: 1000 }],
        },
        me: "u1",
        offsetMs: 0,
      },
      busy: false,
    });
    expect(inRoom()).toBe(true);
    let stoppedReason: unknown = null;
    stopHere({ until: "play" }, () => {
      stoppedReason = stoppingHere();
    });
    expect(stoppedReason).toEqual({ until: "play" });
  });

  test("installs youtubei.js Platform.shim.eval for deciphering YouTube stream signatures and nsig on React Native", async () => {
    installYoutubeJsEval();
    const evalFn = YtPlatform.shim?.eval;
    expect(typeof evalFn).toBe("function");

    const out = await evalFn!(
      {
        output: `
          exportedVars.nsigFunction = function(n, sig) { return { n: n + "_dec", sig: sig + "_sig" }; };
          return exportedVars.nsigFunction("abc", "xyz");
        `,
        exported: ["nsigFunction"],
        exportedRawValues: {},
      },
      { n: "abc", sig: "xyz" }
    );
    expect(out).toEqual({ n: "abc_dec", sig: "xyz_sig" });
  });

  test("resolveStream falls back cleanly when player init fails and a client hangs", async () => {
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const poSpy = jest.spyOn(poTokenSvc, "getPoToken").mockRejectedValue(new Error("no webview in test"));
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);

    const mockBasicInfo = jest.fn(async (_id: string, opts: { client?: string }) => {
      if (opts?.client === "VISIONOS") {
        // Simulate stalled client that never settles
        return new Promise(() => undefined);
      }
      return {
        playability_status: { status: "OK" },
        streaming_data: {
          adaptive_formats: [
            {
              itag: 140,
              has_audio: true,
              has_video: false,
              bitrate: 128000,
              mime_type: 'audio/mp4; codecs="mp4a.40.2"',
              url: "https://cdn.example.com/audio.m4a",
            },
          ],
        },
      };
    });

    const createSpy = jest.spyOn(Innertube, "create").mockImplementation((async (opts?: { retrieve_player?: boolean }) => {
      if (opts?.retrieve_player) {
        throw new Error("player JS init failed");
      }
      return {
        session: { context: { client: { visitorData: "vd-test", gl: "IN", hl: "en" } } },
        getBasicInfo: mockBasicInfo,
      };
    }) as never);

    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 206,
      arrayBuffer: async () => new ArrayBuffer(32),
    }));
    Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: fetchMock });

    try {
      resetMusicSessionForTests();
      jest.useFakeTimers();
      const pending = resolveStream("vid-stall-1", true);
      // Advance past BASIC_INFO_TIMEOUT_MS (6000ms) so VISIONOS stall yields to IOS
      await jest.advanceTimersByTimeAsync(6_500);
      const stream = await pending;
      expect(stream.url).toBe("https://cdn.example.com/audio.m4a");
      expect(mockBasicInfo).toHaveBeenCalledWith("vid-stall-1", expect.objectContaining({ client: "VISIONOS" }));
      expect(mockBasicInfo).toHaveBeenCalledWith("vid-stall-1", expect.objectContaining({ client: "IOS" }));
    } finally {
      jest.useRealTimers();
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
      createSpy.mockRestore();
      poSpy.mockRestore();
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  test("audio engine clears buffering when stream resolution fails instead of staying stuck loading", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const resolveSpy = jest
      .spyOn(musicSvc, "resolveStream")
      .mockRejectedValue(new Error("Stream resolution failed: Offline"));
    try {
      engineBoot();
      usePlayer.getState().playQueue(
        [{ id: "vid-fail-1", title: "Offline Track", artist: "Artist", duration: 180, thumb: "" }],
        0
      );
      expect(usePlayer.getState().buffering).toBe(true);

      await new Promise((r) => setTimeout(r, 20));
      expect(usePlayer.getState().buffering).toBe(false);
      expect(resolveSpy).toHaveBeenCalledTimes(1);
    } finally {
      resolveSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  test("stale stream and native loads cannot clear buffering for a newer local track", async () => {
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((r) => (resolve = r));
      return { promise, resolve };
    };
    const flush = async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
    };

    const resolutions = new Map([
      ["stream-a", deferred<{ url: string; lufs: null }>()],
      ["stream-b", deferred<{ url: string; lufs: null }>()],
    ]);
    const nativeLoads: { uri: string; pending: ReturnType<typeof deferred<void>> }[] = [];
    const resolveSpy = jest.spyOn(musicSvc, "resolveStream").mockImplementation((id) => {
      return resolutions.get(id)!.promise as never;
    });
    const pauseSpy = jest.spyOn(audioBridge, "pauseNativeDeck").mockResolvedValue();
    const nativeSpy = jest.spyOn(audioBridge, "loadNativeDeck").mockImplementation(async (_deck, uri) => {
      const pending = deferred<void>();
      nativeLoads.push({ uri, pending });
      await pending.promise;
    });

    try {
      engineBoot();
      usePlayer.getState().playQueue(
        [
          { id: "stream-a", title: "Stream A", artist: "Artist", duration: 180, thumb: "" },
          { id: "stream-b", title: "Stream B", artist: "Artist", duration: 180, thumb: "" },
          { id: "local-c", title: "Local C", artist: "Artist", duration: 180, thumb: "", localPath: "file:///local-c.m4a" },
        ],
        0
      );
      usePlayer.setState({ position: 180, buffered: 180 });
      usePlayer.getState().next(true);
      expect(usePlayer.getState().buffering).toBe(true);
      expect(usePlayer.getState().position).toBe(0);
      expect(usePlayer.getState().buffered).toBe(0);
      expect(pauseSpy).toHaveBeenCalledWith("A");

      resolutions.get("stream-a")!.resolve({ url: "https://audio/stream-a", lufs: null });
      await flush();
      expect(nativeSpy).not.toHaveBeenCalled();

      resolutions.get("stream-b")!.resolve({ url: "https://audio/stream-b", lufs: null });
      await flush();
      expect(nativeLoads.map((load) => load.uri)).toContain("https://audio/stream-b");

      usePlayer.getState().next(true);
      await flush();
      const streamLoad = nativeLoads.find((load) => load.uri === "https://audio/stream-b");
      const localLoad = nativeLoads.find((load) => load.uri === "file:///local-c.m4a");
      expect(streamLoad).toBeDefined();
      expect(localLoad).toBeDefined();

      streamLoad!.pending.resolve();
      await flush();
      expect(usePlayer.getState().buffering).toBe(true);

      localLoad!.pending.resolve();
      await flush();
      expect(usePlayer.getState().buffering).toBe(false);
      expect(usePlayer.getState().queue[usePlayer.getState().index]?.id).toBe("local-c");
    } finally {
      nativeSpy.mockRestore();
      pauseSpy.mockRestore();
      resolveSpy.mockRestore();
    }
  });

  test("getHome uses fast browse session without waiting for PO token or player decipherer", async () => {
    const poSpy = jest.spyOn(poTokenSvc, "getPoToken").mockImplementation(() => {
      throw new Error("should not run getPoToken for browse");
    });
    const getHomeFeedMock = jest.fn(async () => ({
      sections: [
        {
          header: { title: "Quick picks" },
          contents: [
            { videoId: "trk-a", title: "Alpha", artists: [{ name: "Artist A" }] },
            { videoId: "trk-b", title: "Beta", artists: [{ name: "Artist B" }] },
            { videoId: "trk-c", title: "Gamma", artists: [{ name: "Artist C" }] },
          ],
        },
      ],
      has_continuation: false,
    }));
    const createSpy = jest.spyOn(Innertube, "create").mockImplementation((async (opts?: { retrieve_player?: boolean }) => {
      if (opts?.retrieve_player) throw new Error("should not init player JS for browse");
      return {
        session: { context: { client: { visitorData: "vd-fast", gl: "IN", hl: "en" } } },
        music: { getHomeFeed: getHomeFeedMock },
      };
    }) as never);

    try {
      resetMusicSessionForTests();
      const shelves = await getHome();
      expect(poSpy).not.toHaveBeenCalled();
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ retrieve_player: false }));
      expect(shelves.length).toBeGreaterThanOrEqual(0);
      expect(getHomeFeedMock).toHaveBeenCalledTimes(1);
    } finally {
      resetMusicSessionForTests();
      createSpy.mockRestore();
      poSpy.mockRestore();
    }
  });

  test("syncIfRemoteNewer pulls newer cloud liked songs without re-marking local writes dirty", async () => {
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const remoteLibrary = {
      version: 1,
      state: {
        liked: [{ id: "liked-remote-1", title: "Remote Like", artist: "Artist", thumb: "", duration: 210 }],
        playlists: [],
        folders: [],
        followedArtists: [],
        history: [],
        pinnedSingles: { liked: true, spotify: true, replay: true, downloads: false, local: false, v2: true },
        libraryOrder: [],
      },
    };
    const sbSelect = jest.fn((cols: string) => ({
      eq: jest.fn(async () => ({
        data:
          cols === "store_name,updated_at"
            ? [{ store_name: "library", updated_at: futureIso }]
            : [{ store_name: "library", payload: remoteLibrary, updated_at: futureIso }],
        error: null,
      })),
    }));
    const upsertSpy = jest.fn(async () => ({ error: null }));
    const sbClient = { from: jest.fn(() => ({ select: sbSelect, upsert: upsertSpy })) };
    const authUserSpy = jest.spyOn(auth, "authenticatedUserId").mockReturnValue("11111111-1111-4111-8111-111111111111");
    const sbSpy = jest.spyOn(auth, "getSupabaseClient").mockReturnValue(sbClient as never);
    const writtenSpy = jest.fn();
    const offWritten = persist.onStoreWritten(writtenSpy);

    try {
      await persist.writeData("library", null, { silent: true });
      cloudSync.resetSyncState("11111111-1111-4111-8111-111111111111");
      await persist.drainWrites();
      const didSync = await cloudSync.syncIfRemoteNewer();
      expect(didSync).toBe(true);
      const saved = (await persist.readData("library")) as { state?: { liked?: { id: string }[] } } | null;
      expect(saved?.state?.liked?.some((t) => t.id === "liked-remote-1")).toBe(true);
      expect(writtenSpy).not.toHaveBeenCalledWith("library");
    } finally {
      offWritten();
      sbSpy.mockRestore();
      authUserSpy.mockRestore();
      await persist.writeData("library", null, { silent: true });
    }
  });

  test("getPoToken uses lightweight att/get challenge first instead of fetching homepage HTML", async () => {
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    poTokenSvc.invalidatePoToken();
    poTokenSvc.registerPoBridge({
      runSnapshot: jest.fn(async () => "bg-snap-1"),
      runMint: jest.fn(async () => "webpo-token-1"),
    });
    const urls: string[] = [];
    const fetchMock = jest.fn(async (url: string) => {
      urls.push(String(url));
      if (String(url).includes("/att/get")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            bgChallenge: {
              program: "prog",
              globalName: "bg",
              interpreterJavascript: { privateDoNotAccessOrElseSafeScriptWrappedValue: "window.bg={}" },
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(["ok", "integrity-token-value-at-least-40-characters-long"]),
      };
    });
    Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: fetchMock });

    try {
      const token = await poTokenSvc.getPoToken("visitor-fast-1");
      expect(token).toBe("webpo-token-1");
      expect(urls.some((u) => u.includes("/att/get"))).toBe(true);
      expect(urls.some((u) => u === "https://www.youtube.com")).toBe(false);
    } finally {
      poTokenSvc.registerPoBridge(null);
      poTokenSvc.invalidatePoToken();
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
    }
  });

  test("resolveStream tries fallback clients even when session setup took > 39s", async () => {
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const poSpy = jest.spyOn(poTokenSvc, "getPoToken").mockImplementation(
      () => new Promise<string>((resolve) => setTimeout(() => resolve("po-late"), 14_000))
    );
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const tried: string[] = [];

    const mockBasicInfo = jest.fn(async (_id: string, opts: { client?: string }) => {
      tried.push(String(opts?.client));
      if (opts?.client === "VISIONOS" || opts?.client === "IOS") {
        throw new Error(`${opts.client} timed out`);
      }
      return {
        playability_status: { status: "OK" },
        streaming_data: {
          adaptive_formats: [
            {
              itag: 140,
              has_audio: true,
              has_video: false,
              bitrate: 128000,
              mime_type: 'audio/mp4; codecs="mp4a.40.2"',
              url: "https://cdn.example.com/fallback-after-slow-init.m4a",
            },
          ],
        },
      };
    });

    const createSpy = jest.spyOn(Innertube, "create").mockImplementation((async (opts?: { retrieve_player?: boolean }) => {
      await new Promise((r) => setTimeout(r, opts?.retrieve_player ? 14_000 : 11_000));
      return {
        session: { context: { client: { visitorData: "vd-slow", gl: "IN", hl: "en" } } },
        getBasicInfo: mockBasicInfo,
      };
    }) as never);

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: jest.fn(async () => ({
        ok: true,
        status: 206,
        arrayBuffer: async () => new ArrayBuffer(32),
      })),
    });

    try {
      resetMusicSessionForTests();
      jest.useFakeTimers();
      const pending = resolveStream("vid-slow-init-1", true);
      await jest.advanceTimersByTimeAsync(45_000);
      const stream = await pending;
      expect(stream.url).toBe("https://cdn.example.com/fallback-after-slow-init.m4a");
      expect(tried).toContain("ANDROID_VR");
      expect(tried.length).toBeGreaterThanOrEqual(2);
    } finally {
      jest.useRealTimers();
      resetMusicSessionForTests();
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
      createSpy.mockRestore();
      poSpy.mockRestore();
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it("fast-path resolves plain clients on cold start without blocking on PO token or player JS and probes open range", async () => {
    resetMusicSessionForTests();
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    let releasePo!: (v: string) => void;
    let releasePlayer!: (v: never) => void;
    const poSpy = jest.spyOn(poTokenSvc, "getPoToken").mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          releasePo = resolve;
        })
    );
    const cachedPoSpy = jest.spyOn(poTokenSvc, "getCachedPoToken").mockReturnValue(undefined);

    const tried: string[] = [];
    const browseClient = {
      session: { context: { client: { visitorData: "vd-browse-fast", gl: "IN", hl: "en" } } },
      getBasicInfo: jest.fn(async (_id: string, opts?: { client?: string }) => {
        const client = opts?.client ?? "";
        tried.push(client);
        if (client === "IOS") {
          return {
            playability_status: { status: "OK" },
            streaming_data: {
              adaptive_formats: [
                {
                  itag: 140,
                  has_audio: true,
                  has_video: false,
                  mime_type: 'audio/mp4; codecs="mp4a.40.2"',
                  bitrate: 128000,
                  approx_duration_ms: "180000",
                  url: "https://cdn.example.com/ios-fast.m4a",
                },
              ],
            },
          };
        }
        throw new Error(`stream rejected for client ${client}`);
      }),
    };

    const createSpy = jest.spyOn(Innertube, "create").mockImplementation((async (opts?: { retrieve_player?: boolean }) => {
      if (opts?.retrieve_player === false) {
        return browseClient as never;
      }
      return new Promise<never>((resolve) => {
        releasePlayer = resolve;
      });
    }) as never);

    const probeHeaders: Record<string, string>[] = [];
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: jest.fn(async (_url: string, init?: { headers?: Record<string, string> }) => {
        probeHeaders.push(init?.headers ?? {});
        return {
          ok: true,
          status: 206,
          body: {
            getReader: () => ({
              read: async () => ({ done: false, value: new Uint8Array([1, 2, 3, 4]) }),
              cancel: async () => {},
            }),
          },
          arrayBuffer: async () => new ArrayBuffer(32),
        };
      }),
    });

    try {
      const stream = await resolveStream("vid-fast-cold", false);
      expect(stream.url).toBe("https://cdn.example.com/ios-fast.m4a");
      expect(tried).toEqual(["VISIONOS", "IOS"]);
      expect(probeHeaders.length).toBeGreaterThanOrEqual(1);
      expect(probeHeaders[0].Range).toBe("bytes=0-");
      expect(probeHeaders[0]["User-Agent"]).toContain("com.google.ios.youtube/");
      expect(stream.headers?.["User-Agent"]).toContain("com.google.ios.youtube/");
    } finally {
      releasePo?.("");
      releasePlayer?.(browseClient as never);
      resetMusicSessionForTests();
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
      createSpy.mockRestore();
      poSpy.mockRestore();
      cachedPoSpy.mockRestore();
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it("forwards resolved stream headers to loadNativeDeck when starting playback", async () => {
    const expectedHeaders = {
      "User-Agent":
        "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
      Origin: "https://www.youtube.com",
      Referer: "https://www.youtube.com/",
    };
    const resolveSpy = jest.spyOn(musicSvc, "resolveStream").mockResolvedValue({
      url: "https://cdn.example.com/vr-stream.m4a",
      mime: "audio/mp4",
      lufs: null,
      headers: expectedHeaders,
    });
    const loadSpy = jest.spyOn(audioBridge, "loadNativeDeck").mockResolvedValue(undefined);
    const playSpy = jest.spyOn(audioBridge, "playNativeDeck").mockResolvedValue(undefined);
    const volSpy = jest.spyOn(audioBridge, "setNativeDeckVolume").mockResolvedValue(undefined);
    const nowPlayingSpy = jest.spyOn(audioBridge, "updateNativeNowPlaying").mockResolvedValue(undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      engineBoot();
      usePlayer.getState().playTrack({
        id: "vid-hdr-1",
        title: "Header Track",
        artist: "Test Artist",
        duration: 210,
        thumb: "",
      });

      for (let i = 0; i < 20 && loadSpy.mock.calls.length === 0; i++) {
        await Promise.resolve();
      }

      expect(resolveSpy).toHaveBeenCalledWith("vid-hdr-1", false, expect.any(Number));
      expect(loadSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^(A|B)$/),
        "https://cdn.example.com/vr-stream.m4a",
        expectedHeaders,
        0
      );
    } finally {
      usePlayer.setState({ queue: [], index: 0, playing: false, buffering: false, error: null });
      resolveSpy.mockRestore();
      loadSpy.mockRestore();
      playSpy.mockRestore();
      volSpy.mockRestore();
      nowPlayingSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("eval shim handles scripts declaring const exportedVars without SyntaxError", async () => {
    installYoutubeJsEval();
    const evalFn = YtPlatform.shim.eval;
    expect(typeof evalFn).toBe("function");
    const result = await evalFn(
      {
        output: "const exportedVars = { sig: 'ok', n: 'ok2' }; return { sig: exportedVars.sig, n: exportedVars.n };",
        exported: [],
      },
      {}
    );
    expect(result).toEqual({ sig: "ok", n: "ok2" });
  });

  it("keeps non-refresh tracks on VISIONOS after retryStream and falls back to HLS only when not mp4Only", async () => {
    resetMusicSessionForTests();
    const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    const poSpy = jest.spyOn(poTokenSvc, "getPoToken").mockResolvedValue("po-hls");
    const cachedPoSpy = jest.spyOn(poTokenSvc, "getCachedPoToken").mockReturnValue(undefined);

    const calls: { id: string; client: string }[] = [];
    const mockClient = {
      session: { context: { client: { visitorData: "vd-hls", gl: "US", hl: "en" } } },
      getBasicInfo: jest.fn(async (id: string, opts?: { client?: string }) => {
        const client = opts?.client ?? "";
        calls.push({ id, client });
        if (id === "vid-hls-1" && client === "VISIONOS") {
          return {
            playability_status: { status: "OK" },
            streaming_data: {
              hls_manifest_url: "https://cdn.example.com/hls/master.m3u8",
              adaptive_formats: [
                {
                  itag: 140,
                  has_audio: true,
                  has_video: false,
                  mime_type: 'audio/mp4; codecs="mp4a.40.2"',
                  bitrate: 128000,
                  url: "https://cdn.example.com/rejected.m4a",
                },
              ],
            },
          };
        }
        return {
          playability_status: { status: "OK" },
          streaming_data: {
            adaptive_formats: [
              {
                itag: 140,
                has_audio: true,
                has_video: false,
                mime_type: 'audio/mp4; codecs="mp4a.40.2"',
                bitrate: 128000,
                url: `https://cdn.example.com/${client}.m4a`,
              },
            ],
          },
        };
      }),
    };
    const createSpy = jest.spyOn(Innertube, "create").mockResolvedValue(mockClient as never);

    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: jest.fn(async (url: string) => {
        if (url.includes("rejected.m4a")) return { ok: false, status: 403 };
        return {
          ok: true,
          status: 206,
          body: {
            getReader: () => ({
              read: async () => ({ done: false, value: new Uint8Array([1, 2, 3]) }),
              cancel: async () => {},
            }),
          },
          arrayBuffer: async () => new ArrayBuffer(16),
        };
      }),
    });

    try {
      const hlsStream = await resolveStream("vid-hls-1", false, 256, false);
      expect(hlsStream.url).toBe("https://cdn.example.com/hls/master.m3u8");
      expect(hlsStream.mime).toBe("application/x-mpegURL");

      // Explicit retry rotates refresh=true away from VISIONOS, while next normal track stays on VISIONOS
      musicSvc.retryStream("vid-retry-1");
      const retried = await resolveStream("vid-retry-1", true);
      expect(retried.url).toBe("https://cdn.example.com/IOS.m4a");

      const nextNormal = await resolveStream("vid-normal-2", false);
      expect(nextNormal.url).toBe("https://cdn.example.com/VISIONOS.m4a");
      expect(calls.some((c) => c.id === "vid-normal-2" && c.client === "VISIONOS")).toBe(true);
    } finally {
      resetMusicSessionForTests();
      if (fetchDescriptor) Object.defineProperty(globalThis, "fetch", fetchDescriptor);
      else Reflect.deleteProperty(globalThis, "fetch");
      createSpy.mockRestore();
      poSpy.mockRestore();
      cachedPoSpy.mockRestore();
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });
});
