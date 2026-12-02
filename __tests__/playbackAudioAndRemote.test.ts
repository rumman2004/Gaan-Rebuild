import { setPlaybackAudioAllowed, playbackAudioAllowed, canResumePlaybackAudio } from "../src/services/playbackSync/audioGate";
import {
  createPlaybackAudioAdapter,
  getPlaybackCoordinator,
  installPlayerRouting,
  startPlaybackCoordinator,
  stopPlaybackCoordinator,
} from "../src/services/playbackSync/controller";
import { installPlaybackCrypto } from "../src/services/playbackSync/identity";
import { MobilePlaybackCoordinator, type PlaybackEnvironment } from "../src/services/playbackSync/lifecycle";
import { projectedRemotePositionSec } from "../src/services/playbackSync/remoteProgress";
import * as audioBridge from "../src/services/audioBridge";
import { engineBoot, silenceAudio } from "../src/services/audio";
import * as auth from "../src/services/auth";
import { getSupabaseClient, sessionInfoSync } from "../src/services/auth";
import { usePlayer } from "../src/store/player";
import {
  isRemotePlayback,
  onlinePlaybackDeviceCount,
  remoteDeviceLabel,
  usePlayback,
} from "../src/store/playback";
import { useSession } from "../src/store/session";
import { useSettings } from "../src/store/settings";
import {
  DEVICE,
  INSTANCE,
  OTHER,
  OTHER_INSTANCE,
  response,
  SimulatedPlaybackTransport,
  state,
  testClock,
  TRACK,
  USER,
} from "./playbackSync.fixtures";

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await jest.advanceTimersByTimeAsync(0);
}

afterAll(() => {
  jest.clearAllTimers();
});

