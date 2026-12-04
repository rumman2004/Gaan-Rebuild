import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  clearPlaybackDiagHistory,
  getPlaybackDiagHistory,
  sanitizeDiagString,
} from "../src/services/playbackSync/diagnostics";
import {
  createPlaybackAudioAdapter,
  installPlayerRouting,
  startPlaybackCoordinator,
  stopPlaybackCoordinator,
} from "../src/services/playbackSync/controller";
import {
  getPlaybackIdentity,
  installPlaybackCrypto,
  resetPlaybackIdentityCache,
  setPlaybackDeviceName,
} from "../src/services/playbackSync/identity";
import {
  MobilePlaybackCoordinator,
  type PlaybackAuthSession,
  type PlaybackEnvironment,
} from "../src/services/playbackSync/lifecycle";
import type { MobilePlaybackTransport } from "../src/services/playbackSync/transport";
import { SupabasePlaybackTransport } from "../src/services/playbackSync/transport";
import type { PlaybackAction, PlaybackChannelState, PlaybackEvent, PlaybackResponse } from "../src/services/playbackSync/types";
import {
  audioAdapter,
  COMMAND,
  DEVICE,
  INSTANCE,
  OTHER,
  OTHER_INSTANCE,
  response,
  SimulatedPlaybackTransport,
  state,
  testClock,
  USER,
} from "./playbackSync.fixtures";
import { syncPlaybackAudio } from "../src/services/audio";
import { usePlayback } from "../src/store/playback";
import { usePlayer } from "../src/store/player";
import { useSession } from "../src/store/session";

class TelemetrySimulatedTransport implements MobilePlaybackTransport {
  private readonly base = new SimulatedPlaybackTransport();
  private chanState: PlaybackChannelState = "idle";
  private chanListeners = new Set<(state: PlaybackChannelState) => void>();
  reauthTokens: string[] = [];
  topics: string[] = [];
  subscribeFail: Error | null = null;

  get fail(): string | null {
    return this.base.fail;
  }
  set fail(value: string | null) {
    this.base.fail = value;
  }

  get value(): PlaybackResponse {
    return this.base.value;
  }
  set value(val: PlaybackResponse) {
    this.base.value = val;
  }

  request(action: PlaybackAction, payload: Record<string, unknown>, requestId: string): Promise<unknown> {
    return this.base.request(action, payload, requestId);
  }

  onEvent(listener: (event: PlaybackEvent) => void): () => void {
    return this.base.onEvent(listener);
  }

  invalidate(error: string): void {
    this.base.invalidate(error);
  }

  getChannelState(): PlaybackChannelState {
    return this.chanState;
  }

  onChannelState(listener: (state: PlaybackChannelState) => void): () => void {
    this.chanListeners.add(listener);
    return () => this.chanListeners.delete(listener);
  }

  setChannelState(next: PlaybackChannelState): void {
    this.chanState = next;
    for (const listener of this.chanListeners) listener(next);
  }

  async reauthenticate(accessToken: string): Promise<void> {
    this.reauthTokens.push(accessToken);
    await this.base.reauthenticate(accessToken);
  }

  async subscribeTopic(topic: string): Promise<void> {
    if (this.subscribeFail) {
      this.setChannelState("error");
      throw this.subscribeFail;
    }
    this.setChannelState("subscribing");
    await this.base.subscribeTopic(topic);
    this.topics.push(topic);
    this.setChannelState("subscribed");
  }

  async close(): Promise<void> {
    this.setChannelState("closed");
    await this.base.close();
  }
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await jest.advanceTimersByTimeAsync(0);
  await Promise.resolve();
}

