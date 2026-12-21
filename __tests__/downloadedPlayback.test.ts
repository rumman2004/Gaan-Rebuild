/**
 * Regression tests: playing already-downloaded tracks from anywhere in the app
 * (Liked Songs, Playlists, Home, Search, Library Downloads card, Up Next, Crossfade)
 * must resolve the offline file in `useLibrary.downloads` directly instead of calling
 * `resolveStream()` over the network.
 */
import { AppState } from "react-native";
import { File } from "expo-file-system";
import { engineBoot, resolveLocalAudioSource } from "../src/services/audio";
import * as musicSvc from "../src/services/musicService";
import { useLibrary } from "../src/store/library";
import { usePlayer } from "../src/store/player";
import { useSettings } from "../src/store/settings";
import { useUI } from "../src/store/ui";
import type { Track } from "../src/types";

const eventListeners: Record<string, ((ev: any) => void)[]> = {};
const callOrder: string[] = [];

const mockLoadNativeDeck = jest.fn(
  async (_deck: string, _uri: string, _headers: Record<string, string>, _startSec: number) => {
    callOrder.push("loadNativeDeck");
  }
);
const mockPlayNativeDeck = jest.fn(async (_deck: string) => {
  callOrder.push("playNativeDeck");
});
const mockAnalyzeTrackNative = jest.fn(async () => {
  callOrder.push("analyzeTrackNative");
  return { head: 0.1, tail: 0.2, lufs: -13.5, onset: 0.5, intro: null, outro: null };
});

jest.mock("../src/services/audioBridge", () => ({
  __esModule: true,
  hasNativeAudio: () => true,
  subscribeAudioEvent: (event: string, listener: (ev: any) => void) => {
    (eventListeners[event] = eventListeners[event] || []).push(listener);
    return () => {};
  },
  loadNativeDeck: (deck: string, uri: string, headers: Record<string, string>, startSec: number) =>
    mockLoadNativeDeck(deck, uri, headers, startSec),
  playNativeDeck: (deck: string) => mockPlayNativeDeck(deck),
  pauseNativeDeck: jest.fn(async () => {}),
  stopNativeDeck: jest.fn(async () => {}),
  seekNativeDeck: jest.fn(async () => {}),
  setNativeDeckVolume: jest.fn(async () => {}),
  setNativePlaybackRate: jest.fn(async () => {}),
  setNativeEq: jest.fn(async () => {}),
  setNativeSkipSilence: jest.fn(async () => {}),
  updateNativeNowPlaying: jest.fn(async () => {}),
  listAudioOutputDevices: jest.fn(async () => []),
  selectAudioOutputDevice: jest.fn(async () => true),
  analyzeTrackNative: () => mockAnalyzeTrackNative(),
}));

const flush = async (ticks = 12) => {
  for (let i = 0; i < ticks; i++) await Promise.resolve();
};

const emitEvent = (event: string, payload: unknown) => {
  for (const listener of eventListeners[event] ?? []) listener(payload);
};

function makeSavedTrack(id: string, filename: string, duration = 180): { track: Track; path: string } {
  const track: Track = { id, title: `Song ${id}`, artist: "Artist", duration, thumb: "" };
  const file = new File("file:///mock-docs/GAAN Downloads", filename);
  file.write("mock-m4a-bytes");
  useLibrary.getState().setDownload(id, {
    track,
    path: file.uri,
    status: "done",
    progress: 1,
    downloaded: 14,
    total: 14,
  });
  return { track, path: file.uri };
}

