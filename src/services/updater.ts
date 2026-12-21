import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import { DownloadTask, File, FileMode, Paths } from "expo-file-system";
import * as FileSystemLegacy from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";
import * as Linking from "expo-linking";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import pkg from "../../package.json";
import { createSha256 } from "../utils/crypto";
import { installApkNative, sha256FileNative } from "./audioBridge";

const API_LATEST = "https://api.github.com/repos/rumman2004/Gaan-Rebuild/releases/latest";
export const DOWNLOAD_PAGE = "https://github.com/rumman2004/Gaan-Rebuild/releases/latest";
const SKIP_KEY = "gaan:update:skip-version";
const LAST_CHECK_KEY = "gaan:update:last-check";
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const ANDROID_PACKAGE = Constants.expoConfig?.android?.package || "com.gaan.music";
const SHA256_CHUNK_BYTES = 262_144;
export const CURRENT_APP_VERSION = String(pkg.version || Constants.expoConfig?.version || "0.0");

export interface UpdateInfo {
  available: boolean;
  latestVersion: string;
  currentVersion: string;
  notes: string;
  assetName: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256: string;
  publishedAt: string | null;
}

type Status = "idle" | "checking" | "current" | "available" | "downloading" | "error";
interface UpdaterState {
  status: Status;
  update: UpdateInfo | null;
  error: string | null;
  progress: number;
  downloadedBytes: number;
  skippedVersion: string | null;
  checkForUpdates(force?: boolean): Promise<void>;
  skipThisVersion(): Promise<void>;
  later(): void;
  updateNow(): Promise<void>;
  cancelDownload(): Promise<void>;
}

let activeTask: DownloadTask | null = null;
let activeAbort: AbortController | null = null;
let activePartFile: File | null = null;
let cancelRequested = false;
let initialized = false;
let inFlightCheck: Promise<void> | null = null;

export function compareVersions(left: string, right: string): number | null {
  const parse = (v: string): number[] | null => {
    const clean = v.trim().replace(/^[vV]/, "");
    if (!/^\d+(\.\d+)*$/.test(clean)) return null;
    return clean.split(".").map(Number);
  };
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) return null;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

export function parseSha256(text: string, expectedName?: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const match = /^([a-f\d]{64})\s+\*?(.+?)\s*$/i.exec(line);
    if (match && (!expectedName || match[2] === expectedName)) return match[1].toLowerCase();
  }
  return null;
}

export function pickPlatformAsset(assets: any[], platform: "android" | "ios"): any | null {
  const pattern = platform === "android"
    ? /^Gaan-Android-\d+(?:\.\d+)+\.apk$/
    : /^Gaan-IOS-\d+(?:\.\d+)+\.ipa$/;
  return assets.find((asset) => pattern.test(String(asset?.name ?? "")) && typeof asset?.browser_download_url === "string") ?? null;
}