function makeMockSupabaseClient(opts: {
  rpcImpl?: (fn: string, params: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null; status: number }>;
  removeChannelResult?: "ok" | "timed out" | "error";
  subscribeStatus?: "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";
} = {}) {
  const channelHandlers: { status?: (s: string) => void } = {};
  const fakeChannel: { on: jest.Mock; subscribe: jest.Mock } = {
    on: jest.fn(),
    subscribe: jest.fn(),
  };
  fakeChannel.on.mockImplementation(() => fakeChannel);
  fakeChannel.subscribe.mockImplementation((cb: (status: string) => void) => {
    channelHandlers.status = cb;
    cb(opts.subscribeStatus ?? "SUBSCRIBED");
    return fakeChannel;
  });
  return {
    channelHandlers,
    fakeChannel,
    client: {
      rpc: jest.fn(
        opts.rpcImpl ??
          (async () => ({
            data: response(),
            error: null,
            status: 200,
          })),
      ),
      auth: {
        refreshSession: jest.fn(async () => ({
          data: { session: null, user: null },
          error: new Error("refresh failed"),
        })),
      },
      realtime: {
        setAuth: jest.fn(async () => undefined),
      },
      channel: jest.fn(() => fakeChannel),
      removeChannel: jest.fn(async () => opts.removeChannelResult ?? "ok"),
    },
  };
}

