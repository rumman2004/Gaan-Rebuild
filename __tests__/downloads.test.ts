/**
 * Unit tests for offline track downloads (`src/services/downloads.ts`) and
 * progress orchestration (`src/services/downloadsOrchestrator.ts`).
 */
import React from "react";
import { render, screen } from "@testing-library/react-native";
import { DownloadBadge } from "../src/components/TrackList";
import { DownloadsScreen } from "../src/screens/DownloadsScreen";
import {
  addDownloadListener,
  buildDownloadHeaders,
  clearResumeData,
  enqueueDownload,
  isDownloading,
  loadResumeData,
  resetDownloads,
  saveResumeData,
  type DownloadEvent,
} from "../src/services/downloads";
import { listenForDownloadProgress } from "../src/services/downloadsOrchestrator";
import { useLibrary } from "../src/store/library";
import type { Track } from "../src/types";

type MockDownloadHandler = (opts: {
  url: string;
  destUri: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
}) => Promise<Uint8Array | null>;

const mockVfs = new Map<string, Uint8Array>();
const mockDirs = new Set<string>(["file:///mock-docs/", "file:///mock-cache/", "file:///mock-docs/GAAN-Downloads/"]);
const mockDownloadState: { handler: MockDownloadHandler | null } = { handler: null };
const mockRecordedRequests: { url: string; headers?: Record<string, string> }[] = [];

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
    create(): void {
      mockDirs.add(this.uri);
    }
    delete(): void {
      mockDirs.delete(this.uri);
      for (const k of [...mockVfs.keys()]) {
        if (k.startsWith(this.uri)) mockVfs.delete(k);
      }
    }
    list(): unknown[] {
      return [];
    }
  }

  class MockFile {
    uri: string;
    constructor(...args: (string | { uri: string })[]) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      this.uri = joinUri(strs[0] ?? "file:///mock-docs", ...strs.slice(1));
    }
    get exists(): boolean {
      return mockVfs.has(this.uri);
    }
    get size(): number | null {
      const data = mockVfs.get(this.uri);
      return data ? data.byteLength : null;
    }
    async write(content: string | Uint8Array, options?: { append?: boolean }): Promise<void> {
      const next =
        typeof content === "string"
          ? new TextEncoder().encode(content)
          : new Uint8Array(content);
      if (options?.append && mockVfs.has(this.uri)) {
        const prev = mockVfs.get(this.uri)!;
        const merged = new Uint8Array(prev.byteLength + next.byteLength);
        merged.set(prev, 0);
        merged.set(next, prev.byteLength);
        mockVfs.set(this.uri, merged);
      } else {
        mockVfs.set(this.uri, next);
      }
    }
    async bytes(): Promise<Uint8Array> {
      const data = mockVfs.get(this.uri);
      if (!data) throw new Error(`File not found: ${this.uri}`);
      return new Uint8Array(data);
    }
    async text(): Promise<string> {
      return new TextDecoder().decode(await this.bytes());
    }
    textSync(): string {
      const data = mockVfs.get(this.uri);
      return data ? new TextDecoder().decode(data) : "";
    }
    async move(dest: MockFile, options?: { overwrite?: boolean }): Promise<void> {
      const data = mockVfs.get(this.uri);
      if (!data) throw new Error("Source missing");
      if (mockVfs.has(dest.uri) && !options?.overwrite) {
        throw new Error("Destination exists");
      }
      mockVfs.set(dest.uri, data);
      mockVfs.delete(this.uri);
      this.uri = dest.uri;
    }
    delete(): void {
      mockVfs.delete(this.uri);
    }
  }

  class MockDownloadTask {
    private url: string;
    private dest: MockFile;
    private options?: {
      headers?: Record<string, string>;
      signal?: AbortSignal;
      onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
    };
    private aborted = false;

    constructor(
      url: string,
      dest: MockFile,
      options?: {
        headers?: Record<string, string>;
        signal?: AbortSignal;
        onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
      }
    ) {
      this.url = url;
      this.dest = dest;
      this.options = options;
    }

    cancel(): void {
      this.aborted = true;
    }

    async downloadAsync(): Promise<MockFile | null> {
      mockRecordedRequests.push({ url: this.url, headers: this.options?.headers });
      if (!mockDownloadState.handler) throw new Error("No mock handler configured");
      if (this.aborted || this.options?.signal?.aborted) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      const data = await mockDownloadState.handler({
        url: this.url,
        destUri: this.dest.uri,
        headers: this.options?.headers,
        signal: this.options?.signal,
        onProgress: this.options?.onProgress,
      });
      if (!data) return null;
      await this.dest.write(data);
      return this.dest;
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    DownloadTask: MockDownloadTask,
    Paths: {
      document: { uri: "file:///mock-docs/" },
      cache: { uri: "file:///mock-cache/" },
    },
  };
});

