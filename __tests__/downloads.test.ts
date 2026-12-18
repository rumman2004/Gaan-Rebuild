/**
 * Unit tests for offline track downloads (`src/services/downloads.ts`) and
 * progress orchestration (`src/services/downloadsOrchestrator.ts`).
 */
import React from "react";
import { AppState, type AppStateStatus } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { DownloadBadge } from "../src/components/TrackList";
import { DownloadsScreen } from "../src/screens/DownloadsScreen";
import * as audioBridge from "../src/services/audioBridge";
import {
  addDownloadListener,
  buildDownloadHeaders,
  enqueueDownload,
  flushPersistedQueueForTests,
  getPersistedDownloadJobs,
  isDownloading,
  MAX_RECOVERY_ATTEMPTS,
  PART_MAX_AGE_MS,
  partFileFor,
  pauseDownload,
  queueSnapshot,
  resetDownloads,
  resetInMemoryDownloadsForTests,
  resumeDownload,
  type DownloadEvent,
} from "../src/services/downloads";
import {
  isDownloaded,
  listenForDownloadProgress,
  recoverDownloads,
  startDownload,
} from "../src/services/downloadsOrchestrator";
import { writeData } from "../src/services/storage";
import { useLibrary } from "../src/store/library";
import { usePlayer } from "../src/store/player";
import type { Track } from "../src/types";

type MockDownloadHandler = (opts: {
  url: string;
  destUri: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
}) => Promise<Uint8Array | null>;

const mockVfs = new Map<string, Uint8Array>();
const mockFileMtimes = new Map<string, number>();
const mockDirs = new Set<string>(["file:///mock-docs/", "file:///mock-cache/", "file:///mock-docs/GAAN-Downloads/"]);
const mockDownloadState: { handler: MockDownloadHandler | null } = { handler: null };
const mockDiskSpace: { available: number | undefined } = { available: undefined };
const mockRecordedRequests: { url: string; headers?: Record<string, string> }[] = [];

