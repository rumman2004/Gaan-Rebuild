import { Platform } from "react-native";
import * as Linking from "expo-linking";
import * as IntentLauncher from "expo-intent-launcher";
import * as FileSystem from "expo-file-system";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as audioBridge from "../src/services/audioBridge";
import { createSha256, sha256Bytes } from "../src/utils/crypto";
import {
  compareVersions,
  parseSha256,
  pickPlatformAsset,
  sha256File,
  type UpdateInfo,
  useUpdater,
} from "../src/services/updater";

const mockVfs = new Map<string, Uint8Array>();

const mockDownload: {
  handler: (opts: {
    url: string;
    dest: { uri: string; write: (b: Uint8Array) => void };
    signal?: AbortSignal;
    onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
  }) => Promise<Uint8Array | null>;
} = {
  handler: async () => new Uint8Array(0),
};

jest.mock("expo-file-system", () => {
  class MockFileHandle {
    private offset = 0;
    private readonly bytes: Uint8Array;
    constructor(uri: string) {
      this.bytes = mockVfs.get(uri) ?? new Uint8Array(0);
    }
    async readBytes(length: number): Promise<Uint8Array> {
      if (this.offset >= this.bytes.length) return new Uint8Array(0);
      const slice = this.bytes.subarray(this.offset, Math.min(this.bytes.length, this.offset + length));
      this.offset += slice.length;
      return slice;
    }
    close(): void {}
  }

  class MockFile {
    uri: string;
    constructor(...args: (string | { uri: string })[]) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      let out = (strs[0] ?? "file:///mock-cache").replace(/\/+$/, "");
      for (const p of strs.slice(1)) {
        const clean = p.replace(/^\/+|\/+$/g, "");
        if (clean) out += `/${clean}`;
      }
      this.uri = out;
    }
    get exists(): boolean {
      return mockVfs.has(this.uri);
    }
    get size(): number {
      return mockVfs.get(this.uri)?.byteLength ?? 0;
    }
    write(content: string | Uint8Array): void {
      const buf = typeof content === "string" ? new TextEncoder().encode(content) : content;
      mockVfs.set(this.uri, buf);
    }
    async bytes(): Promise<Uint8Array> {
      return mockVfs.get(this.uri) ?? new Uint8Array(0);
    }
    open(): MockFileHandle {
      return new MockFileHandle(this.uri);
    }
    async move(dest: MockFile): Promise<void> {
      const buf = mockVfs.get(this.uri);
      if (!buf) throw new Error("source missing");
      mockVfs.set(dest.uri, buf);
      mockVfs.delete(this.uri);
      this.uri = dest.uri;
    }
    delete(): void {
      mockVfs.delete(this.uri);
    }
  }

  class MockDownloadTask {
    readonly url: string;
    readonly dest: MockFile;
    readonly options: {
      signal?: AbortSignal;
      onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
    };
    private cancelled = false;
    constructor(
      url: string,
      dest: MockFile,
      options: { signal?: AbortSignal; onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void } = {}
    ) {
      this.url = url;
      this.dest = dest;
      this.options = options;
    }
    async downloadAsync(): Promise<MockFile | null> {
      const data = await mockDownload.handler({
        url: this.url,
        dest: this.dest,
        signal: this.options.signal,
        onProgress: this.options.onProgress,
      });
      if (this.cancelled || this.options.signal?.aborted) {
        throw new Error("AbortError");
      }
      if (!data) return null;
      this.dest.write(data);
      return this.dest;
    }
    cancel(): void {
      this.cancelled = true;
    }
  }

  return {
    File: MockFile,
    DownloadTask: MockDownloadTask,
    FileMode: { ReadOnly: "r" },
    Paths: { cache: { uri: "file:///mock-cache/" }, document: { uri: "file:///mock-docs/" } },
  };
});

jest.mock("expo-file-system/legacy", () => ({
  getContentUriAsync: jest.fn(async (uri: string) => `content://com.gaan.music.FileSystemFileProvider/${uri.split("/").pop()}`),
}));

jest.mock("expo-intent-launcher", () => ({
  startActivityAsync: jest.fn(async () => ({ resultCode: -1 })),
}));