describe("playback sync identity, reconnect, diagnostics, and failure recovery", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, "random").mockReturnValue(0);
    installPlaybackCrypto();
    clearPlaybackDiagHistory();
    useSession.setState({ mode: "account", userId: USER, loaded: true });
  });

  afterEach(async () => {
    await stopPlaybackCoordinator(true);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test("deviceId persists across hot reloads, iOS Keychain reinstall, and Android full storage wipe", async () => {
    await AsyncStorage.clear();
    await SecureStore.deleteItemAsync("gaan_playback_device_identity_v1");
    resetPlaybackIdentityCache();

    const initial = await getPlaybackIdentity();
    await setPlaybackDeviceName("My Test Phone");

    // Hot reload / restart: memory cache cleared, AsyncStorage intact
    resetPlaybackIdentityCache();
    const afterReload = await getPlaybackIdentity();
    expect(afterReload).toEqual({ deviceId: initial.deviceId, name: "My Test Phone" });

    // iOS reinstall: AsyncStorage wiped, SecureStore persists
    await AsyncStorage.clear();
    resetPlaybackIdentityCache();
    const afterIosReinstall = await getPlaybackIdentity();
    expect(afterIosReinstall).toEqual({ deviceId: initial.deviceId, name: "My Test Phone" });

    // Android full wipe: AsyncStorage + SecureStore wiped, hardware ANDROID_ID constant
    const prevOs = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
    jest.spyOn(Application, "getAndroidId").mockReturnValue("android-hw-id-001");
    try {
      await AsyncStorage.clear();
      await SecureStore.deleteItemAsync("gaan_playback_device_identity_v1");
      resetPlaybackIdentityCache();
      const firstAndroid = await getPlaybackIdentity();

      await AsyncStorage.clear();
      await SecureStore.deleteItemAsync("gaan_playback_device_identity_v1");
      resetPlaybackIdentityCache();
      const secondAndroid = await getPlaybackIdentity();

      expect(firstAndroid.deviceId).toBe(secondAndroid.deviceId);
      expect(firstAndroid.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    } finally {
      Object.defineProperty(Platform, "OS", { configurable: true, value: prevOs });
    }
  });

  test("transport tolerates non-ok removeChannel, maps 5xx/timeout to PLAYBACK_CONNECTION_FAILED, and tracks channel state", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const mock = makeMockSupabaseClient({ removeChannelResult: "timed out" });
    const transport = new SupabasePlaybackTransport(
      { userId: USER, deviceId: DEVICE, instanceId: INSTANCE },
      () => mock.client as never,
      () => USER,
    );

    const states: PlaybackChannelState[] = [];
    transport.onChannelState((s) => states.push(s));

    await transport.subscribeTopic(state().topic);
    expect(transport.getChannelState()).toBe("subscribed");

    // Reauth when removeChannel times out must NOT throw PLAYBACK_CHANNEL_CLOSE_FAILED
    await expect(
      transport.reauthenticate("eyJheaderpayload123456.eyJuser_id123456.sigsecret"),
    ).resolves.toBeUndefined();
    expect(mock.client.realtime.setAuth).toHaveBeenCalledWith(
      "eyJheaderpayload123456.eyJuser_id123456.sigsecret",
    );
    await transport.subscribeTopic(state().topic);
    expect(mock.client.channel).toHaveBeenCalledTimes(2);
    expect(states).toContain("subscribing");
    expect(states).toContain("subscribed");

    // Transient 503 maps to retryable PLAYBACK_CONNECTION_FAILED
    mock.client.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "upstream unavailable" },
      status: 503,
    });
    await expect(transport.request("get", {}, COMMAND)).rejects.toThrow("PLAYBACK_CONNECTION_FAILED");

    // TIMED_OUT / CLOSED emit reconnecting and update channelState cleanly
    const events: PlaybackEvent[] = [];
    transport.onEvent((e) => events.push(e));
    mock.fakeChannel.subscribe.mockImplementationOnce((cb: (s: string) => void) => {
      cb("TIMED_OUT");
      return mock.fakeChannel;
    });
    await expect(
      transport.subscribeTopic(`playback:${USER}:60000000-0000-4000-8000-000000000001`),
    ).rejects.toThrow("PLAYBACK_CONNECTION_FAILED");
    expect(transport.getChannelState()).toBe("timed_out");
    expect(events[0]).toEqual({
      event: "connection",
      payload: { phase: "reconnecting", error: "PLAYBACK_CONNECTION_FAILED" },
    });

    // Sanitizer strips JWTs & Supabase keys
    const sanitized = sanitizeDiagString(
      "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig key=sb_publishable_ABC123xyz",
    );
    expect(sanitized).not.toContain("eyJhbGci");
    expect(sanitized).not.toContain("sb_publishable_");

    await transport.close();
    warnSpy.mockRestore();
  });

  test("coordinator handles token refresh re-auth, expired session refresh recovery, channel join error, and heartbeat telemetry", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
    let foreground = true;
    let onForegroundCb: (fg: boolean) => void = () => {};
    let onTokenCb: (ev: string) => void = () => {};
    let onNetworkCb: (ok: boolean) => void = () => {};
    let tokenCounter = 1;
    let sessionRefreshCalls = 0;

    const transport = new TelemetrySimulatedTransport();
    const env: PlaybackEnvironment = {
      userId: () => USER,
      session: async (refresh): Promise<PlaybackAuthSession> => {
        if (refresh) sessionRefreshCalls += 1;
        return {
          userId: USER,
          sessionId: "sess-1",
          accessToken: `eyJtoken.${tokenCounter}.secret`,
        };
      },
      identity: async () => ({ deviceId: DEVICE, name: "Pixel" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => foreground,
      onForeground: (cb) => { onForegroundCb = cb; return () => {}; },
      onProfile: () => () => {},
      onToken: (cb) => { onTokenCb = cb; return () => {}; },
      onNetwork: (cb) => { onNetworkCb = cb; return () => {}; },
      transport: () => transport,
      platform: "android",
      appVersion: "1.31",
    };

    const coordinator = new MobilePlaybackCoordinator(audioAdapter(), testClock, env);
    const stop = coordinator.start();
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "connected",
      channelState: "subscribed",
      lastErrorCode: null,
      lastHeartbeatMs: null,
    });

    // Heartbeat updates lastHeartbeatMs
    await jest.advanceTimersByTimeAsync(5000);
    await flushAsync();
    expect(typeof coordinator.getState().lastHeartbeatMs).toBe("number");

    // Token refresh re-authenticates & re-subscribes private topic
    tokenCounter = 2;
    onTokenCb("TOKEN_REFRESHED");
    await flushAsync();
    expect(transport.reauthTokens).toContain("eyJtoken.2.secret");
    expect(transport.topics.length).toBeGreaterThanOrEqual(2);

    // Channel join error schedules backoff and recovers automatically
    transport.subscribeFail = new Error("PLAYBACK_CONNECTION_FAILED");
    transport.invalidate("PLAYBACK_CONNECTION_FAILED");
    await flushAsync();
    expect(coordinator.getState().phase).toBe("reconnecting");
    // Retry attempt hits subscribeTopic failure -> channelState becomes "error"
    await jest.advanceTimersByTimeAsync(1100);
    await flushAsync();
    expect(coordinator.getState().channelState).toBe("error");
    expect(coordinator.getState().phase).toBe("reconnecting");
    transport.subscribeFail = null;
    await jest.advanceTimersByTimeAsync(2100);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "connected",
      channelState: "subscribed",
      error: null,
      lastErrorCode: "PLAYBACK_CONNECTION_FAILED",
    });

    // Transient PLAYBACK_SESSION_EXPIRED triggers force session refresh (session(true)) instead of permanent block
    transport.fail = "PLAYBACK_SESSION_EXPIRED";
    await jest.advanceTimersByTimeAsync(5000);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "error",
      error: "PLAYBACK_SESSION_EXPIRED",
    });
    transport.fail = null;
    await jest.advanceTimersByTimeAsync(1100);
    await flushAsync();
    expect(sessionRefreshCalls).toBeGreaterThanOrEqual(1);
    expect(coordinator.getState()).toMatchObject({
      phase: "connected",
      error: null,
      lastErrorCode: "PLAYBACK_SESSION_EXPIRED",
    });

    // Foreground & network regain from error state recover cleanly
    transport.fail = "PLAYBACK_INVALID_RESPONSE";
    await jest.advanceTimersByTimeAsync(5000);
    await flushAsync();
    expect(coordinator.getState().phase).toBe("error");
    expect(getPlaybackDiagHistory().some((e) => e.errorCode === "PLAYBACK_INVALID_RESPONSE")).toBe(true);

    transport.fail = null;
    onNetworkCb(false);
    await flushAsync();
    expect(coordinator.getState().phase).toBe("reconnecting");
    onNetworkCb(true);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({ phase: "connected", error: null });

    foreground = false;
    onForegroundCb(false);
    await flushAsync();
    expect(coordinator.getState().phase).toBe("signed-out");
    foreground = true;
    onForegroundCb(true);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({ phase: "connected", channelState: "subscribed" });

    // Diagnostics never leak secrets
    const allLogs = JSON.stringify(getPlaybackDiagHistory());
    expect(allLogs).not.toContain("eyJtoken");
    expect(allLogs).not.toContain("secret");

    stop();
    await flushAsync();
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  test.each([
    "PLAYBACK_INVALID_RESPONSE",
    "PLAYBACK_LEASE_EXPIRED",
    "PLAYBACK_LEASE_BLOCKED",
    "PLAYBACK_NOT_OWNER",
    "PLAYBACK_STALE_STATE",
  ])("coordinator logs diagnostics for %s and recovers via exponential backoff instead of getting stuck", async (errCode) => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const transport = new TelemetrySimulatedTransport();
    const env: PlaybackEnvironment = {
      userId: () => USER,
      session: async () => ({ userId: USER, sessionId: "sess-rec", accessToken: "jwt-ok" }),
      identity: async () => ({ deviceId: DEVICE, name: "Pixel" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: () => () => {},
      transport: () => transport,
      platform: "ios",
      appVersion: "1.31",
    };

    const coordinator = new MobilePlaybackCoordinator(audioAdapter(), testClock, env);
    const stop = coordinator.start();
    await flushAsync();
    expect(coordinator.getState().phase).toBe("connected");

    // Simulate recoverable failure via server response / lease / fencing
    transport.value = response(state({ activeDeviceId: OTHER, activeInstanceId: OTHER_INSTANCE }));
    transport.fail = errCode;
    await jest.advanceTimersByTimeAsync(5000);
    await flushAsync();

    expect(coordinator.getState()).toMatchObject({
      phase: "error",
      error: errCode,
      lastErrorCode: errCode,
    });
    expect(getPlaybackDiagHistory().some((entry) => entry.errorCode === errCode && entry.to === "error")).toBe(true);

    // Fails once more on first retry (1s backoff -> next becomes 2s), then recovers on second retry
    await jest.advanceTimersByTimeAsync(1100);
    await flushAsync();
    expect(coordinator.getState().phase).toBe("error");

    transport.fail = null;
    await jest.advanceTimersByTimeAsync(2100);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "connected",
      error: null,
      lastErrorCode: errCode,
    });

    stop();
    await flushAsync();
    warnSpy.mockRestore();
  });

  test("hot reload serializes old coordinator teardown before registering the new instanceId", async () => {
    const order: string[] = [];
    let releaseFirstStop!: () => void;
    const stopBlocker = new Promise<void>((resolve) => {
      releaseFirstStop = resolve;
    });

    const t1 = new TelemetrySimulatedTransport();
    const t2 = new TelemetrySimulatedTransport();
    let seq = 0;
    const makeEnv = (label: string, t: TelemetrySimulatedTransport): PlaybackEnvironment => ({
      userId: () => USER,
      session: async () => ({ userId: USER, sessionId: "sess-hot", accessToken: "jwt-hot" }),
      identity: async () => ({ deviceId: DEVICE, name: "Phone" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => `30000000-0000-4000-8000-00000000000${++seq}`,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: () => () => {},
      transport: () => {
        const origRequest = t.request.bind(t);
        t.request = async (action, payload, reqId) => {
          order.push(`${label}:${action}`);
          return origRequest(action, payload, reqId);
        };
        return t;
      },
      platform: "android",
      appVersion: "1.31",
    });

    const c1 = new MobilePlaybackCoordinator(createPlaybackAudioAdapter(), testClock, makeEnv("c1", t1));
    const origStop1 = c1.stop.bind(c1);
    c1.stop = async () => {
      await stopBlocker;
      await origStop1();
      order.push("c1:stopped");
    };

    const cleanup1 = startPlaybackCoordinator(c1);
    await flushAsync();
    expect(order).toContain("c1:register");

    // Simulate Fast Refresh unmount -> immediate remount
    cleanup1();
    const c2 = new MobilePlaybackCoordinator(createPlaybackAudioAdapter(), testClock, makeEnv("c2", t2));
    const cleanup2 = startPlaybackCoordinator(c2);
    await flushAsync();

    // New instance must wait for c1:stopped before calling register!
    expect(order.some((item) => item.startsWith("c2:register"))).toBe(false);

    releaseFirstStop();
    await flushAsync();

    const stoppedIdx = order.indexOf("c1:stopped");
    const c2RegisterIdx = order.indexOf("c2:register");
    expect(stoppedIdx).toBeGreaterThan(-1);
    expect(c2RegisterIdx).toBeGreaterThan(stoppedIdx);

    cleanup2();
    await flushAsync();
  });

  test("stale buffering does not hang into PLAYBACK_AUDIO_TIMEOUT, and coordinator recovers after a silence stop-barrier timeout", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1) Stale buffering when audio engine is not booted clears instead of leaving waitForAudio hung
    usePlayer.setState({ buffering: true });
    await syncPlaybackAudio(null, false);
    expect(usePlayer.getState().buffering).toBe(false);

    // 2) After a genuine 1500ms stop-barrier PLAYBACK_AUDIO_TIMEOUT, retry resets the poisoned service & recovers
    const transport = new TelemetrySimulatedTransport();
    const audio = audioAdapter();
    let failSilence = true;
    audio.silence.mockImplementation(() =>
      failSilence ? new Promise<void>(() => {}) : Promise.resolve(),
    );

    const env: PlaybackEnvironment = {
      userId: () => USER,
      session: async () => ({ userId: USER, sessionId: "sess-audio", accessToken: "jwt-audio" }),
      identity: async () => ({ deviceId: DEVICE, name: "Phone" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: () => () => {},
      transport: () => transport,
      platform: "android",
      appVersion: "1.31",
    };

    transport.value = response(state({ activeDeviceId: OTHER, activeInstanceId: OTHER_INSTANCE }));
    const coordinator = new MobilePlaybackCoordinator(audio, testClock, env);
    const stop = coordinator.start();

    // Register triggers silence() because device is not active -> hangs 1500ms -> PLAYBACK_AUDIO_TIMEOUT
    await flushAsync();
    await jest.advanceTimersByTimeAsync(1500);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "error",
      error: "PLAYBACK_AUDIO_TIMEOUT",
      lastErrorCode: "PLAYBACK_AUDIO_TIMEOUT",
    });

    // Clear native stall and allow backoff retry -> disposes poisoned silenceTask and connects cleanly
    failSilence = false;
    await jest.advanceTimersByTimeAsync(1100);
    await flushAsync();
    expect(coordinator.getState()).toMatchObject({
      phase: "connected",
      error: null,
      lastErrorCode: "PLAYBACK_AUDIO_TIMEOUT",
    });

    stop();
    await flushAsync();
    warnSpy.mockRestore();
  });

  test("changing song while another is playing survives publish races, superseded acks, and sanitizes track/playingFrom", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});

    const t = new SimulatedPlaybackTransport();
    t.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE, playing: true }));
    const origRequest = t.request.bind(t);
    let failPublishWithPending = false;
    let failAckWithStale = false;
    const ackCalls: string[] = [];

    jest.spyOn(t, "request").mockImplementation(async (action, payload, reqId) => {
      if (action === "publish" && failPublishWithPending) {
        throw new Error("PLAYBACK_COMMAND_PENDING");
      }
      if (action === "ack") {
        ackCalls.push(String(payload.commandId));
        if (failAckWithStale) {
          throw new Error("PLAYBACK_STALE_STATE");
        }
      }
      return origRequest(action, payload, reqId);
    });

    const env: PlaybackEnvironment = {
      userId: () => USER,
      session: async () => ({ userId: USER, sessionId: "sess-change", accessToken: "jwt-change" }),
      identity: async () => ({ deviceId: DEVICE, name: "Phone" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: () => () => {},
      transport: () => t,
      platform: "android",
      appVersion: "1.31",
    };

    installPlayerRouting();
    const coordinator = new MobilePlaybackCoordinator(createPlaybackAudioAdapter(), testClock, env);
    startPlaybackCoordinator(coordinator);
    await flushAsync();
    expect(usePlayback.getState()).toMatchObject({ phase: "connected", hasLease: true });

    // 1) Optimistic publish concurrency race (PLAYBACK_COMMAND_PENDING) must NOT drop sync offline
    failPublishWithPending = true;
    await expect(coordinator.publish()).resolves.toMatchObject({ state: expect.any(Object) });
    expect(usePlayback.getState().phase).toBe("connected");
    failPublishWithPending = false;

    // 2) Rapid song change with unsanitized playingFrom/track fields + superseded ack (PLAYBACK_STALE_STATE) stays connected
    failAckWithStale = true;
    t.value = response(state({
      activeDeviceId: DEVICE,
      activeInstanceId: INSTANCE,
      playing: true,
      seq: 2,
    }));
    t.value.command = {
      commandId: COMMAND,
      action: "command",
      type: "play_queue",
      sourceDeviceId: DEVICE,
      targetDeviceId: DEVICE,
      targetInstanceId: INSTANCE,
      ownerEpoch: 1,
      seq: 2,
      status: "pending",
      errorCode: null,
      createdMs: Date.now(),
      acknowledgedMs: null,
    };

    usePlayer.getState().playQueue(
      [{
        id: "xy123456789",
        title: "Next\nSong",
        artist: "Artist",
        duration: Number.NaN,
        thumb: "http://insecure.example/a.jpg",
        album: null as unknown as string,
      }],
      0,
      "Liked Songs" as unknown as string,
    );
    await flushAsync();

    const cmdCall = t.calls.find((c) => c.action === "command" && c.payload.type === "play_queue");
    expect(cmdCall?.payload).toMatchObject({
      type: "play_queue",
      playingFrom: null,
      queue: [
        {
          id: "xy123456789",
          title: "Next Song",
          artist: "Artist",
          duration: 0,
          thumb: "",
        },
      ],
    });
    expect("album" in ((cmdCall?.payload.queue as Record<string, unknown>[])[0] ?? {})).toBe(false);
    expect(ackCalls).toContain(COMMAND);
    expect(usePlayback.getState().phase).toBe("connected");

    await stopPlaybackCoordinator(true);
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });
});
