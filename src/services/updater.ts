import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";
import * as Linking from "expo-linking";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import pkg from "../../package.json";

const API_LATEST = "https://api.github.com/repos/rumman2004/Gaan-Rebuild/releases/latest";
export const DOWNLOAD_PAGE = "https://github.com/rumman2004/Gaan-Rebuild/releases/latest";
const SKIP_KEY = "gaan:update:skip-version";
const LAST_CHECK_KEY = "gaan:update:last-check";
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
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

let downloadTask: FileSystem.DownloadResumable | null = null;
let initialized = false;
let activeDownloadUri: string | null = null;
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

async function sha256File(uri: string): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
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
    const dir = FileSystem.cacheDirectory;
    if (!dir) throw new Error("App cache storage is unavailable.");
    const uri = `${dir}${update.assetName}`;
    activeDownloadUri = uri;
    set({ status: "downloading", progress: 0, downloadedBytes: 0, error: null });
    try {
      downloadTask = FileSystem.createDownloadResumable(update.downloadUrl, uri, {}, (event) => {
        const downloadedBytes = event.totalBytesWritten;
        const progress = event.totalBytesExpectedToWrite > 0
          ? Math.min(1, downloadedBytes / event.totalBytesExpectedToWrite)
          : 0;
        set({ progress, downloadedBytes });
      });
      const result = await downloadTask.downloadAsync();
      downloadTask = null;
      if (!result?.uri) throw new Error("The download did not produce a file.");
      const actual = await sha256File(result.uri);
      if (actual !== update.sha256) {
        await FileSystem.deleteAsync(result.uri, { idempotent: true });
        throw new Error("SHA-256 verification failed. The downloaded file was deleted.");
      }
      if (Platform.OS === "android") {
        const contentUri = await FileSystem.getContentUriAsync(result.uri);
        try {
          await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
            data: contentUri,
            type: "application/vnd.android.package-archive",
            flags: 268435457,
          });
        } catch {
          try {
            await IntentLauncher.startActivityAsync("android.settings.MANAGE_UNKNOWN_APP_SOURCES", { data: "package:com.gaan.music" });
            throw new Error("Allow GAAN to install unknown apps in Android settings, then tap Update now again.");
          } catch (permissionError) {
            if (permissionError instanceof Error && permissionError.message.includes("Allow GAAN")) throw permissionError;
            await Linking.openURL(update.downloadUrl).catch(() => undefined);
            throw new Error("Android could not open the package installer. Open the downloaded APK from Files.");
          }
        }
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(result.uri, { mimeType: "application/octet-stream", dialogTitle: "Send GAAN IPA to your sideloading app" });
      } else {
        throw new Error("The iOS share sheet is unavailable. Open the release asset in Safari instead.");
      }
      set({ status: "idle" });
      activeDownloadUri = null;
    } catch (error) {
      downloadTask = null;
      activeDownloadUri = null;
      if (!(error instanceof Error && error.message.includes("SHA-256 verification failed"))) {
        await Linking.openURL(update.downloadUrl).catch(() => undefined);
      }
      set({ status: "error", error: error instanceof Error ? error.message : "Could not download the update." });
      throw error;
    }
  },
  cancelDownload: async () => {
    await downloadTask?.pauseAsync().catch(() => undefined);
    downloadTask = null;
    if (activeDownloadUri) await FileSystem.deleteAsync(activeDownloadUri, { idempotent: true }).catch(() => undefined);
    activeDownloadUri = null;
    set({ status: "available", progress: 0, downloadedBytes: 0 });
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
  return update ? import("expo-linking").then(({ openURL }) => openURL(update.downloadUrl).then(() => undefined)) : Promise.resolve();
}