describe("Phase 3 & 4 audio gating, active player routing, and remote progress", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    installPlaybackCrypto();
    setPlaybackAudioAllowed(true);
    useSession.setState({ mode: "guest", userId: null, loaded: true, freshInstall: false });
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      position: 0,
      duration: 0,
      volume: 0.8,
      muted: false,
      shuffle: false,
      repeat: "off",
      autoplayCount: 0,
      unshuffled: null,
      playingFrom: null,
      seekNonce: 0,
      error: null,
    });
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await stopPlaybackCoordinator(true);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test("refuses local native audio load/play when audio gate is closed (silent restart & remote mode)", async () => {
    const loadSpy = jest.spyOn(audioBridge, "loadNativeDeck");
    const playSpy = jest.spyOn(audioBridge, "playNativeDeck");
    const stopSpy = jest.spyOn(audioBridge, "stopNativeDeck");

    usePlayer.setState({
      queue: [{ ...TRACK, localPath: "file:///music/song.m4a", id: "local:song-1" }],
      index: 0,
      playing: false,
    });
    setPlaybackAudioAllowed(false);

    engineBoot();
    await flushMicrotasks();

    expect(playbackAudioAllowed()).toBe(false);
    expect(loadSpy).not.toHaveBeenCalled();
    expect(playSpy).not.toHaveBeenCalled();

    silenceAudio();
    expect(stopSpy).toHaveBeenCalledWith("A");
    expect(stopSpy).toHaveBeenCalledWith("B");
  });

  test("routes user playback commands when phone is connected and silences immediately on ownership loss", async () => {
    useSession.setState({ mode: "account", userId: USER, loaded: true, freshInstall: false });
    jest.spyOn(auth, "sessionInfoSync").mockReturnValue({ mode: "account", userId: USER, username: null,
      displayName: null, suggestedDisplayName: undefined, freshInstall: false, needsUsername: false });
    installPlayerRouting();

    const netHook: { listener: ((ok: boolean) => void) | null } = { listener: null };
    const transport = new SimulatedPlaybackTransport();
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE, playing: false }));

    const env: PlaybackEnvironment = {
      userId: () => useSession.getState().mode === "account" ? useSession.getState().userId : null,
      session: async () => ({ userId: USER, sessionId: "sess-1", accessToken: "jwt-1" }),
      identity: async () => ({ deviceId: DEVICE, name: "Pixel 8" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: (cb) => {
        netHook.listener = cb;
        return () => { netHook.listener = null; };
      },
      transport: () => transport,
      platform: "android",
      appVersion: "1.1.2",
    };

    const coordinator = new MobilePlaybackCoordinator(createPlaybackAudioAdapter(), testClock, env);
    const stopSpy = jest.spyOn(audioBridge, "stopNativeDeck");
    startPlaybackCoordinator(coordinator);
    await flushMicrotasks();

    expect(getPlaybackCoordinator()).toBe(coordinator);
    expect(usePlayback.getState().hasLease).toBe(true);
    expect(playbackAudioAllowed()).toBe(true);

    // Trigger remote-routed user commands while active owner
    usePlayer.getState().seek(42);
    usePlayer.getState().setVolume(0.55);
    usePlayer.getState().playTrack({
      ...TRACK,
      id: "local:abc",
      localPath: "/storage/emulated/0/Music/secret.mp3",
      thumb: "file:///cover.jpg",
    });
    await flushMicrotasks();

    const seekCall = transport.calls.find((c) => c.action === "command" && c.payload.type === "seek");
    expect(seekCall?.payload).toMatchObject({ type: "seek", positionMs: 42000 });

    const volCall = transport.calls.find((c) => c.action === "command" && c.payload.type === "volume");
    expect(volCall?.payload).toMatchObject({ type: "volume", value: 0.55 });

    const claimCall = transport.calls.find((c) => c.action === "claim");
    const snap = claimCall?.payload.snapshot as { index: number; queue: Record<string, unknown>[] };
    expect(snap.index).toBe(1);
    expect(snap.queue[snap.index]).toMatchObject({
      id: "local:abc",
      originDeviceId: DEVICE,
      thumb: "",
    });
    expect(snap.queue[snap.index].localPath).toBeUndefined();

    // Ownership transferred to desktop -> mobile immediately closes audio gate & stops decks
    transport.value = response(state({ activeDeviceId: OTHER, activeInstanceId: OTHER_INSTANCE, ownerEpoch: 2, seq: 5, playing: true }));
    await coordinator.getService()!.request("get");
    await flushMicrotasks();

    expect(playbackAudioAllowed()).toBe(false);
    expect(usePlayback.getState().hasLease).toBe(false);
    expect(stopSpy).toHaveBeenCalledWith("A");
    expect(isRemotePlayback(usePlayback.getState())).toBe(true);
    expect(remoteDeviceLabel(usePlayback.getState())).toBe("Computer");
    setPlaybackAudioAllowed(true);
    expect(canResumePlaybackAudio()).toBe(false);

    // Losing network in account mode transitions to reconnecting & keeps audio silenced
    netHook.listener?.(false);
    await flushMicrotasks();
    expect(usePlayback.getState().phase).toBe("reconnecting");
    expect(playbackAudioAllowed()).toBe(false);
  });

  test("hard-stops or mutes both native decks when the stop barrier times out", async () => {
    engineBoot();
    const finishStops: (() => void)[] = [];
    const stopSpy = jest.spyOn(audioBridge, "stopNativeDeck")
      .mockImplementation(() => new Promise<void>((resolve) => { finishStops.push(resolve); }));
    const pauseSpy = jest.spyOn(audioBridge, "pauseNativeDeck");
    const volumeSpy = jest.spyOn(audioBridge, "setNativeDeckVolume");

    const stopping = silenceAudio();
    const timeout = expect(stopping).rejects.toMatchObject({ code: "PLAYBACK_AUDIO_TIMEOUT" });
    await jest.advanceTimersByTimeAsync(1500);
    await timeout;
    expect(pauseSpy).toHaveBeenCalledWith("A");
    expect(pauseSpy).toHaveBeenCalledWith("B");
    expect(volumeSpy).toHaveBeenCalledWith("A", 0);
    expect(volumeSpy).toHaveBeenCalledWith("B", 0);
    finishStops.forEach((finish) => finish());
    await Promise.resolve();
    stopSpy.mockRestore();
    pauseSpy.mockRestore();
    volumeSpy.mockRestore();
  });

  test("excludes offline owners from remoteDeviceLabel and projects remote timeline without drift beyond duration", () => {
    const now = Date.now();
    const res = response(state({ activeDeviceId: OTHER, activeInstanceId: OTHER_INSTANCE, serverMs: now, anchorMs: now, positionMs: 30000, playing: true, playbackRate: 1 }));
    usePlayback.setState({
      phase: "connected",
      deviceId: DEVICE,
      instanceId: INSTANCE,
      hasLease: false,
      devices: res.devices,
      state: res.state,
      error: null,
    });
    expect(remoteDeviceLabel(usePlayback.getState())).toBe("Computer");
    expect(onlinePlaybackDeviceCount(usePlayback.getState())).toBe(2);

    // When active owner drops offline, remote label & accent disappear
    usePlayback.setState({
      devices: res.devices.map((d) => (d.deviceId === OTHER ? { ...d, online: false } : d)),
    });
    expect(isRemotePlayback(usePlayback.getState())).toBe(false);
    expect(remoteDeviceLabel(usePlayback.getState())).toBeNull();
    expect(onlinePlaybackDeviceCount(usePlayback.getState())).toBe(1);

    // Server-clock timeline projection interpolates and clamps cleanly to track duration
    const projected = projectedRemotePositionSec(
      { ...res.state, playing: true, playbackRate: 1.5, positionMs: 170000 },
      now,
      now + 10000,
      180
    );
    expect(projected).toBe(180);
  });

  test("guest mode retains audio allowance offline and respects settings defaults", () => {
    expect(sessionInfoSync().mode).not.toBe("account");
    expect(useSession.getState().mode).toBe("guest");
    expect(getSupabaseClient()).toBeNull();
    expect(useSettings.getState().autoplay).toBe(true);
    expect(playbackAudioAllowed()).toBe(true);
    usePlayer.getState().playTrack({ ...TRACK, localPath: "file:///mock/song.m4a" });
    expect(usePlayer.getState().queue[0]?.id).toBe(TRACK.id);
    expect(usePlayer.getState().playing).toBe(true);
  });
});
