/**
 * Native audio engine & platform media bridge (`modules/gaan-audio`).
 * Provides dual-deck crossfade, 10-band EQ + auto headroom limiter, skip-silence,
 * pitch-preserving speed control, ReplayGain/LUFS scaling, 32-band FFT spectrum,
 * Lockscreen/Notification controls, audio routing, native tag extraction, and
 * native HttpOnly cookie reader for Spotify authentication.
 */
import { requireOptionalNativeModule } from "expo-modules-core";

export interface ExtractedAudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  duration?: number;
  codec?: string;
  gainDb?: number;
  lyrics?: string;
  artworkBase64?: string;
  artworkExt?: "jpg" | "png";
}

export interface AudioOutputDevice {
  id: string;
  name: string;
  type: "speaker" | "bluetooth" | "wired" | "airplay" | "other";
  active: boolean;
}

export interface PlaybackProgressEvent {
  position: number;
  duration: number;
  deck: "A" | "B";
  playing: boolean;
}

export interface RemoteMediaActionEvent {
  action: "play" | "pause" | "toggle" | "next" | "previous" | "stop" | "seek" | "resumeRequested";
  seekTime?: number;
}

export interface FftBinsEvent {
  bins: number[];
}

export interface NativeMediaMetadata {
  title: string;
  artist: string;
  album: string;
  artworkUri?: string;
  duration: number;
}

export interface NativeTrackAnalysis {
  head: number;
  tail: number;
  lufs: number | null;
  onset: number | null;
  intro: { bpm: number; at: number } | null;
  outro: { bpm: number; at: number } | null;
}

export interface ApkInstallResult {
  status: "launched" | "needs_permission" | "error";
  message?: string;
}

interface GaanAudioNativeModule {
  load(deck: string, uri: string, headers: Record<string, string>, startSec: number): Promise<void>;
  play(deck: string): Promise<void>;
  pause(deck: string): Promise<void>;
  stop(deck: string): Promise<void>;
  seek(deck: string, sec: number): Promise<void>;
  setDeckVolume(deck: string, volume: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  setEq(enabled: boolean, gains: number[], autoHeadroom: boolean): Promise<void>;
  setSkipSilence(enabled: boolean): Promise<void>;
  setNowPlaying(meta: NativeMediaMetadata | null, playing: boolean, position: number): Promise<void>;
  setDownloadForeground?(active: boolean, title: string): Promise<void>;
  getOutputDevices(): Promise<AudioOutputDevice[]>;
  setOutputDevice(deviceId: string): Promise<boolean>;
  showAirPlayPicker(): Promise<void>;
  extractMetadata(uri: string): Promise<ExtractedAudioMetadata | null>;
  getCookiesForUrl(url: string): Promise<Record<string, string>>;
  clearWebCookies(domain: string): Promise<void>;
  playToneBurst?(assetUri: string): Promise<void>;
  sampleImageRgba?(uri: string, size: number): Promise<string | null>;
  analyzeTrackUri?(uri: string, headers: Record<string, string>, durationSec: number): Promise<NativeTrackAnalysis | null>;
  sha256File?(uri: string): Promise<string | null>;
  installApk?(uri: string): Promise<ApkInstallResult | null>;
  addListener?(eventName: string, listener: (event: any) => void): { remove: () => void };
}

const native: GaanAudioNativeModule | null = (() => {
  try {
    return requireOptionalNativeModule<GaanAudioNativeModule>("GaanAudio");
  } catch {
    return null;
  }
})();

export function hasNativeAudio(): boolean {
  return native !== null;
}

export async function loadNativeDeck(
  deck: "A" | "B",
  uri: string,
  headers: Record<string, string> = {},
  startSec = 0
): Promise<void> {
  if (native) await native.load(deck, uri, headers, startSec);
}

export async function playNativeDeck(deck: "A" | "B"): Promise<void> {
  if (native) await native.play(deck);
}

export async function pauseNativeDeck(deck: "A" | "B"): Promise<void> {
  if (native) await native.pause(deck);
}

export async function stopNativeDeck(deck: "A" | "B"): Promise<void> {
  if (native) await native.stop(deck);
}

export async function seekNativeDeck(deck: "A" | "B", sec: number): Promise<void> {
  if (native) await native.seek(deck, Math.max(0, sec));
}

export async function setNativeDeckVolume(deck: "A" | "B", volume: number): Promise<void> {
  if (native) await native.setDeckVolume(deck, Math.max(0, Math.min(1, volume)));
}

export async function setNativePlaybackRate(rate: number): Promise<void> {
  if (native) await native.setPlaybackRate(Math.max(0.5, Math.min(2, rate)));
}

export async function setNativeEq(enabled: boolean, gains: number[], autoHeadroom: boolean): Promise<void> {
  if (native) await native.setEq(enabled, gains, autoHeadroom);
}

export async function setNativeSkipSilence(enabled: boolean): Promise<void> {
  if (native) await native.setSkipSilence(enabled);
}

export async function updateNativeNowPlaying(
  meta: NativeMediaMetadata | null,
  playing: boolean,
  position: number
): Promise<void> {
  if (native) await native.setNowPlaying(meta, playing, position);
}

export async function setNativeDownloadForeground(active: boolean, title = ""): Promise<void> {
  if (!native || typeof native.setDownloadForeground !== "function") return;
  try {
    await native.setDownloadForeground(active, title);
  } catch {
    /* ignore on unsupported OS / background start restriction */
  }
}

export async function listAudioOutputDevices(): Promise<AudioOutputDevice[]> {
  if (!native) return [{ id: "default", name: "Phone Speaker / Default", type: "speaker", active: true }];
  try {
    return await native.getOutputDevices();
  } catch {
    return [{ id: "default", name: "Phone Speaker / Default", type: "speaker", active: true }];
  }
}

export async function selectAudioOutputDevice(deviceId: string): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.setOutputDevice(deviceId);
  } catch {
    return false;
  }
}