async function fetchRelease(): Promise<UpdateInfo | null> {
  const response = await fetch(API_LATEST, {
    headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (response.status === 403) {
    const remaining = response.headers.get("x-ratelimit-remaining");
    throw new Error(remaining === "0" ? "GitHub update checks are rate limited. Try again later." : "GitHub denied the update check (403).");
  }
  if (response.status === 404) throw new Error("No public stable release was found.");
  if (!response.ok) throw new Error(`GitHub update check failed (HTTP ${response.status}).`);
  const release = await response.json();
  const latestVersion = String(release?.tag_name ?? "").replace(/^[vV]/, "");
  const comparison = compareVersions(latestVersion, CURRENT_APP_VERSION);
  if (comparison === null) throw new Error("The latest release has an invalid version tag.");
  if (comparison <= 0) return null;
  const platform = Platform.OS === "ios" ? "ios" : "android";
  const asset = pickPlatformAsset(release.assets ?? [], platform);
  if (!asset) return null;

  let sha256 = typeof asset.digest === "string" ? asset.digest.replace(/^sha256:/i, "").toLowerCase() : "";
  if (!/^[a-f\d]{64}$/.test(sha256)) {
    const sidecar = (release.assets ?? []).find((entry: any) => entry.name === `${asset.name}.sha256`);
    if (sidecar?.browser_download_url) {
      const checksumResponse = await fetch(sidecar.browser_download_url);
      if (checksumResponse.ok) sha256 = parseSha256(await checksumResponse.text(), asset.name) ?? "";
    }
  }
  if (!/^[a-f\d]{64}$/.test(sha256)) throw new Error(`Release is missing a valid SHA-256 for ${asset.name}.`);
  return {
    available: true,
    latestVersion,
    currentVersion: CURRENT_APP_VERSION,
    notes: String(release.body ?? "No release notes provided."),
    assetName: asset.name,
    downloadUrl: asset.browser_download_url,
    sizeBytes: Number(asset.size) || 0,
    sha256,
    publishedAt: release.published_at ?? null,
  };
}

/**
 * Computes lowercase SHA-256 hex for a local file without loading the entire APK/IPA
 * as Base64 into JS memory (prevents OOM crashes on 80-120 MB release packages).
 */
export async function sha256File(uri: string): Promise<string> {
  const nativeDigest = await sha256FileNative(uri);
  if (nativeDigest && /^[a-f\d]{64}$/i.test(nativeDigest)) {
    return nativeDigest.toLowerCase();
  }
  const file = new File(uri);
  const hasher = createSha256();
  if (typeof file.open === "function") {
    const handle = file.open(FileMode.ReadOnly);
    try {
      while (true) {
        const chunk = await handle.readBytes(SHA256_CHUNK_BYTES);
        if (!chunk || chunk.length === 0) break;
        hasher.update(chunk);
      }
      return hasher.digestHex();
    } finally {
      handle.close();
    }
  }
  const bytes = await file.bytes();
  hasher.update(bytes);
  return hasher.digestHex();
}

async function hasVerifiedCachedUpdate(file: File, update: UpdateInfo): Promise<boolean> {
  try {
    if (!file.exists) return false;
    const size = file.size ?? 0;
    if (size <= 0 || (update.sizeBytes > 0 && size !== update.sizeBytes)) return false;
    const digest = await sha256File(file.uri);
    return digest === update.sha256;
  } catch {
    return false;
  }
}

async function installAndroidUpdate(fileUri: string): Promise<void> {
  const nativeResult = await installApkNative(fileUri);
  if (nativeResult) {
    if (nativeResult.status === "launched") return;
    if (nativeResult.status === "needs_permission") {
      throw new Error("Allow GAAN to install unknown apps in Android settings, then tap Update now again.");
    }
    throw new Error(nativeResult.message || "Android could not open the package installer.");
  }

  // Fallback when running updated JS over an older native binary without `installApkNative`.
  const contentUri = await FileSystemLegacy.getContentUriAsync(fileUri);
  try {
    // FLAG_GRANT_READ_URI_PERMISSION (1) only; do not combine FLAG_ACTIVITY_NEW_TASK with
    // ExpoIntentLauncher's startActivityForResult or Android immediately cancels the result.
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
      data: contentUri,
      type: "application/vnd.android.package-archive",
      flags: 1,
    });
  } catch {
    try {
      await IntentLauncher.startActivityAsync("android.settings.MANAGE_UNKNOWN_APP_SOURCES", {
        data: `package:${ANDROID_PACKAGE}`,
      });
      throw new Error("Allow GAAN to install unknown apps in Android settings, then tap Update now again.");
    } catch (permissionError) {
      if (permissionError instanceof Error && permissionError.message.includes("Allow GAAN")) throw permissionError;
      throw new Error("Android could not open the package installer. Try downloading in browser.");
    }
  }
}

async function check(set: (state: Partial<UpdaterState>) => void, get: () => UpdaterState, force: boolean): Promise<void> {
  set({ status: "checking", error: null });
  try {
    const [lastChecked, skipped] = await Promise.all([
      AsyncStorage.getItem(LAST_CHECK_KEY),
      AsyncStorage.getItem(SKIP_KEY),
    ]);
    const last = Number(lastChecked) || 0;
    if (!force && Date.now() - last < CHECK_INTERVAL) {
      const existing = get().update;
      if (existing && existing.latestVersion !== skipped) set({ status: "available", update: existing });
      else set({ status: "current", update: null });
      return;
    }
    const update = await fetchRelease();
    await AsyncStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    if (!update || update.latestVersion === skipped) set({ status: "current", update: null });
    else set({ status: "available", update, error: null });
  } catch (error) {
    set({ status: "error", error: error instanceof Error ? error.message : "Could not check for updates." });
  }
}

function deleteQuietly(file: File | null | undefined): void {
  if (!file) return;
  try {
    if (file.exists) file.delete();
  } catch {
    /* ignore cleanup errors */
  }
}

