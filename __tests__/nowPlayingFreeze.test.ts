/**
 * Regression test: now playing screen freezes after app resume.
 *
 * Verifies that:
 *  - Progress ticks are ignored while the app is backgrounded (no stale position updates).
 *  - On foreground transition, the player store position is refreshed from elapsed time
 *    so the now playing screen / SeekBar updates instead of showing a frozen position.
 */
import { AppState } from "react-native";
import { usePlayer } from "../src/store/player";

// Mock audioBridge. subscribeAudioEvent routes by event name so onProgress ticks
// never reach the onError handler.
const progressListeners: Array<(ev: any) => void> = [];
const eventListeners: Record<string, Array<(ev: any) => void>> = {};
jest.mock("../src/services/audioBridge", () => ({
  __esModule: true,
  hasNativeAudio: () => true,
  subscribeAudioEvent: (event: string, listener: (ev: any) => void) => {
    if (event === "onProgress") progressListeners.push(listener);
    (eventListeners[event] = eventListeners[event] || []).push(listener);
    return () => {};
  },
  loadNativeDeck: jest.fn(async () => {}),
  playNativeDeck: jest.fn(async () => {}),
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
}));

// Stream resolution is a network call — stub it so loadTrack() reaches the "loaded"
// state and native progress ticks are accepted by the engine.
jest.mock("../src/services/musicService", () => ({
  __esModule: true,
  resolveStream: jest.fn(async (id: string) => ({
    url: `https://mock-stream.invalid/${id}.m4a`,
    mime: "audio/mp4",
    lufs: null,
    headers: {},
  })),
  retryStream: jest.fn(),
  localGainDb: jest.fn(() => null),
}));

import { engineBoot } from "../src/services/audio";

const appStateListeners: Array<(s: string) => void> = [];
const emitAppState = (state: string) => {
  (AppState as any).currentState = state;
  for (const l of appStateListeners) l(state);
};

const emitProgress = (position: number, duration = 200, deck = "A") => {
  for (const l of progressListeners) l({ position, duration, deck, playing: true });
};

const waitForLoad = () => new Promise((r) => setTimeout(r, 150));

describe("now playing freeze after app resume", () => {
  beforeAll(() => {
    (AppState as any).currentState = "active";
    (jest.spyOn(AppState, "addEventListener") as any).mockImplementation(
      (_event: string, handler: (s: string) => void) => {
        appStateListeners.push(handler);
        return { remove: jest.fn() };
      }
    );
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    (AppState as any).currentState = "active";

    usePlayer.setState({
      queue: [{ id: "t1", title: "Song", artist: "Artist", duration: 200, thumb: "" }],
      index: 0,
      playing: true,
      position: 0,
      duration: 200,
      buffering: false,
      error: null,
    });

    engineBoot();
    await waitForLoad();
  });

  afterEach(async () => {
    usePlayer.setState({ playing: false, position: 0 });
    // Let the transient gain ramp interval (150ms) self-terminate before Jest exits.
    await new Promise((r) => setTimeout(r, 200));
    jest.restoreAllMocks();
  });

  it("ignores progress ticks while backgrounded", () => {
    expect(usePlayer.getState().position).toBe(0);

    // Background the app
    emitAppState("background");

    // Emit a progress tick while backgrounded — should be ignored
    emitProgress(50, 200);
    expect(usePlayer.getState().position).toBe(0);
  });

  it("refreshes position on foreground after elapsed time", () => {
    emitAppState("active");
    emitProgress(30, 200);
    expect(usePlayer.getState().position).toBe(30);

    // Background, let 10s of wall-clock pass, then foreground — the engine estimates
    // the new position from elapsed time instead of leaving the position frozen at 30s.
    let now = performance.now();
    const perfSpy = jest.spyOn(performance, "now").mockImplementation(() => now);
    emitAppState("background");
    now += 10000;
    emitAppState("active");
    perfSpy.mockRestore();

    expect(usePlayer.getState().position).toBeGreaterThan(30);
    expect(usePlayer.getState().position).toBeLessThanOrEqual(50);
  });

  it("does not update position when not playing", () => {
    usePlayer.setState({ playing: false, position: 0, duration: 200 });

    let now = performance.now();
    const perfSpy = jest.spyOn(performance, "now").mockImplementation(() => now);
    emitAppState("background");
    now += 10000;
    emitAppState("active");
    perfSpy.mockRestore();

    expect(usePlayer.getState().position).toBe(0);
  });
});