describe("downloaded song local playback", () => {
  beforeAll(() => {
    (AppState as unknown as { currentState: string }).currentState = "active";
    engineBoot();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    callOrder.length = 0;
    useLibrary.setState({ downloads: {} });
    useSettings.setState({
      crossfadeSeconds: 0,
      smartFade: false,
      skipSilence: false,
      loudnessLevel: "off",
    });
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      position: 0,
      duration: 0,
      buffering: false,
      error: null,
      repeat: "off",
      shuffle: false,
    });
  });

  afterEach(async () => {
    usePlayer.setState({ queue: [], index: 0, playing: false, position: 0 });
    await new Promise((r) => setTimeout(r, 200));
    jest.restoreAllMocks();
  });

  test("plays already-downloaded song without localPath directly from disk with zero resolveStream calls", async () => {
    const { track, path } = makeSavedTrack("yt-liked-1", "Artist - Song 1.m4a");
    const resolveSpy = jest.spyOn(musicSvc, "resolveStream").mockRejectedValue(new Error("should not call network"));

    expect(resolveLocalAudioSource(track)).toEqual({ uri: path, kind: "downloaded" });

    // Caller passes raw track without localPath (same as Liked Songs, Playlists, Search, Home, Library card)
    usePlayer.getState().playQueue([track], 0, "__liked__");
    await flush();

    expect(resolveSpy).not.toHaveBeenCalled();
    expect(mockLoadNativeDeck).toHaveBeenCalledWith("A", path, {}, 0);
    expect(mockPlayNativeDeck).toHaveBeenCalledWith("A");
    expect(usePlayer.getState().buffering).toBe(false);
  });

  test("prefetchLoudness skips resolveStream when upNext track is already downloaded", async () => {
    const s1 = makeSavedTrack("yt-q-1", "One.m4a");
    const s2 = makeSavedTrack("yt-q-2", "Two.m4a");
    const resolveSpy = jest.spyOn(musicSvc, "resolveStream").mockRejectedValue(new Error("should not resolve upNext"));

    usePlayer.getState().playQueue([s1.track, s2.track], 0, "__playlists__");
    await flush();

    expect(resolveSpy).not.toHaveBeenCalled();
    expect(mockLoadNativeDeck).toHaveBeenCalledWith("A", s1.path, {}, 0);
  });

  test("crossfade beginFade loads standby deck from downloaded file without resolveStream", async () => {
    const s1 = makeSavedTrack("yt-fade-1", "Fade One.m4a", 200);
    const s2 = makeSavedTrack("yt-fade-2", "Fade Two.m4a", 200);
    useSettings.setState({ crossfadeSeconds: 5, smartFade: false, skipSilence: false });
    const resolveSpy = jest
      .spyOn(musicSvc, "resolveStream")
      .mockRejectedValue(new Error("should not resolve fade target"));

    usePlayer.getState().playQueue([s1.track, s2.track], 0);
    await flush();
    expect(mockLoadNativeDeck).toHaveBeenCalledWith("A", s1.path, {}, 0);

    // Emit progress within fade window (remaining = 4s <= crossfade 5s + 4s arm lead)
    emitEvent("onProgress", { deck: "A", position: 196, duration: 200, playing: true });
    expect(usePlayer.getState().position).toBe(196);
    await flush();

    expect(resolveSpy).not.toHaveBeenCalled();
    expect(mockLoadNativeDeck).toHaveBeenCalledWith("B", s2.path, {}, 0);
  });

  test("runs native track analysis after loadNativeDeck and playNativeDeck start playback", async () => {
    useSettings.setState({ loudnessLevel: "normal" });
    const { track } = makeSavedTrack("yt-order-1", "Order.m4a", 180);

    usePlayer.getState().playQueue([track], 0);
    await flush();

    const loadIdx = callOrder.indexOf("loadNativeDeck");
    const playIdx = callOrder.indexOf("playNativeDeck");
    const analyzeIdx = callOrder.indexOf("analyzeTrackNative");
    expect(loadIdx).toBeGreaterThanOrEqual(0);
    expect(playIdx).toBeGreaterThan(loadIdx);
    expect(analyzeIdx).toBeGreaterThan(playIdx);
  });

  test("falls back cleanly to resolveStream when a downloaded file was removed from disk", async () => {
    const missingFile = new File("file:///mock-docs/GAAN Downloads", "Deleted.m4a");
    const track: Track = {
      id: "yt-deleted-1",
      title: "Deleted Song",
      artist: "Artist",
      duration: 180,
      thumb: "",
      localPath: missingFile.uri,
    };
    useLibrary.getState().setDownload("yt-deleted-1", {
      track,
      path: missingFile.uri,
      status: "done",
      progress: 1,
      downloaded: 100,
      total: 100,
    });
    const resolveSpy = jest.spyOn(musicSvc, "resolveStream").mockResolvedValue({
      url: "https://cdn.example.com/fallback.m4a",
      mime: "audio/mp4",
      lufs: -14,
      headers: { "User-Agent": "test" },
    });

    expect(resolveLocalAudioSource(track)).toBeNull();

    usePlayer.getState().playQueue([track], 0);
    await flush();

    expect(resolveSpy).toHaveBeenCalledWith("yt-deleted-1", false, expect.anything());
    expect(mockLoadNativeDeck).toHaveBeenCalledWith(
      "A",
      "https://cdn.example.com/fallback.m4a",
      { "User-Agent": "test" },
      0
    );
  });

  test("corrupt downloaded file falls back online on native error without showing Local Music relink warning", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const toastSpy = jest.fn();
    useUI.setState({ toast: toastSpy } as never);
    const { track } = makeSavedTrack("yt-corrupt-1", "Corrupt.m4a");
    const resolveSpy = jest
      .spyOn(musicSvc, "resolveStream")
      .mockRejectedValue(new Error("Stream resolution failed: Offline"));

    usePlayer.getState().playQueue([track], 0);
    await flush();

    emitEvent("onError", { deck: "A", message: "Source error" });
    await flush();

    expect(resolveSpy).toHaveBeenCalledTimes(1);
    const messages = toastSpy.mock.calls.map((c) => String(c[0]));
    expect(messages.some((m) => m.includes("Local Music"))).toBe(false);
    expect(messages.some((m) => m.includes("Couldn't play"))).toBe(true);
    warnSpy.mockRestore();
  });
});