export const useUpdater = create<UpdaterState>((set, get) => ({
  status: "idle",
  update: null,
  error: null,
  progress: 0,
  downloadedBytes: 0,
  skippedVersion: null,
  checkForUpdates: async (force = false) => {
    if (inFlightCheck) return inFlightCheck;
    const request = check(set, get, force);
    inFlightCheck = request;
    try {
      await request;
    } finally {
      if (inFlightCheck === request) inFlightCheck = null;
    }
  },
  skipThisVersion: async () => {
    const version = get().update?.latestVersion;
    if (version) await AsyncStorage.setItem(SKIP_KEY, version);
    set({ status: "current", update: null, skippedVersion: version ?? null });
  },
  later: () => set({ status: "idle", update: null }),
  updateNow: async () => {
    const update = get().update;
    if (!update) return;
    if (activeTask || get().status === "downloading") return;

    const destFile = new File(Paths.cache, update.assetName);
    const partFile = new File(Paths.cache, `${update.assetName}.part`);
    let pendingPartFile: File | null = partFile;
    cancelRequested = false;
    activePartFile = partFile;
    set({ status: "downloading", progress: 0, downloadedBytes: 0, error: null });

    try {
      // Reuse an already downloaded & verified package (e.g. after returning from Android settings).
      if (await hasVerifiedCachedUpdate(destFile, update)) {
        const readySize = destFile.size ?? update.sizeBytes;
        pendingPartFile = null;
        set({ progress: 1, downloadedBytes: readySize });
      } else {
        deleteQuietly(destFile);
        deleteQuietly(partFile);

        const ctrl = new AbortController();
        activeAbort = ctrl;
        const task = new DownloadTask(update.downloadUrl, partFile, {
          signal: ctrl.signal,
          onProgress: ({ bytesWritten, totalBytes }) => {
            const expected = totalBytes > 0 ? totalBytes : update.sizeBytes;
            const progress = expected > 0 ? Math.min(1, bytesWritten / expected) : 0;
            set({ progress, downloadedBytes: bytesWritten });
          },
        });
        activeTask = task;

        const completedFile = await task.downloadAsync();
        activeTask = null;
        activeAbort = null;

        if (cancelRequested) {
          deleteQuietly(partFile);
          set({ status: "available", progress: 0, downloadedBytes: 0, error: null });
          return;
        }
        if (!completedFile || !partFile.exists || (partFile.size ?? 0) <= 0) {
          throw new Error("The download did not produce a valid file.");
        }

        const actual = await sha256File(partFile.uri);
        if (actual !== update.sha256) {
          deleteQuietly(partFile);
          throw new Error("SHA-256 verification failed. The downloaded file was deleted.");
        }

        deleteQuietly(destFile);
        await partFile.move(destFile);
        pendingPartFile = null;
      }
      activePartFile = null;

      if (Platform.OS === "android") {
        await installAndroidUpdate(destFile.uri);
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(destFile.uri, {
          mimeType: "application/octet-stream",
          dialogTitle: "Send GAAN IPA to your sideloading app",
        });
      } else {
        throw new Error("The iOS share sheet is unavailable. Open the release in your browser instead.");
      }

      set({ status: "idle", error: null });
    } catch (error) {
      const wasCancelled = cancelRequested;
      activeTask = null;
      activeAbort = null;
      deleteQuietly(pendingPartFile);
      activePartFile = null;
      cancelRequested = false;

      if (wasCancelled) {
        set({ status: "available", progress: 0, downloadedBytes: 0, error: null });
        return;
      }

      set({
        status: "error",
        error: error instanceof Error ? error.message : "Could not download the update.",
      });
      throw error;
    }
  },
  cancelDownload: async () => {
    cancelRequested = true;
    activeAbort?.abort();
    try {
      activeTask?.cancel();
    } catch {
      /* ignore cancel race */
    }
    activeTask = null;
    activeAbort = null;
    deleteQuietly(activePartFile);
    activePartFile = null;
    set({ status: "available", progress: 0, downloadedBytes: 0, error: null });
  },
}));

export function initializeUpdater(): () => void {
  if (initialized) return () => undefined;
  initialized = true;
  void AsyncStorage.getItem(SKIP_KEY).then((skippedVersion) => setSkipped(skippedVersion)).catch(() => undefined);
  void useUpdater.getState().checkForUpdates();
  let foregroundChecked = false;
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      if (foregroundChecked) return;
      foregroundChecked = true;
      setTimeout(() => { foregroundChecked = false; }, 60_000);
      void useUpdater.getState().checkForUpdates();
    }
  });
  return () => {
    subscription.remove();
    initialized = false;
  };
}

function setSkipped(skippedVersion: string | null): void {
  useUpdater.setState({ skippedVersion });
}

export function openLatestRelease(): Promise<void> {
  const update = useUpdater.getState().update;
  return Linking.openURL(update?.downloadUrl || DOWNLOAD_PAGE).then(() => undefined);
}
