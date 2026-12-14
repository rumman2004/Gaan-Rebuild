import { Innertube } from "youtubei.js";
import { analyzeTrackNative } from "../src/services/audioBridge";
import { resolveStream } from "../src/services/musicService";
import { useLibrary } from "../src/store/library";
import { analyseTrack } from "../src/utils/analysis";

jest.mock("../src/services/audioBridge", () => {
  const actual = jest.requireActual("../src/services/audioBridge");
  return {
    ...actual,
    analyzeTrackNative: jest.fn(async () => ({
      head: 0.2,
      tail: 0.4,
      lufs: -12,
      onset: 0.5,
      intro: { bpm: 120, at: 0.5 },
      outro: { bpm: 120, at: 170 },
    })),
  };
});

jest.mock("../src/services/poToken", () => ({
  getPoToken: jest.fn(async () => "po-test"),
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

describe("stream probe and track analysis hardening", () => {
  let prevFetchDesc: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    useLibrary.setState({ downloads: {} });
    prevFetchDesc = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  });

  afterEach(() => {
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

  test("analyseTrack skips remote HTTP streams and analyzes downloaded/local tracks natively", async () => {
    expect(Innertube).toBeDefined();
    const remoteRes = await analyseTrack({ id: "remote-vid-1", duration: 180 });
    expect(remoteRes).toBeNull();
    expect(analyzeTrackNative).not.toHaveBeenCalled();

    useLibrary.setState({
      downloads: {
        "dl-vid-1": {
          track: { id: "dl-vid-1", title: "Saved", artist: "Artist", thumb: "", duration: 180 },
          path: "file:///music/dl-vid-1.m4a",
          status: "done",
          progress: 1,
          downloaded: 1024,
          total: 1024,
        },
      },
    });
    const dlRes = await analyseTrack({ id: "dl-vid-1", duration: 180 });
    expect(dlRes).not.toBeNull();
    expect(analyzeTrackNative).toHaveBeenCalledWith("file:///music/dl-vid-1.m4a", {}, 180);

    (analyzeTrackNative as jest.Mock).mockClear();
    const localRes = await analyseTrack({
      id: "local:abc",
      localPath: "file:///storage/abc.mp3",
      duration: 200,
    });
    expect(localRes).not.toBeNull();
    expect(analyzeTrackNative).toHaveBeenCalledWith("file:///storage/abc.mp3", {}, 200);
  });

  test("probeUrl accepts streams whose first reader.read() chunk is empty before bytes arrive", async () => {
    mockGetBasicInfo.mockResolvedValue({
      playability_status: { status: "OK" },
      streaming_data: {
        adaptive_formats: [
          {
            itag: 251,
            has_audio: true,
            has_video: false,
            mime_type: 'audio/webm; codecs="opus"',
            bitrate: 128000,
            average_bitrate: 128000,
            url: "https://cdn.example.com/empty-first-chunk.webm",
            decipher: async () => "https://cdn.example.com/empty-first-chunk.webm",
          },
        ],
      },
      player_config: { audio_config: { loudness_db: -4.2 } },
    });

    const cancelMock = jest.fn(async () => undefined);
    const readMock = jest
      .fn()
      .mockResolvedValueOnce({ done: false, value: new Uint8Array(0) })
      .mockResolvedValueOnce({ done: false, value: new Uint8Array([1, 2, 3, 4]) });

    const fetchMock = setFetchMock(
      jest.fn(async () => ({
        status: 206,
        ok: true,
        body: {
          getReader: () => ({
            read: readMock,
            cancel: cancelMock,
          }),
        },
      }))
    );

    const stream = await resolveStream("probe-empty-chunk-vid", false);
    expect(stream.url).toBe("https://cdn.example.com/empty-first-chunk.webm");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example.com/empty-first-chunk.webm",
      expect.objectContaining({
        headers: expect.objectContaining({ Range: "bytes=0-" }),
      })
    );
    expect(readMock).toHaveBeenCalledTimes(2);
    expect(cancelMock).toHaveBeenCalledTimes(1);
  });

  test("probeUrl skips reader.cancel() when initial non-empty chunk also marks done=true", async () => {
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
            average_bitrate: 128000,
            url: "https://cdn.example.com/single-done-chunk.m4a",
            decipher: async () => "https://cdn.example.com/single-done-chunk.m4a",
          },
        ],
      },
    });

    const cancelMock = jest.fn(async () => undefined);
    const readMock = jest.fn().mockResolvedValueOnce({
      done: true,
      value: new Uint8Array([9, 8, 7]),
    });

    setFetchMock(
      jest.fn(async () => ({
        status: 200,
        ok: true,
        body: {
          getReader: () => ({
            read: readMock,
            cancel: cancelMock,
          }),
        },
      }))
    );

    const stream = await resolveStream("probe-done-true-vid", false);
    expect(stream.url).toBe("https://cdn.example.com/single-done-chunk.m4a");
    expect(cancelMock).not.toHaveBeenCalled();
  });
});