export async function openAirPlayRoutePicker(): Promise<void> {
  if (native) {
    try {
      await native.showAirPlayPicker();
    } catch {
      /* Android no-op */
    }
  }
}

export async function extractAudioMetadata(uri: string): Promise<ExtractedAudioMetadata | null> {
  if (!native) return null;
  try {
    return await native.extractMetadata(uri);
  } catch {
    return null;
  }
}

export async function readWebViewCookies(url: string): Promise<Record<string, string>> {
  if (!native) return {};
  try {
    return (await native.getCookiesForUrl(url)) ?? {};
  } catch {
    return {};
  }
}

export async function clearWebViewCookies(domain: string): Promise<void> {
  if (!native) return;
  try {
    await native.clearWebCookies(domain);
  } catch {
    /* ignore */
  }
}

export async function playIntroSoundAsset(assetUri: string): Promise<void> {
  if (native?.playToneBurst) {
    await native.playToneBurst(assetUri).catch(() => undefined);
  }
}

export async function sampleImageRgbaBase64(uri: string, size = 64): Promise<string | null> {
  if (!native?.sampleImageRgba) return null;
  try {
    return await native.sampleImageRgba(uri, size);
  } catch {
    return null;
  }
}

export async function analyzeTrackNative(
  uri: string,
  headers: Record<string, string> = {},
  durationSec = 0
): Promise<NativeTrackAnalysis | null> {
  if (!native?.analyzeTrackUri) return null;
  try {
    return await native.analyzeTrackUri(uri, headers, durationSec);
  } catch {
    return null;
  }
}

export async function sha256FileNative(uri: string): Promise<string | null> {
  if (!native?.sha256File) return null;
  try {
    return await native.sha256File(uri);
  } catch {
    return null;
  }
}

export async function installApkNative(uri: string): Promise<ApkInstallResult | null> {
  if (!native?.installApk) return null;
  try {
    return await native.installApk(uri);
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Could not launch the Android package installer.",
    };
  }
}

export function subscribeAudioEvent<T = any>(
  eventName: "onProgress" | "onEnded" | "onError" | "onRemoteAction" | "onFftBins" | "onDeviceChange",
  listener: (payload: T) => void
): () => void {
  if (!native?.addListener) return () => {};
  const sub = native.addListener(eventName, listener);
  return () => sub?.remove();
}
