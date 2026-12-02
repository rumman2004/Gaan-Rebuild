jest.mock("expo-crypto", () => jest.requireActual("node:crypto"));

describe("persistent playback installation identity", () => {
  let identity: typeof import("../src/services/playbackSync/identity");
  let storage: typeof import("@react-native-async-storage/async-storage").default;

  beforeEach(async () => {
    jest.resetModules();
    identity = jest.requireActual<typeof import("../src/services/playbackSync/identity")>("../src/services/playbackSync/identity");
    storage = jest.requireMock<{ default: typeof storage }>("@react-native-async-storage/async-storage").default;
    await storage.clear();
  });

  test("keeps installation UUID and editable name independent of the logout-cleared profile", async () => {
    const first = await identity.getPlaybackIdentity();
    expect(first.deviceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await storage.setItem("gaan:profile", "{}");
    await identity.setPlaybackDeviceName("  My phone  ");
    await storage.removeItem("gaan:profile");
    expect(await identity.getPlaybackIdentity()).toEqual({ deviceId: first.deviceId, name: "My phone" });
    expect(JSON.parse((await storage.getItem("gaan.playback.identity.v1")) ?? "null")).toEqual({ deviceId: first.deviceId, name: "My phone" });
    await expect(identity.setPlaybackDeviceName("bad\nname")).rejects.toThrow("printable");
  });

  test("does not return an unpersisted success when saving the UUID fails", async () => {
    jest.mocked(storage.setItem).mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(identity.getPlaybackIdentity()).rejects.toThrow("storage unavailable");
    const recovered = await identity.getPlaybackIdentity();
    expect(await storage.getItem("gaan.playback.identity.v1")).toContain(recovered.deviceId);
  });

  test("reports invalid persisted identity instead of silently creating another device", async () => {
    await storage.setItem("gaan.playback.identity.v1", JSON.stringify({ deviceId: "invalid", name: "Phone" }));
    await expect(identity.getPlaybackIdentity()).rejects.toThrow("PLAYBACK_INVALID_DEVICE_IDENTITY");
    expect(JSON.parse((await storage.getItem("gaan.playback.identity.v1")) ?? "null").deviceId).toBe("invalid");
  });
});
