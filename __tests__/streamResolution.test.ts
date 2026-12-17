/**
 * Regression tests for stream resolution diagnostics, fast-path caching,
 * non-MP4 fallback, per-video retry rotation, and single in-flight session builds.
 */
import { Innertube } from "youtubei.js";
import { getPoToken } from "../src/services/poToken";
import {
  getYT,
  resetMusicSessionForTests,
  resolveStream,
  retryStream,
} from "../src/services/musicService";

jest.mock("../src/services/poToken", () => ({
  getCachedPoToken: jest.fn(() => undefined),
  getPoToken: jest.fn(async () => "po-token-secret"),
  invalidatePoToken: jest.fn(),
  registerPoBridge: jest.fn(),
}));

const mockGetBasicInfo = jest.fn();

jest.mock("youtubei.js", () => ({
  Platform: { shim: {} },
  Innertube: {
    create: jest.fn(async () => ({
      session: {
        context: { client: { visitorData: "visitor-1", gl: "US", hl: "en" } },
      },
      getBasicInfo: (...args: unknown[]) => mockGetBasicInfo(...args),
    })),
  },
}));

function makeBody(bytes: number[]) {
  let readCount = 0;
  return {
    getReader: () => ({
      read: jest.fn(async () => {
        readCount += 1;
        if (readCount === 1) return { done: true, value: new Uint8Array(bytes) };
        return { done: true, value: undefined };
      }),
      cancel: jest.fn(async () => undefined),
    }),
  };
}