jest.mock("../src/services/audioBridge", () => ({
  sha256FileNative: jest.fn(async () => null),
  installApkNative: jest.fn(async () => null),
}));

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function makeUpdateInfo(payload: Uint8Array): UpdateInfo {
  return {
    available: true,
    latestVersion: "9.9.9",
    currentVersion: "1.32.1",
    notes: "Bug fixes",
    assetName: "Gaan-Android-9.9.9.apk",
    downloadUrl: "https://github.com/rumman2004/Gaan-Rebuild/releases/download/v9.9.9/Gaan-Android-9.9.9.apk",
    sizeBytes: payload.byteLength,
    sha256: toHex(sha256Bytes(payload)),
    publishedAt: "2026-12-21T00:00:00Z",
  };
}

describe("updater helpers and updateNow flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVfs.clear();
    (Platform as { OS: string }).OS = "android";
    useUpdater.setState({
      status: "idle",
      update: null,
      error: null,
      progress: 0,
      downloadedBytes: 0,
      skippedVersion: null,
    });
  });

  test("compares numeric version segments and accepts a v prefix", () => {
    expect(compareVersions("1.10", "1.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.1")).toBe(-1);
    expect(compareVersions("v1.32", "1.32.0")).toBe(0);
    expect(compareVersions("not-a-version", "1.0")).toBeNull();
  });

  test("selects only the exact platform release asset", () => {
    const assets = [
      { name: "source.zip", browser_download_url: "https://example.test/source.zip" },
      { name: "Gaan-Android-1.32.apk", browser_download_url: "https://example.test/app.apk" },
      { name: "Gaan-IOS-1.32.1.ipa", browser_download_url: "https://example.test/app.ipa" },
    ];
    expect(pickPlatformAsset(assets, "android")?.name).toBe("Gaan-Android-1.32.apk");
    expect(pickPlatformAsset(assets, "ios")?.name).toBe("Gaan-IOS-1.32.1.ipa");
    expect(pickPlatformAsset([{ name: "Gaan-iOS-1.32.ipa", browser_download_url: "https://example.test" }], "ios")).toBeNull();
    expect(pickPlatformAsset([], "android")).toBeNull();
  });

  test("parses the SHA256SUMS sidecar only for the matching binary", () => {
    const line = `${"a".repeat(64)}  Gaan-Android-1.32.apk\n`;
    expect(parseSha256(line, "Gaan-Android-1.32.apk")).toBe("a".repeat(64));
    expect(parseSha256(line, "Gaan-IOS-1.32.ipa")).toBeNull();
    expect(parseSha256("invalid  app.apk", "app.apk")).toBeNull();
  });

  test("createSha256 produces identical digest across arbitrary multi-chunk updates", () => {
    const data = new Uint8Array(200_000);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) & 0xff;
    const oneShot = toHex(sha256Bytes(data));

    const hasher = createSha256();
    hasher.update(data.subarray(0, 17));
    hasher.update(data.subarray(17, 64));
    hasher.update(data.subarray(64, 65_555));
    hasher.update(data.subarray(65_555));
    expect(hasher.digestHex()).toBe(oneShot);
  });

  test("sha256File hashes streamed file chunks when native sha256FileNative is unavailable", async () => {
    const payload = new Uint8Array(300_000);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 13 + 3) & 0xff;
    const file = new FileSystem.File("file:///mock-cache/streamed.apk");
    file.write(payload);

    const actual = await sha256File(file.uri);
    expect(actual).toBe(toHex(sha256Bytes(payload)));
    expect(audioBridge.sha256FileNative).toHaveBeenCalledWith(file.uri);
  });

  test("updateNow downloads APK, verifies SHA-256, launches native Android installer, and never opens browser", async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const info = makeUpdateInfo(payload);
    useUpdater.setState({ status: "available", update: info });

    mockDownload.handler = async ({ onProgress }) => {
      onProgress?.({ bytesWritten: 4, totalBytes: 8 });
      onProgress?.({ bytesWritten: 8, totalBytes: 8 });
      return payload;
    };
    jest.spyOn(audioBridge, "installApkNative").mockResolvedValueOnce({ status: "launched" });
    const openSpy = jest.spyOn(Linking, "openURL");

    await useUpdater.getState().updateNow();

    expect(audioBridge.installApkNative).toHaveBeenCalledWith("file:///mock-cache/Gaan-Android-9.9.9.apk");
    expect(openSpy).not.toHaveBeenCalled();
    expect(useUpdater.getState().status).toBe("idle");
    expect(useUpdater.getState().error).toBeNull();
  });

  test("updateNow reuses verified cached APK after user grants install permission without re-downloading", async () => {
    const payload = new Uint8Array([10, 20, 30, 40, 50]);
    const info = makeUpdateInfo(payload);
    useUpdater.setState({ status: "available", update: info });

    const downloadMock = jest.fn(async () => payload);
    mockDownload.handler = downloadMock;

    const installSpy = jest
      .spyOn(audioBridge, "installApkNative")
      .mockResolvedValueOnce({ status: "needs_permission" })
      .mockResolvedValueOnce({ status: "launched" });
    const openSpy = jest.spyOn(Linking, "openURL");

    await expect(useUpdater.getState().updateNow()).rejects.toThrow(/Allow GAAN to install unknown apps/i);
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
    expect(useUpdater.getState().status).toBe("error");

    // Second tap after returning from Android settings reuses cached APK without re-downloading.
    await useUpdater.getState().updateNow();
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(installSpy).toHaveBeenCalledTimes(2);
    expect(openSpy).not.toHaveBeenCalled();
    expect(useUpdater.getState().status).toBe("idle");
  });

  test("updateNow falls back to IntentLauncher with FLAG_GRANT_READ_URI_PERMISSION only (no NEW_TASK) when native installApk is unavailable", async () => {
    const payload = new Uint8Array([9, 8, 7, 6]);
    const info = makeUpdateInfo(payload);
    useUpdater.setState({ status: "available", update: info });
    mockDownload.handler = async () => payload;

    jest.spyOn(audioBridge, "installApkNative").mockResolvedValueOnce(null);
    const openSpy = jest.spyOn(Linking, "openURL");

    await useUpdater.getState().updateNow();

    expect(FileSystemLegacy.getContentUriAsync).toHaveBeenCalledWith("file:///mock-cache/Gaan-Android-9.9.9.apk");
    expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith("android.intent.action.VIEW", {
      data: "content://com.gaan.music.FileSystemFileProvider/Gaan-Android-9.9.9.apk",
      type: "application/vnd.android.package-archive",
      flags: 1,
    });
    expect(openSpy).not.toHaveBeenCalled();
  });

  test("updateNow does not open browser on HTTP failure, SHA-256 mismatch, or user cancel", async () => {
    const payload = new Uint8Array([11, 22, 33, 44]);
    const info = makeUpdateInfo(payload);
    const openSpy = jest.spyOn(Linking, "openURL");

    // 1. Download HTTP error
    useUpdater.setState({ status: "available", update: info });
    mockDownload.handler = async () => {
      throw new Error("HTTP 502");
    };
    await expect(useUpdater.getState().updateNow()).rejects.toThrow("HTTP 502");
    expect(openSpy).not.toHaveBeenCalled();
    expect(useUpdater.getState().status).toBe("error");

    // 2. SHA-256 mismatch cleans up corrupt file and does not open browser
    useUpdater.setState({ status: "available", update: info });
    mockDownload.handler = async () => new Uint8Array([99, 99, 99, 99]);
    await expect(useUpdater.getState().updateNow()).rejects.toThrow(/SHA-256 verification failed/);
    expect(openSpy).not.toHaveBeenCalled();
    expect(mockVfs.has("file:///mock-cache/Gaan-Android-9.9.9.apk.part")).toBe(false);

    // 3. Cancel download resets cleanly to available without opening browser or showing error
    useUpdater.setState({ status: "available", update: info });
    let releaseDownload!: () => void;
    mockDownload.handler = () =>
      new Promise<Uint8Array | null>((resolve) => {
        releaseDownload = () => resolve(null);
      });
    const pending = useUpdater.getState().updateNow();
    await Promise.resolve();
    await useUpdater.getState().cancelDownload();
    releaseDownload();
    await pending;
    expect(openSpy).not.toHaveBeenCalled();
    expect(useUpdater.getState().status).toBe("available");
    expect(useUpdater.getState().error).toBeNull();
  });
});