const mockFileHooks: { onWrite?: (uri: string, data: Uint8Array) => Uint8Array } = {};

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
      const files: MockFile[] = [];
      for (const k of mockVfs.keys()) {
        if (k.startsWith(this.uri) && !k.slice(this.uri.length).includes("/")) {
          files.push(new MockFile(k));
        }
      }
      return files;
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
    get lastModified(): number | null {
      return mockFileMtimes.get(this.uri) ?? null;
    }
    get modificationTime(): number | null {
      return this.lastModified;
    }
    async write(content: string | Uint8Array, options?: { append?: boolean }): Promise<void> {
      const raw =
        typeof content === "string"
          ? new TextEncoder().encode(content)
          : new Uint8Array(content);
      const next = mockFileHooks.onWrite ? mockFileHooks.onWrite(this.uri, raw) : raw;
      if (options?.append && mockVfs.has(this.uri)) {
        const prev = mockVfs.get(this.uri)!;
        const merged = new Uint8Array(prev.byteLength + next.byteLength);
        merged.set(prev, 0);
        merged.set(next, prev.byteLength);
        mockVfs.set(this.uri, merged);
      } else {
        mockVfs.set(this.uri, next);
      }
      mockFileMtimes.set(this.uri, Date.now());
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
      const mt = mockFileMtimes.get(this.uri);
      if (mt !== undefined) mockFileMtimes.set(dest.uri, mt);
      mockVfs.delete(this.uri);
      mockFileMtimes.delete(this.uri);
      this.uri = dest.uri;
    }
    delete(): void {
      mockVfs.delete(this.uri);
      mockFileMtimes.delete(this.uri);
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
      get document() {
        return new MockDirectory("file:///mock-docs/");
      },
      get cache() {
        return new MockDirectory("file:///mock-cache/");
      },
      get availableDiskSpace() {
        return mockDiskSpace.available;
      },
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

function makeMinimalMp4(payloadSize = 64): Uint8Array {
  const ftyp = new Uint8Array([
    0x00, 0x00, 0x00, 0x14, // size 20
    0x66, 0x74, 0x79, 0x70, // ftyp
    0x4d, 0x34, 0x41, 0x20, // M4A
    0x00, 0x00, 0x00, 0x00,
    0x4d, 0x34, 0x41, 0x20,
  ]);
  const moov = new Uint8Array([
    0x00, 0x00, 0x00, 0x08, // size 8
    0x6d, 0x6f, 0x6f, 0x76, // moov
  ]);
  const mdatLen = 8 + payloadSize;
  const mdat = new Uint8Array(mdatLen);
  mdat[0] = (mdatLen >>> 24) & 0xff;
  mdat[1] = (mdatLen >>> 16) & 0xff;
  mdat[2] = (mdatLen >>> 8) & 0xff;
  mdat[3] = mdatLen & 0xff;
  mdat.set([0x6d, 0x64, 0x61, 0x74], 4); // mdat
  for (let i = 8; i < mdatLen; i++) mdat[i] = i & 0xff;
  const out = new Uint8Array(ftyp.length + moov.length + mdat.length);
  out.set(ftyp, 0);
  out.set(moov, ftyp.length);
  out.set(mdat, ftyp.length + moov.length);
  return out;
}

describe("offline downloads resume & header handling", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockVfs.clear();
    mockFileMtimes.clear();
    mockFileHooks.onWrite = undefined;
    mockDiskSpace.available = undefined;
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
    expect(mockResolveStream).toHaveBeenNthCalledWith(1, TRACK.id, false, undefined, false);
    // Transient socket drop reuses the non-expired fast/cached stream rather than rotating YouTube clients.
    expect(mockRetryStream).not.toHaveBeenCalled();
    expect(mockResolveStream).toHaveBeenNthCalledWith(2, TRACK.id, false, undefined, false);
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
    // Stable document-directory part file is preserved for resume; cache stays clean.
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers).toEqual([]);
    const stablePartUri = partFileFor(TRACK.id).uri;
    expect(stablePartUri).toMatch(/^file:\/\/\/mock-docs\/GAAN-Downloads\/\.partials\//);
    expect(mockVfs.has(stablePartUri)).toBe(true);
    expect(useLibrary.getState().downloads[TRACK.id]?.reason).toBe("connection reset");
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

  // --- Regression tests for Item 1: final size check after tagging ---

  test("completes exactly once when M4A tagging enlarges the file past raw clen", async () => {
    const rawMp4 = makeMinimalMp4(64);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/tagged-m4a",
      mime: "audio/mp4",
      lufs: -14,
      headers: { "User-Agent": "VISIONOS-UA" },
      itag: 140,
      clen: rawMp4.byteLength,
    });
    mockDownloadState.handler = async ({ onProgress }) => {
      onProgress?.({ bytesWritten: rawMp4.byteLength, totalBytes: rawMp4.byteLength });
      return rawMp4;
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

    expect(events.filter((e) => e.type === "done")).toHaveLength(1);
    expect(events.some((e) => e.type === "failed")).toBe(false);
    const doneEvt = events.find((e) => e.type === "done")!;
    const finalBytes = mockVfs.get(doneEvt.path!)!;
    expect(finalBytes).toBeDefined();
    expect(finalBytes.byteLength).toBeGreaterThan(rawMp4.byteLength);
    expect(doneEvt.downloaded).toBe(finalBytes.byteLength);
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers).toEqual([]);
  });

  test("fails when finalized destination file is truncated without deleting finished file or raw part", async () => {
    const rawMp4 = makeMinimalMp4(64);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/truncated-dest",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "VISIONOS-UA" },
      itag: 140,
      clen: rawMp4.byteLength,
    });
    mockDownloadState.handler = async ({ destUri, onProgress }) => {
      mockVfs.set(destUri, rawMp4);
      onProgress?.({ bytesWritten: rawMp4.byteLength, totalBytes: rawMp4.byteLength });
      return rawMp4;
    };
    mockFileHooks.onWrite = (uri, data) => {
      if (uri.startsWith("file:///mock-docs/GAAN-Downloads/") && !uri.includes("/.partials/")) {
        return data.slice(0, 12);
      }
      return data;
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

    expect(events.filter((e) => e.type === "failed")).toHaveLength(1);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(events.find((e) => e.type === "failed")?.reason).toMatch(/truncated/i);

    const destBytes = mockVfs.get("file:///mock-docs/GAAN-Downloads/Test Artist - Test Song.m4a");
    expect(destBytes?.byteLength).toBe(12);

    const rawPart = mockVfs.get(partFileFor(TRACK.id).uri);
    expect(rawPart).toBeDefined();
    expect(rawPart!.byteLength).toBe(rawMp4.byteLength);
  });

  // --- Bug 1 regression tests ---

  test("resumes from saved byte offset after app restart instead of restarting from 0", async () => {
    const full = makeBytes(100, 11);
    const part99 = full.slice(0, 99);
    const tail1 = full.slice(99);

    // Simulate app restart: a partial file (including legacy cache path) and persisted job exist from a previous run.
    const partUri = "file:///mock-cache/.GAAN-vid-dl-1-1234567890.part";
    mockVfs.set(partUri, part99);
    await writeData(
      "downloads-queue",
      {
        [TRACK.id]: {
          track: TRACK,
          partUri,
          phase: "paused",
          downloaded: 99,
          total: 100,
          itag: 140,
          clen: full.byteLength,
          mime: "audio/mp4",
          recoveryCount: 0,
          updatedAt: Date.now(),
        },
      },
      { silent: true }
    );
    resetInMemoryDownloadsForTests();

    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/resume",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA-RESUME" },
      itag: 140,
      clen: full.byteLength,
    });
    mockDownloadState.handler = async ({ headers, onProgress }) => {
      expect(headers?.Range).toBe("bytes=99-");
      onProgress?.({ bytesWritten: 1, totalBytes: 1 });
      return tail1;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    for (let i = 0; i < 40 && !events.some((e) => e.type === "done" || e.type === "failed"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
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
    // Stable document-directory part file is preserved for resume; cache stays clean.
    const cacheLeftovers = [...mockVfs.keys()].filter((k) => k.startsWith("file:///mock-cache/"));
    expect(cacheLeftovers).toEqual([]);
    const stablePartUri = partFileFor(TRACK.id).uri;
    expect(stablePartUri).toMatch(/^file:\/\/\/mock-docs\/GAAN-Downloads\/\.partials\//);
    expect(mockVfs.has(stablePartUri)).toBe(true);
    expect(useLibrary.getState().downloads[TRACK.id]?.reason).toBe("connection reset");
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

  test("first download attempt uses fast path & cache and saves non-MP4 webm audio by real mime", async () => {
    const opusPayload = makeBytes(96, 15);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/opus-251",
      mime: 'audio/webm; codecs="opus"',
      lufs: -11,
      headers: { "User-Agent": "IOS-UA" },
      itag: 251,
      clen: opusPayload.byteLength,
    });
    mockDownloadState.handler = async ({ onProgress }) => {
      onProgress?.({ bytesWritten: opusPayload.byteLength, totalBytes: opusPayload.byteLength });
      return opusPayload;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK, undefined, 256);

    await new Promise<void>((resolve) => {
      const check = () => {
        if (events.some((e) => e.type === "done" || e.type === "failed")) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    off();

    expect(mockResolveStream).toHaveBeenCalledWith(TRACK.id, false, 256, false);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt?.path).toBe("file:///mock-docs/GAAN-Downloads/Test Artist - Test Song.webm");
    expect(mockVfs.get(doneEvt!.path!)).toEqual(opusPayload);
  });

  test("falls back from HLS to direct audio and refreshes stream only after HTTP 403", async () => {
    jest.useFakeTimers();
    const m4aPayload = makeBytes(72, 9);
    mockResolveStream
      .mockResolvedValueOnce({
        url: "https://cdn.example/master.m3u8",
        mime: "application/x-mpegURL",
        lufs: null,
        headers: { "User-Agent": "VISIONOS-UA" },
      })
      .mockResolvedValueOnce({
        url: "https://cdn.example/direct-140?expire=9999999999",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "VISIONOS-UA" },
        itag: 140,
        clen: m4aPayload.byteLength,
      })
      .mockResolvedValueOnce({
        url: "https://cdn.example/refreshed-140?expire=9999999999",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "IOS-UA" },
        itag: 140,
        clen: m4aPayload.byteLength,
      });

    let call = 0;
    mockDownloadState.handler = async ({ onProgress }) => {
      call += 1;
      if (call === 1) {
        throw new Error("server returned HTTP 403");
      }
      onProgress?.({ bytesWritten: m4aPayload.byteLength, totalBytes: m4aPayload.byteLength });
      return m4aPayload;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    off();

    expect(mockResolveStream).toHaveBeenNthCalledWith(1, TRACK.id, false, undefined, false);
    expect(mockResolveStream).toHaveBeenNthCalledWith(2, TRACK.id, false, undefined, true);
    expect(mockRetryStream).toHaveBeenCalledWith(TRACK.id);
    expect(mockResolveStream).toHaveBeenNthCalledWith(3, TRACK.id, true, undefined, false);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt?.path).toBe("file:///mock-docs/GAAN-Downloads/Test Artist - Test Song.m4a");
    expect(mockVfs.get(doneEvt!.path!)).toEqual(m4aPayload);
  });

  test("persists queue without URLs, pauses/resumes cleanly, and app restart resumes from real part.size rather than stale downloaded telemetry", async () => {
    const full = makeBytes(100, 17);
    const prefix40 = full.slice(0, 40);
    const tail60 = full.slice(40);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/secret-stream?sig=SECRET_SIG&key=SECRET_KEY",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "VISIONOS-UA" },
      itag: 140,
      clen: full.byteLength,
    });

    let call = 0;
    let releaseAttempt1!: () => void;
    mockDownloadState.handler = async ({ destUri, headers, signal, onProgress }) => {
      call += 1;
      if (call === 1) {
        mockVfs.set(destUri, prefix40);
        mockFileMtimes.set(destUri, Date.now());
        onProgress?.({ bytesWritten: 40, totalBytes: 100 });
        await new Promise<void>((resolve) => {
          releaseAttempt1 = resolve;
          signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      // Resume must use exact on-disk size (40), NOT inflated saved downloaded (95).
      expect(headers?.Range).toBe("bytes=40-");
      onProgress?.({ bytesWritten: 60, totalBytes: 60 });
      return tail60;
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    // Wait until download segment 1 writes 40 bytes and pauses.
    for (let i = 0; i < 40 && !releaseAttempt1; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(pauseDownload(TRACK.id)).toBe(true);
    for (let i = 0; i < 40 && !events.some((e) => e.type === "paused"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await flushPersistedQueueForTests();

    const stablePart = partFileFor(TRACK.id).uri;
    expect(mockVfs.get(stablePart)).toEqual(prefix40);
    // Verify persisted JSON never contains URLs or secrets.
    const queueRaw = new TextDecoder().decode(mockVfs.get("file:///mock-docs/gaan-data/downloads-queue.json"));
    expect(queueRaw).not.toContain("https://");
    expect(queueRaw).not.toContain("SECRET_SIG");
    expect(queueRaw).not.toContain("SECRET_KEY");

    // Simulate paused -> explicit resume before simulating process kill & restart.
    const saved = getPersistedDownloadJobs()[0]!;
    expect(saved.phase).toBe("paused");
    expect(saved.downloaded).toBe(40);

    // Simulate process death where saved downloaded telemetry says 95 bytes while disk only has 40 bytes.
    await writeData(
      "downloads-queue",
      {
        [TRACK.id]: {
          ...saved,
          phase: "downloading",
          downloaded: 95,
          recoveryCount: 0,
        },
      },
      { silent: true }
    );
    resetInMemoryDownloadsForTests();

    await recoverDownloads();
    for (let i = 0; i < 50 && !events.some((e) => e.type === "done" || e.type === "failed"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    off();

    expect(resumeDownload("non-existent")).toBe(false);
    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
  });

  test("merges non-empty range segment even when Content-Length is unknown", async () => {
    jest.useFakeTimers();
    const full = makeBytes(50, 23);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/unknown-len",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: undefined,
    });

    let call = 0;
    mockDownloadState.handler = async ({ destUri, headers, onProgress }) => {
      call += 1;
      if (call === 1) {
        mockVfs.set(destUri, full.slice(0, 30));
        onProgress?.({ bytesWritten: 30, totalBytes: 0 });
        throw new Error("socket reset");
      }
      expect(headers?.Range).toBe("bytes=30-");
      onProgress?.({ bytesWritten: 20, totalBytes: 0 });
      return full.slice(30);
    };

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    await jest.advanceTimersByTimeAsync(2_000);
    off();

    const doneEvt = events.find((e) => e.type === "done");
    expect(doneEvt).toBeDefined();
    expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
  });

  test("app-start recovery deletes orphaned and expired part files and never loops past MAX_RECOVERY_ATTEMPTS", async () => {
    const expiredTrack: Track = { id: "vid-expired", title: "Expired", artist: "Artist", duration: 100, thumb: "" };
    const loopedTrack: Track = { id: "vid-looped", title: "Looped", artist: "Artist", duration: 100, thumb: "" };
    const expiredPartUri = partFileFor(expiredTrack.id).uri;
    const loopedPartUri = partFileFor(loopedTrack.id).uri;
    const orphanPartUri = "file:///mock-docs/GAAN-Downloads/.partials/track-orphan-99.part";
    const orphanSegUri = "file:///mock-docs/GAAN-Downloads/.partials/track-orphan-99.seg";
    const legacyCacheUri = "file:///mock-cache/.GAAN-legacy-123.part";

    mockVfs.set(expiredPartUri, makeBytes(16, 1));
    mockFileMtimes.set(expiredPartUri, Date.now() - PART_MAX_AGE_MS - 60_000);
    mockVfs.set(loopedPartUri, makeBytes(24, 2));
    mockFileMtimes.set(loopedPartUri, Date.now());
    mockVfs.set(orphanPartUri, makeBytes(10, 3));
    mockVfs.set(orphanSegUri, makeBytes(5, 4));
    mockVfs.set(legacyCacheUri, makeBytes(12, 5));

    await writeData(
      "downloads-queue",
      {
        [expiredTrack.id]: {
          track: expiredTrack,
          partUri: expiredPartUri,
          phase: "downloading",
          downloaded: 16,
          total: 64,
          recoveryCount: 0,
          updatedAt: Date.now() - PART_MAX_AGE_MS - 60_000,
        },
        [loopedTrack.id]: {
          track: loopedTrack,
          partUri: loopedPartUri,
          phase: "downloading",
          downloaded: 24,
          total: 64,
          recoveryCount: MAX_RECOVERY_ATTEMPTS,
          updatedAt: Date.now(),
        },
      },
      { silent: true }
    );
    resetInMemoryDownloadsForTests();

    await recoverDownloads();
    await flushPersistedQueueForTests();

    expect(mockVfs.has(orphanPartUri)).toBe(false);
    expect(mockVfs.has(orphanSegUri)).toBe(false);
    expect(mockVfs.has(legacyCacheUri)).toBe(false);
    expect(mockVfs.has(expiredPartUri)).toBe(false);
    expect(mockResolveStream).not.toHaveBeenCalled();

    const jobs = new Map(getPersistedDownloadJobs().map((j) => [j.track.id, j]));
    expect(jobs.get(expiredTrack.id)?.phase).toBe("failed");
    expect(jobs.get(loopedTrack.id)?.phase).toBe("failed");
    expect(useLibrary.getState().downloads[loopedTrack.id]?.status).toBe("failed");
    expect(useLibrary.getState().downloads[loopedTrack.id]?.reason).toMatch(/repeatedly/i);
  });

  test("rejects downloads cleanly when available free disk space is insufficient", async () => {
    mockDiskSpace.available = 1024;
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/no-space",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: 4096,
    });

    const events: DownloadEvent[] = [];
    const off = addDownloadListener((e) => events.push(e));
    enqueueDownload(TRACK);

    for (let i = 0; i < 40 && !events.some((e) => e.type === "failed" || e.type === "done"); i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    off();

    expect(mockRecordedRequests).toHaveLength(0);
    const failedEvt = events.find((e) => e.type === "failed");
    expect(failedEvt?.reason).toMatch(/not enough storage space/i);
    expect(getPersistedDownloadJobs()[0]?.phase).toBe("failed");
  });

  test("does not false-stall while AppState is backgrounded with a paused event stream", async () => {
    jest.useFakeTimers();
    const listeners = new Set<(state: AppStateStatus) => void>();
    const removeMock = jest.fn((handler: (state: AppStateStatus) => void) => {
      listeners.delete(handler);
    });
    const prevState = AppState.currentState;
    (AppState as { currentState: string | null | undefined }).currentState = "active";
    const appStateSpy = jest.spyOn(AppState, "addEventListener").mockImplementation(((_event: string, handler: (state: AppStateStatus) => void) => {
      listeners.add(handler);
      return { remove: () => removeMock(handler) };
    }) as typeof AppState.addEventListener);
    const fgSpy = jest.spyOn(audioBridge, "setNativeDownloadForeground").mockResolvedValue(undefined);

    const emitAppState = (next: AppStateStatus) => {
      (AppState as { currentState: string | null | undefined }).currentState = next;
      for (const h of [...listeners]) h(next);
    };

    try {
      const full = makeBytes(80, 19);
      mockResolveStream.mockResolvedValue({
        url: "https://cdn.example/bg-download",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-BG" },
        itag: 140,
        clen: full.byteLength,
      });

      let attemptCount = 0;
      let finishTransfer!: (data: Uint8Array) => void;
      mockDownloadState.handler = async ({ signal, onProgress }) => {
        attemptCount += 1;
        onProgress?.({ bytesWritten: 16, totalBytes: 80 });
        return await new Promise<Uint8Array | null>((resolve, reject) => {
          finishTransfer = resolve;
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
      };

      const events: DownloadEvent[] = [];
      const off = addDownloadListener((e) => events.push(e));
      enqueueDownload(TRACK);

      // Flush initial async resolveStream + first progress callback before locking screen.
      await jest.advanceTimersByTimeAsync(50);
      expect(attemptCount).toBe(1);

      // Transition to background and pause all JS progress callbacks for 2 minutes (> 6x STALL_MS).
      emitAppState("background");
      await jest.advanceTimersByTimeAsync(120_000);

      // Transfer must NOT abort or retry while backgrounded.
      expect(attemptCount).toBe(1);
      expect(events.some((e) => e.type === "failed")).toBe(false);

      // Return to foreground, deliver remaining bytes, and complete cleanly.
      emitAppState("active");
      finishTransfer(full);
      await jest.advanceTimersByTimeAsync(50);
      off();

      const doneEvt = events.find((e) => e.type === "done");
      expect(doneEvt).toBeDefined();
      expect(mockVfs.get(doneEvt!.path!)).toEqual(full);
      expect(removeMock).toHaveBeenCalled();
      expect(fgSpy).toHaveBeenCalledWith(true, "Test Artist - Test Song");
      expect(fgSpy).toHaveBeenCalledWith(false);
    } finally {
      (AppState as { currentState: string | null | undefined }).currentState = prevState;
      appStateSpy.mockRestore();
      fgSpy.mockRestore();
    }
  });

  test("extends active stall timer when target file bytes grow on disk without JS progress events", async () => {
    jest.useFakeTimers();
    const prevState = AppState.currentState;
    (AppState as { currentState: string | null | undefined }).currentState = "active";

    try {
      const full = makeBytes(64, 29);
      mockResolveStream.mockResolvedValue({
        url: "https://cdn.example/disk-growth",
        mime: "audio/mp4",
        lufs: null,
        headers: { "User-Agent": "UA-DISK" },
        itag: 140,
        clen: full.byteLength,
      });

      let attemptCount = 0;
      let targetUri = "";
      let finishTransfer!: (data: Uint8Array) => void;
      mockDownloadState.handler = async ({ destUri }) => {
        attemptCount += 1;
        targetUri = destUri;
        return await new Promise<Uint8Array | null>((resolve) => {
          finishTransfer = resolve;
        });
      };

      const events: DownloadEvent[] = [];
      const off = addDownloadListener((e) => events.push(e));
      enqueueDownload(TRACK);

      await jest.advanceTimersByTimeAsync(10);
      // Native writer appends to disk even while JS onProgress events stay silent.
      mockVfs.set(targetUri, full.slice(0, 32));
      await jest.advanceTimersByTimeAsync(20_000);
      expect(attemptCount).toBe(1);

      mockVfs.set(targetUri, full.slice(0, 48));
      await jest.advanceTimersByTimeAsync(20_000);
      expect(attemptCount).toBe(1);

      finishTransfer(full);
      await jest.advanceTimersByTimeAsync(50);
      off();

      const doneEvt = events.find((e) => e.type === "done");
      expect(doneEvt).toBeDefined();
      expect(attemptCount).toBe(1);
    } finally {
      (AppState as { currentState: string | null | undefined }).currentState = prevState;
    }
  });

  test("queueSnapshot returns unique entries when more tracks are queued than concurrency cap", async () => {
    const tracks: Track[] = [1, 2, 3, 4].map((n) => ({
      ...TRACK,
      id: `vid-snap-${n}`,
      title: `Song ${n}`,
    }));
    const resolvers: (() => void)[] = [];
    mockResolveStream.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(() =>
            resolve({
              url: "https://cdn.example/snap",
              mime: "audio/mp4",
              lufs: null,
              headers: { "User-Agent": "UA" },
              itag: 140,
              clen: 16,
            })
          );
        })
    );
    mockDownloadState.handler = async ({ onProgress }) => {
      const payload = makeBytes(16, 1);
      onProgress?.({ bytesWritten: 16, totalBytes: 16 });
      return payload;
    };

    for (const t of tracks) enqueueDownload(t);

    const snap = queueSnapshot();
    const ids = snap.map((r) => r.id);
    // Tracks 1..2 are awaiting stream resolution; tracks 3..4 sit in BOTH `queue` and `state`.
    // Deduplication ensures exact count 4 (never 6) with zero duplicate track ids.
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);

    while (resolvers.length > 0) {
      resolvers.shift()!();
      await new Promise((r) => setTimeout(r, 10));
    }
  });

  test("deletes completed service state so removing saved file allows real re-download", async () => {
    const payload = makeBytes(64, 5);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/redownload",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: payload.byteLength,
    });
    mockDownloadState.handler = async ({ onProgress }) => {
      onProgress?.({ bytesWritten: payload.byteLength, totalBytes: payload.byteLength });
      return payload;
    };

    const offOrch = listenForDownloadProgress();
    await new Promise((r) => setTimeout(r, 15));

    await startDownload(TRACK);
    for (let i = 0; i < 40 && useLibrary.getState().downloads[TRACK.id]?.status !== "done"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }

    const firstPath = useLibrary.getState().downloads[TRACK.id]?.path;
    expect(firstPath).toBeTruthy();
    expect(mockVfs.has(firstPath!)).toBe(true);
    expect(isDownloaded(TRACK.id)).toBe(true);
    // Completed entry was removed from active & persisted download queue (matching Desktop).
    expect(queueSnapshot().find((r) => r.id === TRACK.id)).toBeUndefined();
    expect(getPersistedDownloadJobs().find((j) => j.track.id === TRACK.id)).toBeUndefined();

    // User deletes the file from disk externally.
    mockVfs.delete(firstPath!);
    expect(isDownloaded(TRACK.id)).toBe(false);

    // Re-downloading starts a real download instead of hitting a stale completed state.
    await startDownload(TRACK);
    for (let i = 0; i < 40 && useLibrary.getState().downloads[TRACK.id]?.status !== "done"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    offOrch();

    const secondPath = useLibrary.getState().downloads[TRACK.id]?.path;
    expect(secondPath).toBeTruthy();
    expect(mockVfs.has(secondPath!)).toBe(true);
    expect(mockRecordedRequests).toHaveLength(2);
  });

  test("failed downloads stay stopped with reason and Retry failed triggers startDownload immediately", async () => {
    jest.useFakeTimers();
    const full = makeBytes(48, 3);
    mockResolveStream.mockResolvedValue({
      url: "https://cdn.example/retry-test",
      mime: "audio/mp4",
      lufs: null,
      headers: { "User-Agent": "UA" },
      itag: 140,
      clen: full.byteLength,
    });

    let succeed = false;
    let calls = 0;
    mockDownloadState.handler = async ({ onProgress }) => {
      calls += 1;
      if (!succeed) throw new Error("network timeout");
      onProgress?.({ bytesWritten: full.byteLength, totalBytes: full.byteLength });
      return full;
    };

    const offOrch = listenForDownloadProgress();
    await jest.advanceTimersByTimeAsync(20);

    await startDownload(TRACK);
    await jest.advanceTimersByTimeAsync(16_000);

    // After 4 bounded attempts, it stops in failed state and never auto-requeues.
    expect(calls).toBe(4);
    expect(isDownloading(TRACK.id)).toBe(false);
    expect(useLibrary.getState().downloads[TRACK.id]?.status).toBe("failed");
    expect(useLibrary.getState().downloads[TRACK.id]?.reason).toBe("network timeout");

    await jest.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(4);

    // Render DownloadsScreen, verify error reason is shown, and press "Retry failed (1)".
    await render(React.createElement(DownloadsScreen));
    expect(screen.getByText("network timeout")).toBeTruthy();
    succeed = true;
    fireEvent.press(screen.getByText("Retry failed (1)"));

    await jest.advanceTimersByTimeAsync(100);
    offOrch();

    expect(calls).toBe(5);
    expect(useLibrary.getState().downloads[TRACK.id]?.status).toBe("done");
    const savedPath = useLibrary.getState().downloads[TRACK.id]!.path!;

    // Verify DownloadsScreen plays saved file offline by passing localPath.
    const playQueueSpy = jest.fn();
    const prevPlayQueue = usePlayer.getState().playQueue;
    usePlayer.setState({ playQueue: playQueueSpy } as never);
    try {
      await render(React.createElement(DownloadsScreen));
      fireEvent.press(screen.getByText("Play"));
      expect(playQueueSpy).toHaveBeenCalledWith(
        [expect.objectContaining({ id: TRACK.id, localPath: savedPath })],
        0,
        "__downloads__"
      );
    } finally {
      usePlayer.setState({ playQueue: prevPlayQueue } as never);
    }
  });
});
