import * as auth from "../src/services/auth";
import * as roomsSvc from "../src/services/rooms";
import { engineBoot } from "../src/services/audio";
import * as musicSvc from "../src/services/musicService";
import { installYoutubeJsEval, resolveStream } from "../src/services/musicService";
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
      jest.useFakeTimers();
      const pending = resolveStream("vid-stall-1", true);
      // Advance past BASIC_INFO_TIMEOUT_MS (7000ms) so VISIONOS stall yields to IOS
      await jest.advanceTimersByTimeAsync(7_500);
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
});
