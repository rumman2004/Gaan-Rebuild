import { PlaybackSyncService } from "../src/services/playbackSync/service";
import { installPlaybackCrypto } from "../src/services/playbackSync/identity";
import { validReceipt } from "../src/services/playbackSync/validation";
import { connectDeviceList } from "../src/services/playbackSync/connectDevices";
import { audioAdapter, DEVICE, INSTANCE, OTHER, receipt, response, SimulatedPlaybackTransport, state, testClock, TRACK } from "./playbackSync.fixtures";

jest.mock("expo-crypto", () => jest.requireActual("node:crypto"));

describe("portable playback service with simulated transport", () => {
  let transport: SimulatedPlaybackTransport;
  let audio: ReturnType<typeof audioAdapter>;
  let service: PlaybackSyncService;

  beforeEach(() => {
    jest.useFakeTimers();
    installPlaybackCrypto();
    transport = new SimulatedPlaybackTransport();
    audio = audioAdapter();
    service = new PlaybackSyncService(transport, audio, testClock);
  });
  afterEach(async () => { await service.stop().catch(() => undefined); jest.useRealTimers(); });

  async function start() { await service.start(DEVICE, INSTANCE, "This phone", "android", "1.1.2"); }

  test("restores remote metadata and queue without acquiring a lease", async () => {
    await start();
    expect(audio.applyState).toHaveBeenLastCalledWith(expect.objectContaining({ activeDeviceId: OTHER }), false,
      expect.objectContaining({ queue: [TRACK], positionMs: 12000 }));
    expect(transport.calls.some((call) => call.action === "lease" || call.action === "claim")).toBe(false);
  });

  test("ignores older epochs and sequences rather than reverting the owner", async () => {
    await start();
    transport.value = response(state({ ownerEpoch: 3, seq: 9 }));
    await service.request("get");
    audio.applyState.mockClear();
    transport.value = response(state({ ownerEpoch: 2, seq: 100 }));
    await service.request("get");
    transport.value = response(state({ ownerEpoch: 3, seq: 8 }));
    await service.request("get");
    expect(service.getState().state).toMatchObject({ ownerEpoch: 3, seq: 9 });
    expect(audio.applyState).not.toHaveBeenCalled();
  });

  test("acknowledges native completion once, including duplicate pending receipts", async () => {
    let finish!: () => void;
    audio.applyState.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    transport.value = { ...response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE })), commands: [receipt()] };
    const task = start();
    await jest.advanceTimersByTimeAsync(0);
    expect(transport.calls.filter((call) => call.action === "ack")).toHaveLength(0);
    finish(); await task;
    audio.applyState.mockImplementation(() => undefined);
    await service.request("get");
    expect(transport.calls.filter((call) => call.action === "ack")).toHaveLength(1);
    expect(transport.calls.find((call) => call.action === "ack")?.payload.status).toBe("applied");
  });

  test("sends failed acknowledgement when actual audio application fails", async () => {
    audio.applyState.mockRejectedValue(new Error("PLAYBACK_AUDIO_FAILED"));
    transport.value = { ...response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE })), commands: [receipt()] };
    await expect(start()).rejects.toThrow("PLAYBACK_AUDIO_FAILED");
    expect(transport.calls.find((call) => call.action === "ack")?.payload).toMatchObject({ status: "failed", errorCode: "PLAYBACK_AUDIO_FAILED" });
    expect(audio.silence).toHaveBeenCalled();
  });

  test("silences an old owner before its stop acknowledgement", async () => {
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE }));
    await start();
    transport.value = response(state({ ownerEpoch: 2, seq: 2 }));
    const order: string[] = [];
    audio.silence.mockImplementation(async () => { order.push("silence"); });
    const original = transport.request.bind(transport);
    jest.spyOn(transport, "request").mockImplementation(async (...args) => { order.push(args[0]); return original(...args); });
    await service.request("get");
    expect(order.indexOf("silence")).toBeLessThan(order.indexOf("stop_ack"));
    expect(audio.applyState).toHaveBeenLastCalledWith(expect.anything(), false, expect.anything());
  });

  test("does not send stop_ack until both native decks confirm silence", async () => {
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE }));
    await start();
    let nativeStopped!: () => void;
    audio.silence.mockImplementationOnce(() => new Promise<void>((resolve) => { nativeStopped = resolve; }));
    transport.value = response(state({ ownerEpoch: 2, seq: 2 }));
    const transition = service.request("get");
    await jest.advanceTimersByTimeAsync(0);
    expect(transport.calls.some((call) => call.action === "stop_ack")).toBe(false);
    nativeStopped();
    await transition;
    expect(transport.calls.some((call) => call.action === "stop_ack")).toBe(true);
  });

  test("does not acknowledge stop when the native silence barrier times out", async () => {
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE }));
    await start();
    audio.silence.mockImplementationOnce(() => new Promise<void>((resolve) => { setTimeout(resolve, 10000); }));
    transport.value = response(state({ ownerEpoch: 2, seq: 2 }));
    const transition = service.request("get").then(() => null, (error: unknown) => error);
    await jest.advanceTimersByTimeAsync(1500);
    const error = await transition;
    expect(error).toEqual(expect.objectContaining({ message: "PLAYBACK_AUDIO_TIMEOUT", code: "PLAYBACK_AUDIO_TIMEOUT" }));
    expect(transport.calls.some((call) => call.action === "stop_ack")).toBe(false);
    expect(service.getState()).toMatchObject({ hasLease: false, phase: "error", error: "PLAYBACK_AUDIO_TIMEOUT" });
  });

  test("rejects command receipts that embed a payload", () => {
    expect(validReceipt(receipt())).toBe(true);
    expect(validReceipt({ ...receipt(), payload: { type: "next" } })).toBe(false);
  });

  test("stale or offline owners cannot remain active or selectable in the picker", async () => {
    await start();
    const local = service.getState();
    const list = connectDeviceList(local, Date.now() + 20001);
    expect(list.map((device) => device.deviceId)).toEqual([DEVICE]);
    expect(list[0]).toMatchObject({ active: false, selectable: false, status: "Offline" });
    const offline = { ...local, devices: local.devices.map((device) => ({ ...device, online: false })) };
    expect(connectDeviceList(offline, Date.now()).some((device) => device.active)).toBe(false);
  });

  test("charges full request time and expires the local lease if renewal fails", async () => {
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE }));
    await start();
    expect(service.getState().hasLease).toBe(true);
    transport.fail = "PLAYBACK_CONNECTION_FAILED";
    await jest.advanceTimersByTimeAsync(4000);
    expect(service.getState()).toMatchObject({ hasLease: false, phase: "reconnecting" });
    expect(audio.silence).toHaveBeenCalled();
  });

  test("rejects a lease response from an older owner epoch", async () => {
    transport.value = response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE }));
    await start();
    const request = jest.spyOn(transport, "request").mockImplementation(async (action, payload, requestId) => {
      if (action === "lease") {
        return response(state({ activeDeviceId: DEVICE, activeInstanceId: INSTANCE, ownerEpoch: 0, leaseUntilMs: Date.now() + 12000 }));
      }
      return SimulatedPlaybackTransport.prototype.request.call(transport, action, payload, requestId);
    });
    await expect(service.request("lease", { epoch: 1 })).rejects.toThrow("PLAYBACK_STALE_STATE");
    expect(audio.silence).toHaveBeenCalled();
    request.mockRestore();
  });
});
