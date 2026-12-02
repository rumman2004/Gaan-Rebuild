import { MobilePlaybackCoordinator, type PlaybackEnvironment } from "../src/services/playbackSync/lifecycle";
import { audioAdapter, DEVICE, EPOCH, INSTANCE, response, SimulatedPlaybackTransport, state, testClock, USER } from "./playbackSync.fixtures";

jest.mock("expo-crypto", () => jest.requireActual("node:crypto"));
jest.mock("../src/services/auth", () => ({
  getSupabaseClient: jest.fn(), onAuthChanged: jest.fn(), onPlaybackAuthChanged: jest.fn(), sessionInfoSync: jest.fn(),
}));

describe("mobile playback lifecycle", () => {
  let foregroundChanged: (value: boolean) => void;
  let tokenChanged: (event: string) => void;
  let profileChanged: () => void;
  let networkChanged: (available: boolean) => void;
  let transport: SimulatedPlaybackTransport;
  let coordinator: MobilePlaybackCoordinator;
  let env: PlaybackEnvironment;
  let sessionId: string;
  let userId: string | null;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Math, "random").mockReturnValue(0);
    transport = new SimulatedPlaybackTransport();
    sessionId = EPOCH;
    userId = USER;
    env = {
      userId: () => userId,
      session: jest.fn(async () => ({ userId: USER, sessionId, accessToken: "offline-session-token" })),
      identity: jest.fn(async () => ({ deviceId: DEVICE, name: "This phone" })),
      saveName: jest.fn(async (name: string) => ({ deviceId: DEVICE, name })),
      uuid: jest.fn(() => INSTANCE), foreground: () => true,
      onForeground: (listener) => { foregroundChanged = listener; return jest.fn(); },
      onProfile: (listener) => { profileChanged = listener; return jest.fn(); },
      onToken: (listener) => { tokenChanged = listener; return jest.fn(); },
      onNetwork: (listener) => { networkChanged = listener; return jest.fn(); },
      transport: jest.fn(() => transport), platform: "android", appVersion: "1.1.2",
    };
    coordinator = new MobilePlaybackCoordinator(audioAdapter(), testClock, env);
    coordinator.start();
  });
  afterEach(async () => { transport.fail = null; await coordinator.stop(); jest.restoreAllMocks(); jest.useRealTimers(); });

  test("subscribes before the repair read and heartbeats every five seconds", async () => {
    await coordinator.retry();
    expect(transport.subscribeTopic).toHaveBeenCalledWith(state().topic);
    expect(coordinator.getState().phase).toBe("connected");
    const calls = transport.calls.length;
    await jest.advanceTimersByTimeAsync(5000);
    expect(transport.calls.slice(calls).filter((call) => call.action === "heartbeat")).toHaveLength(1);
    expect(transport.calls.some((call) => call.action === "claim")).toBe(false);
  });

  test("retries at 1, 2 and 4 seconds without creating another process identity", async () => {
    await coordinator.retry();
    transport.fail = "PLAYBACK_CONNECTION_FAILED";
    transport.invalidate(transport.fail);
    const count = () => transport.calls.filter((call) => call.action === "register").length;
    const initial = count();
    await jest.advanceTimersByTimeAsync(999); expect(count()).toBe(initial);
    await jest.advanceTimersByTimeAsync(1); expect(count()).toBe(initial + 1);
    await jest.advanceTimersByTimeAsync(2000); expect(count()).toBe(initial + 2);
    await jest.advanceTimersByTimeAsync(4000); expect(count()).toBe(initial + 3);
    transport.fail = null;
    transport.value = response(state({ ownerEpoch: 5, seq: 14 }));
    await jest.advanceTimersByTimeAsync(8000);
    expect(coordinator.getState().state).toMatchObject({ ownerEpoch: 5, seq: 14 });
    expect(env.uuid).toHaveBeenCalledTimes(1);
    expect(env.transport).toHaveBeenCalledTimes(1);
  });

  test("background remote stops networking; foreground registers and repairs missed state", async () => {
    await coordinator.retry();
    foregroundChanged(false);
    await jest.advanceTimersByTimeAsync(0);
    const initial = transport.calls.length;
    await jest.advanceTimersByTimeAsync(25000);
    expect(transport.calls).toHaveLength(initial);
    transport.value = response(state({ ownerEpoch: 8, seq: 20 }));
    foregroundChanged(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(coordinator.getState().state).toMatchObject({ ownerEpoch: 8, seq: 20 });
    expect(env.uuid).toHaveBeenCalledTimes(1);
    expect(transport.calls.filter((call) => call.action === "register")).toHaveLength(2);
  });

  test("refresh notification defers Auth, reauthenticates, rejoins and resyncs", async () => {
    await coordinator.retry();
    const prior = transport.reauthenticate.mock.calls.length;
    tokenChanged("TOKEN_REFRESHED");
    expect(transport.reauthenticate).toHaveBeenCalledTimes(prior);
    await jest.advanceTimersByTimeAsync(0);
    expect(transport.reauthenticate).toHaveBeenCalledTimes(prior + 1);
    expect(transport.subscribeTopic).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().phase).toBe("connected");
  });

  test("revoked playback session cannot retry or re-register after token refresh", async () => {
    await coordinator.retry();
    transport.fail = "PLAYBACK_DEVICE_REVOKED";
    await jest.advanceTimersByTimeAsync(5000);
    expect(coordinator.getState()).toMatchObject({ phase: "error", error: "PLAYBACK_DEVICE_REVOKED", state: null });
    const registers = transport.calls.filter((call) => call.action === "register").length;
    transport.fail = null;
    tokenChanged("TOKEN_REFRESHED");
    await jest.advanceTimersByTimeAsync(60000);
    await expect(coordinator.retry()).rejects.toThrow("PLAYBACK_DEVICE_REVOKED");
    expect(transport.calls.filter((call) => call.action === "register")).toHaveLength(registers);
    sessionId = "50000000-0000-4000-8000-000000000002";
    tokenChanged("SIGNED_IN");
    await jest.advanceTimersByTimeAsync(0);
    expect(coordinator.getState().phase).toBe("connected");
  });

  test("offline local registration is repaired by register rather than heartbeat alone", async () => {
    await coordinator.retry();
    transport.value.devices[0].online = false;
    await jest.advanceTimersByTimeAsync(5000);
    expect(transport.calls.filter((call) => call.action === "register")).toHaveLength(2);
  });

  test("sign-out cancels timers and clears the old account", async () => {
    await coordinator.retry();
    userId = null;
    profileChanged();
    await jest.advanceTimersByTimeAsync(0);
    expect(coordinator.getState()).toMatchObject({ phase: "signed-out", state: null, deviceId: null });
    const prior = transport.calls.length;
    await jest.advanceTimersByTimeAsync(60000);
    expect(transport.calls).toHaveLength(prior);
  });

  test("stopping while Auth is pending cannot start a late registration", async () => {
    let finish!: (value: Awaited<ReturnType<PlaybackEnvironment["session"]>>) => void;
    env.session = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    const task = coordinator.retry();
    await coordinator.stop();
    finish({ userId: USER, sessionId: EPOCH, accessToken: "offline-session-token" });
    await expect(task).rejects.toThrow("PLAYBACK_SESSION_CHANGED");
    expect(env.transport).not.toHaveBeenCalled();
  });

  test("network loss silences and suppresses retries until connectivity returns", async () => {
    await coordinator.retry();
    networkChanged(false);
    await jest.advanceTimersByTimeAsync(0);
    expect(coordinator.getState()).toMatchObject({ phase: "reconnecting", hasLease: false });
    const calls = transport.calls.length;
    await jest.advanceTimersByTimeAsync(30000);
    expect(transport.calls).toHaveLength(calls);
    transport.value = response(state({ ownerEpoch: 4, seq: 10 }));
    networkChanged(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(coordinator.getState().state).toMatchObject({ ownerEpoch: 4, seq: 10 });
    expect(env.uuid).toHaveBeenCalledTimes(1);
  });
});