describe("stream resolution diagnostics and session sharing", () => {
  let prevFetchDesc: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    resetMusicSessionForTests();
    prevFetchDesc = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  });

  afterEach(() => {
    resetMusicSessionForTests();
    if (prevFetchDesc) {
      Object.defineProperty(globalThis, "fetch", prevFetchDesc);
    }
    jest.restoreAllMocks();
  });

  function setFetchMock(fn: jest.Mock) {
    Object.defineProperty(globalThis, "fetch", {
      value: fn,
      configurable: true,
      writable: true,
    });
    return fn;
  }

  test("preserves ordered client failures in logs/errors, keeps Piped as an appended note, and redacts URLs/keys", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(console, "log").mockImplementation(() => undefined);

    mockGetBasicInfo.mockImplementation(async (_id: string, opts: { client?: string }) => {
      switch (opts?.client) {
        case "VISIONOS":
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
                  url: "https://secret-cdn.example.com/videoplayback?expire=9999999999&key=AIzaSySecretKey1234567890&sig=topSecretSig",
                  decipher: async () =>
                    "https://secret-cdn.example.com/videoplayback?expire=9999999999&key=AIzaSySecretKey1234567890&sig=topSecretSig",
                },
              ],
            },
          };
        case "IOS":
          throw new Error(
            "Request to https://www.youtube.com/youtubei/v1/player?key=AIzaSySecretKey1234567890 failed with status code 502"
          );
        case "ANDROID_VR":
          return {
            playability_status: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you're not a bot" },
            streaming_data: { adaptive_formats: [] },
          };
        case "TV":
          return {
            playability_status: { status: "UNPLAYABLE", reason: "Video unavailable" },
            streaming_data: { adaptive_formats: [] },
          };
        default:
          return {
            playability_status: { status: "OK" },
            streaming_data: { adaptive_formats: [] },
          };
      }
    });

    setFetchMock(
      jest.fn(async (url: string) => {
        if (url.includes("secret-cdn.example.com")) {
          return { status: 403, ok: false, body: null };
        }
        return { status: 503, ok: false, body: null };
      })
    );

    let thrown: Error | null = null;
    try {
      await resolveStream("vid_fail_01", false);
    } catch (e) {
      thrown = e as Error;
    }

    expect(thrown).not.toBeNull();
    const msg = thrown!.message;
    expect(msg).toMatch(/^Stream resolution failed:/);
    // Informative YT client error leads, with Piped failure appended as a note rather than overwriting.
    expect(msg).toMatch(/(VISIONOS|IOS|ANDROID_VR)/);
    expect(msg).toContain("(Piped:");
    expect(msg).not.toMatch(/^Stream resolution failed: No Piped mirror/);
    expect(msg).not.toContain("topSecretSig");
    expect(msg).not.toContain("AIzaSySecretKey1234567890");
    expect(msg).not.toContain("https://secret-cdn.example.com/videoplayback");

    const summaryLog = warnSpy.mock.calls.find(
      (c) => typeof c[0] === "string" && c[0].includes("resolveStream(vid_fail_01) failed:")
    )?.[0] as string;
    expect(summaryLog).toBeDefined();
    expect(summaryLog).toContain("VISIONOS:");
    expect(summaryLog).toContain("IOS:");
    expect(summaryLog).toContain("ANDROID_VR:");
    expect(summaryLog).toContain("Piped:");
    expect(summaryLog).not.toContain("topSecretSig");
    expect(summaryLog).not.toContain("AIzaSySecretKey1234567890");
    expect(summaryLog).not.toContain("https://");
  });

  test("cold-start fast path caches resolution without building heavy player session and allows non-MP4 fallback", async () => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    mockGetBasicInfo.mockResolvedValue({
      playability_status: { status: "OK" },
      streaming_data: {
        adaptive_formats: [
          {
            itag: 140,
            has_audio: true,
            has_video: false,
            mime_type: 'audio/mp4; codecs="mp4a.40.2"',
            bitrate: 128000,
            url: "https://cdn.example.com/rejected-mp4.m4a?expire=9999999999",
            decipher: async () => "https://cdn.example.com/rejected-mp4.m4a?expire=9999999999",
          },
          {
            itag: 251,
            has_audio: true,
            has_video: false,
            mime_type: 'audio/webm; codecs="opus"',
            bitrate: 128000,
            url: "https://cdn.example.com/playable-opus.webm?expire=9999999999",
            decipher: async () => "https://cdn.example.com/playable-opus.webm?expire=9999999999",
          },
        ],
        hls_manifest_url: "https://cdn.example.com/playlist.m3u8",
      },
    });

    setFetchMock(
      jest.fn(async (url: string) => {
        if (url.includes("rejected-mp4")) return { status: 403, ok: false, body: null };
        if (url.includes("playable-opus")) return { status: 206, ok: true, body: makeBody([1, 2, 3]) };
        return { status: 404, ok: false, body: null };
      })
    );

    // Even when mp4Only=true (e.g. HLS fallback), if MP4 probe gets 403 it falls back to Opus/WebM on the same client.
    const first = await resolveStream("vid_opus_fb", false, undefined, true);
    expect(first.mime).toContain("webm");
    expect(first.itag).toBe(251);

    // Repeat call with same parameters uses resolveCache instead of re-querying InnerTube.
    const callsAfterFirst = mockGetBasicInfo.mock.calls.length;
    const second = await resolveStream("vid_opus_fb", false, undefined, true);
    expect(second).toEqual(first);
    expect(mockGetBasicInfo).toHaveBeenCalledTimes(callsAfterFirst);

    // Fast path used only `retrieve_player: false` browse session — heavy player build was never started.
    const createCalls = (Innertube.create as jest.Mock).mock.calls.map((c) => c[0]?.retrieve_player);
    expect(createCalls).toEqual([false]);
  });

  test("shares a single in-flight heavy session build across concurrent callers instead of launching parallel builds", async () => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    let poCalled!: () => void;
    const poReady = new Promise<void>((resolve) => {
      poCalled = resolve;
    });
    let releasePoToken!: (tok: string) => void;
    (getPoToken as jest.Mock).mockImplementationOnce(() => {
      poCalled();
      return new Promise<string>((resolve) => {
        releasePoToken = resolve;
      });
    });

    const p1 = getYT();
    const p2 = getYT();
    expect(p1).toBe(p2);

    await poReady;
    releasePoToken("shared-po-tok");

    const [yt1, yt2] = await Promise.all([p1, p2]);
    expect(yt1).toBe(yt2);

    const playerBuilds = (Innertube.create as jest.Mock).mock.calls.filter(
      (c) => c[0]?.retrieve_player === true
    );
    expect(playerBuilds).toHaveLength(1);
    expect(getPoToken).toHaveBeenCalledTimes(1);
  });

  test("retryStream rotates only the failing track without degrading concurrent tracks", async () => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);

    const seenClientsByVideo = new Map<string, string[]>();
    mockGetBasicInfo.mockImplementation(async (videoId: string, opts: { client?: string }) => {
      const list = seenClientsByVideo.get(videoId) ?? [];
      list.push(String(opts?.client ?? "?"));
      seenClientsByVideo.set(videoId, list);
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
              url: `https://cdn.example.com/${videoId}-${opts?.client}.m4a?expire=9999999999`,
              decipher: async () => `https://cdn.example.com/${videoId}-${opts?.client}.m4a?expire=9999999999`,
            },
          ],
        },
      };
    });

    setFetchMock(
      jest.fn(async () => ({ status: 206, ok: true, body: makeBody([7, 8, 9]) }))
    );

    // Build session so refresh=true path uses per-video retryClientIdxByVideo directly.
    await getYT();

    retryStream("track_A_1");
    await resolveStream("track_A_1", true);
    await resolveStream("track_B_1", true);

    expect(seenClientsByVideo.get("track_A_1")?.[0]).toBe("IOS");
    expect(seenClientsByVideo.get("track_B_1")?.[0]).toBe("VISIONOS");
  });
});
