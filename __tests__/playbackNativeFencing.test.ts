const mockListeners: Record<string, (payload: unknown) => void> = {};
let mockEpoch = -1;
const mockNative = {
  setPlaybackLeaseRequired: jest.fn(async () => {}),
  setPlaybackLease: jest.fn(async (_account: string, _instance: string, epoch: number) => {
    if (epoch < mockEpoch) throw new Error("PLAYBACK_STALE_STATE");
    mockEpoch = epoch;
  }),
  clearPlaybackLease: jest.fn(async () => {}),
  addListener: jest.fn((event: string, listener: (payload: unknown) => void) => {
    mockListeners[event] = listener;
    return { remove: jest.fn() };
  }),
};

jest.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: jest.fn(() => mockNative),
}));

type AudioBridge = typeof import("../src/services/audioBridge");
let bridge: AudioBridge;

describe("native playback lease bridge", () => {
  beforeEach(async () => {
    jest.resetModules();
    jest.doMock("expo-modules-core", () => ({
      requireOptionalNativeModule: jest.fn(() => mockNative),
    }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    bridge = require("../src/services/audioBridge") as AudioBridge;
    mockEpoch = -1;
    jest.clearAllMocks();
  });

  test("forwards lease state and rejects an older epoch", async () => {
    await bridge.setNativePlaybackLeaseRequired(true);
    await bridge.setNativePlaybackLease("user", "instance", 4, 5000);
    await expect(bridge.setNativePlaybackLease("user", "instance", 3, 5000)).rejects.toThrow("PLAYBACK_STALE_STATE");
    await bridge.clearNativePlaybackLease();
    expect(mockNative.setPlaybackLease).toHaveBeenCalledWith("user", "instance", 4, 5000);
  });

  test("propagates a native watchdog expiry event without a renewal", () => {
    const listener = jest.fn();
    const off = bridge.subscribeAudioEvent("onLeaseExpired", listener);
    mockListeners.onLeaseExpired?.({ ownerEpoch: 4 });
    expect(listener).toHaveBeenCalledWith({ ownerEpoch: 4 });
    off();
  });
});