const mockResolveStream = jest.fn();
const mockRetryStream = jest.fn();

jest.mock("../src/services/musicService", () => ({
  resolveStream: (...args: unknown[]) => mockResolveStream(...args),
  retryStream: (...args: unknown[]) => mockRetryStream(...args),
}));

const TRACK: Track = {
  id: "vid-dl-1",
  title: "Test Song",
  artist: "Test Artist",
  duration: 180,
  thumb: "",
};

function makeBytes(length: number, fillOffset = 0): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (i + fillOffset) & 0xff;
  return out;
}

describe("offline downloads resume & header handling", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockVfs.clear();
    mockDirs.clear();
    mockDirs.add("file:///mock-docs/");
    mockDirs.add("file:///mock-cache/");
    mockDirs.add("file:///mock-docs/GAAN-Downloads/");
    mockRecordedRequests.length = 0;
    mockDownloadState.handler = null;
    useLibrary.setState({ downloads: {} });
    await resetDownloads();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await resetDownloads();
  });

  test("buildDownloadHeaders preserves client User-Agent and sets open-ended Range", () => {
    const visionUa = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15";
    expect(buildDownloadHeaders({ "User-Agent": visionUa, "X-Test": "1" }, 0)).toEqual({
      "User-Agent": visionUa,
      "X-Test": "1",
      Range: "bytes=0-",
    });
    expect(buildDownloadHeaders(undefined, 4096)).toEqual({
      "User-Agent": expect.stringContaining("Chrome/131.0.0.0"),
      Range: "bytes=4096-",
    });
  });

  test("completes cleanly on first attempt using stream.headers and Range: bytes=0-", async () => {
    const payload = makeBytes(128, 7);
    const clientUa = "com.google.ios.youtube/20.11.6";
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/stream-1",
      mime: "audio/mp4",
      lufs: -12,
      headers: { "User-Agent": clientUa },
      itag: 140,
      clen: payload.byteLength,
    });
    mockDownloadState.handler = async ({ onProgress }) => {
      onProgress?.({ bytesWritten: payload.byteLength, totalBytes: payload.byteLength });
      return payload;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await new Promise<void>((resolve) => {
      const check = () => {
        if (events.some((e) => e.type === "done" || e.type === "failed")) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    off();

    expect(mockRecordedRequests).toHaveLength(1);
    expect(mockRecordedRequests[0]?.headers).toEqual({
      "User-Agent": clientUa,
      Range: "bytes=0-",
    });
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt?.path).toBe("file:///mock-docs/GAAN-Downloads/Test Artist - Test Song.m4a");
    expect(mockVfs.get(doneEvt!.path!)).toEqual(payload);
    expect(isDownloading(TRACK.id)).toBe(false);
  });

  test("resumes from disk at 99% instead of restarting from 0 when interrupted near EOF", async () => {
    jest.useFakeTimers();
    const full = makeBytes(100, 11);
    const part99 = full.slice(0, 99);
    const tail1 = full.slice(99);

    mockResolveStream
      .mockResolvedValueOnce({
        url: "https://cdn.example/s1",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "Mac-Safari-UA" },
        itag: 140,
        clen: full.byteLength,
      })
      .mockResolvedValueOnce({
        url: "https://cdn.example/s2",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "iOS-YT-UA" },
        itag: 140,
        clen: full.byteLength,
      });

    let call = 0;
    mockDownloadState.handler = async ({ destUri, headers, onProgress }) => {
      call += 1;
      if (call === 1) {
        mockVfs.set(destUri, part99);
        onProgress?.({ bytesWritten: 99, totalBytes: 100 });
        throw new Error("unexpected end of stream");
      }
      expect(headers?.Range).toBe("bytes=99-");
      onProgress?.({ bytesWritten: 1, totalBytes: 1 });
      return tail1;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    await jest.advanceTimersByTimeAsync(2_000);
    off();

    expect(call).toBe(2);
    expect(mockRetryStream).toHaveBeenCalledWith(TRACK.id);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers).toEqual([]);
  });

  test("treats 100% written to disk on trailing socket error as complete without HTTP 416 retry", async () => {
    const full = makeBytes(80, 3);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/trailing-eof",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "VISIONOS-UA" },
      itag: 140,
      clen: full.byteLength,
    });
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      mockVfs.set(destUri, full);
      onProgress?.({ bytesWritten: full.byteLength, totalBytes: full.byteLength });
      throw new Error("socket closed after EOF");
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await new Promise<void>((resolve) => {
      const check = () => {
        if (events.some((e) => e.type === "done" || e.type === "failed")) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    off();

    expect(mockRecordedRequests).toHaveLength(1);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
  });

  test("handles 200 OK full-body response on resume without corrupting file", async () => {
    jest.useFakeTimers();
    const full = makeBytes(64, 5);
    mockResolveStream
      .mockResolvedValueOnce({
        url: "https://cdn.example/chunked-1",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-1" },
        itag: 140,
        clen: full.byteLength,
      })
      .mockResolvedValueOnce({
        url: "https://cdn.example/chunked-2",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-2" },
        itag: 140,
        clen: full.byteLength,
      });

    let call = 0;
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      call += 1;
      if (call === 1) {
        onProgress?.({ bytesWritten: 60, totalBytes: 64 });
        return full.slice(0, 60);
      }
      // Server ignored Range and returned HTTP 200 full 64-byte payload
      onProgress?.({ bytesWritten: full.byteLength, totalBytes: full.byteLength });
      return full;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    await jest.advanceTimersByTimeAsync(2_000);
    off();

    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
  });

  test("stops after 4 failed attempts and emits failed without looping infinitely", async () => {
    jest.useFakeTimers();
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/always-fails",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA-FAIL" },
      itag: 140,
      clen: 1000,
    });

    let calls = 0;
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      calls += 1;
      mockVfs.set(destUri, makeBytes(calls === 1 ? 990 : 5, calls));
      onProgress?.({ bytesWritten: 990, totalBytes: 1000 });
      throw new Error("connection reset");
    };

    const events: DownloadEvent[] = [];
    const offEvents = addDownloadListener((e) => events.push(e));
    const offOrch = listenForDownloadProgress();

    useLibrary.getState().setDownload(TRACK.id, {
      track: TRACK,
      path: null,
      status: "queued",
      progress: 0,
      downloaded: 0,
      total: 0,
    });
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(16_000);
    offOrch();
    offEvents();

    expect(calls).toBe(4);
    expect(events.filter((e) => e.type === "failed")).toHaveLength(1);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(isDownloading(TRACK.id)).toBe(false);
    expect(useLibrary.getState().downloads[TRACK.id]?.status).toBe("failed");
    // Partial file is kept on disk for resume; cleaned up on app start via recoverDownloads.
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers.length).toBeGreaterThan(0);
  });

  test("aborts stalled stream after 20s and resumes to completion", async () => {
    jest.useFakeTimers();
    const full = makeBytes(50, 9);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/stalls",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA-STALL" },
      itag: 140,
      clen: full.byteLength,
    });

    let call = 0;
    mockDownloadState.handler = async ({ destUri, headers, signal, onProgress }) => {
      call += 1;
      if (call === 1) {
        mockVfs.set(destUri, full.slice(0, 40));
        onProgress?.({ bytesWritten: 40, totalBytes: 50 });
        return await new Promise<Uint8Array | null>((_, reject) => {
          signal?.addEventListener(
            "abort",
            () => {
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            },
            { once: true }
          );
        });
      }
      expect(headers?.Range).toBe("bytes=40-");
      onProgress?.({ bytesWritten: 10, totalBytes: 10 });
      return full.slice(40);
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    // Let stall timer (20s) + retry backoff (1.5s) fire
    await jest.advanceTimersByTimeAsync(25_000);
    off();

    expect(call).toBe(2);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
  });

  test("resets partial buffer from byte 0 when retry switches to a different rendition", async () => {
    jest.useFakeTimers();
    const altPayload = makeBytes(90, 21);

    mockResolveStream
      .mockResolvedValueOnce({
        url: "https://cdn.example/itag-140",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-1" },
        itag: 140,
        clen: 100,
      })
      .mockResolvedValueOnce({
        url: "https://cdn.example/itag-141",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-2" },
        itag: 141,
        clen: altPayload.byteLength,
      });

    let call = 0;
    mockDownloadState.handler = async ({ destUri, headers, onProgress }) => {
      call += 1;
      if (call === 1) {
        mockVfs.set(destUri, makeBytes(80, 1));
        onProgress?.({ bytesWritten: 80, totalBytes: 100 });
        throw new Error("switched rendition");
      }
      expect(headers?.Range).toBe("bytes=0-");
      onProgress?.({ bytesWritten: altPayload.byteLength, totalBytes: altPayload.byteLength });
      return altPayload;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    await jest.advanceTimersByTimeAsync(2_000);
    off();

    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(altPayload);
  });

  test("caps active UI progress at 99% until done and treats queued badge as in-progress", async () => {
    useLibrary.setState({
      downloads: {
        [TRACK.id]: {
          track: TRACK,
          path: null,
          status: "downloading",
          progress: 0.999,
          downloaded: 999,
          total: 1000,
        },
        "queued-id": {
          track: { ...TRACK, id: "queued-id", title: "Queued Song" },
          path: null,
          status: "queued",
          progress: 0,
          downloaded: 0,
          total: 0,
        },
      },
    });

    await render(React.createElement(DownloadsScreen));
    expect(screen.getByText("Downloading · 99%")).toBeTruthy();
    expect(screen.queryByText("Downloading · 100%")).toBeNull();
    expect(screen.getByText("Queued")).toBeTruthy();

    const queuedBadge = await render(React.createElement(DownloadBadge, { id: "queued-id" }));
    expect(JSON.stringify(queuedBadge.toJSON())).toContain("ActivityIndicator");
  });

  // --- Bug 1 regression tests ---

  test("resumes from saved byte offset after app restart instead of restarting from 0", async () => {
    jest.useFakeTimers();
    const full = makeBytes(100, 11);
    const part99 = full.slice(0, 99);
    const tail1 = full.slice(99);

    // Simulate app restart: a partial file and resume data exist from a previous run.
    const partUri = "file:///mock-cache/.GAAN-vid-dl-1-1234567890.part";
    mockVfs.set(partUri, part99);
    saveResumeData(TRACK.id, {
      partUri,
      downloaded: 99,
      total: 100,
      trackId: TRACK.id,
    });

    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/resume",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA-RESUME" },
      itag: 140,
      clen: full.byteLength,
    });
    mockDownloadState.handler = async ({ destUri, headers, onProgress }) => {
      expect(headers?.Range).toBe("bytes=99-");
      onProgress?.({ bytesWritten: 1, totalBytes: 1 });
      return tail1;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    off();

    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers).toEqual([]);
  });

  test("download failure emits failed exactly once without looping", async () => {
    jest.useFakeTimers();
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/always-fails",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA-FAIL" },
      itag: 140,
      clen: 1000,
    });

    let calls = 0;
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      calls += 1;
      mockVfs.set(destUri, makeBytes(calls === 1 ? 990 : 5, calls));
      onProgress?.({ bytesWritten: 990, totalBytes: 1000 });
      throw new Error("connection reset");
    };

    const events: DownloadEvent[] = [];
    const offEvents = addDownloadListener((e) => events.push(e));
    const offOrch = listenForDownloadProgress();

    useLibrary.getState().setDownload(TRACK.id, {
      track: TRACK,
      path: null,
      status: "queued",
      progress: 0,
      downloaded: 0,
      total: 0,
    });
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(16_000);
    offOrch();
    offEvents();

    expect(calls).toBe(4);
    expect(events.filter((e) => e.type === "failed")).toHaveLength(1);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(isDownloading(TRACK.id)).toBe(false);
    expect(useLibrary.getState().downloads[TRACK.id]?.status).toBe("failed");
    // Partial file is kept on disk for resume; cleaned up on app start via recoverDownloads.
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers.length).toBeGreaterThan(0);
  });

  test("duplicate enqueue of same track id is ignored", async () => {
    const full = makeBytes(32, 3);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/dup",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: full.byteLength,
    });
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      mockVfs.set(destUri, full);
      onProgress?.({ bytesWritten: full.byteLength, totalBytes: full.byteLength });
      return full;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));

    enqueueDownload(TRACK);
    expect(() => enqueueDownload(TRACK)).toThrow("Already downloading this track");

    await new Promise<void>((resolve) => {
      const check = () => {
        if (events.some((e) => e.type === "done" || e.type === "failed")) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    off();

    expect(mockRecordedRequests).toHaveLength(1);
    const doneEvents = events.filter((e) => e.type === "done");
    expect(doneEvents).toHaveLength(1);
  });

  test("100% followed by finalize success marks completed exactly once", async () => {
    const full = makeBytes(48, 7);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/complete",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: full.byteLength,
    });
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      mockVfs.set(destUri, full);
      onProgress?.({ bytesWritten: full.byteLength, totalBytes: full.byteLength });
      return full;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await new Promise<void>((resolve) => {
      const check = () => {
        if (events.some((e) => e.type === "done" || e.type === "failed")) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    off();

    const doneEvents = events.filter((e) => e.type === "done");
    expect(doneEvents).toHaveLength(1);
    expect(mockVfs.get(doneEvents[0]!.path!)).toEqual(full);
    expect(isDownloading(TRACK.id)).toBe(false);
  });
});
