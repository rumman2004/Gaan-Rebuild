import { createClient, REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js";
import { SupabasePlaybackTransport } from "../src/services/playbackSync/transport";
import { COMMAND, DEVICE, EPOCH, INSTANCE, response, state, USER } from "./playbackSync.fixtures";

jest.mock("../src/services/auth", () => ({ getSupabaseClient: jest.fn(), sessionInfoSync: jest.fn() }));

function harness() {
  const fetcher = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
  const client = createClient("https://playback-tests.invalid", "offline-anon-key", {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }, global: { fetch: fetcher },
  });
  const channels: RealtimeChannel[] = [];
  const createChannel = client.channel.bind(client);
  let subscription: Parameters<RealtimeChannel["subscribe"]>[0];
  jest.spyOn(client, "channel").mockImplementation((topic, options) => {
    const channel = createChannel(topic, options);
    channels.push(channel);
    jest.spyOn(channel, "subscribe").mockImplementation((callback) => {
      subscription = callback;
      callback?.(REALTIME_SUBSCRIBE_STATES.SUBSCRIBED);
      return channel;
    });
    return channel;
  });
  jest.spyOn(client.realtime, "setAuth").mockResolvedValue();
  jest.spyOn(client, "removeChannel").mockResolvedValue("ok");
  let user: string | null = USER;
  const transport = new SupabasePlaybackTransport({ deviceId: DEVICE, instanceId: INSTANCE, userId: USER }, () => client, () => user);
  const respond = (data: unknown, status = 200) => fetcher.mockResolvedValueOnce(new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json" },
  }));
  return { client, fetcher, channels, transport, respond, setUser: (next: string | null) => { user = next; },
    status: (value: REALTIME_SUBSCRIBE_STATES) => subscription?.(value) };
}

describe("mobile Supabase playback adapter, offline HTTP and channel", () => {
  afterEach(() => jest.restoreAllMocks());

  test("sends exact RPC envelope, preserving retry ID and normalizing register to mobile", async () => {
    const h = harness();
    h.respond(response());
    await h.transport.request("register", { name: "Pixel", type: "desktop", platform: "android", appVersion: "1.1.2" }, COMMAND);
    expect(h.fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = h.fetcher.mock.calls[0];
    expect(String(url)).toBe("https://playback-tests.invalid/rest/v1/rpc/playback_request");
    expect(JSON.parse(String(options?.body))).toEqual({ p_device_id: DEVICE, p_instance_id: INSTANCE, p_action: "register",
      p_payload: { name: "Pixel", type: "mobile", platform: "android", appVersion: "1.1.2" }, p_request_id: COMMAND });
    expect(h.client.channel).not.toHaveBeenCalled();
    await h.transport.close();
  });

  test("joins only its private account topic and reauthenticates before rejoining", async () => {
    const h = harness();
    const events = jest.fn(); h.transport.onEvent(events);
    await h.transport.subscribeTopic(state().topic);
    expect(h.client.channel).toHaveBeenCalledWith(state().topic, expect.objectContaining({ config: expect.objectContaining({ private: true }) }));
    h.status(REALTIME_SUBSCRIBE_STATES.CHANNEL_ERROR);
    expect(events).toHaveBeenLastCalledWith({ event: "connection", payload: { phase: "reconnecting", error: "PLAYBACK_CONNECTION_FAILED" } });
    await h.transport.reauthenticate("offline-refreshed-token");
    await h.transport.subscribeTopic(state().topic);
    expect(h.client.realtime.setAuth).toHaveBeenCalledWith("offline-refreshed-token");
    expect(h.client.channel).toHaveBeenCalledTimes(2);
    await expect(h.transport.subscribeTopic(`playback:${DEVICE}:${EPOCH}`)).rejects.toThrow("PLAYBACK_INVALID_RESPONSE");
    await h.transport.close();
  });

  test.each([
    [401, "PGRST301", "JWT expired", "PLAYBACK_SESSION_EXPIRED"],
    [404, "PGRST202", "Missing function", "PLAYBACK_SETUP_REQUIRED"],
    [400, "P0001", "PLAYBACK_DEVICE_REVOKED", "PLAYBACK_DEVICE_REVOKED"],
  ])("exposes HTTP %i failure as %s without successful empty state", async (status, code, message, expected) => {
    const h = harness();
    h.respond({ code, message, details: null, hint: null }, status);
    await expect(h.transport.request("get", {}, COMMAND)).rejects.toThrow(expected);
    await h.transport.close();
  });

  test("rejects malformed or cross-account state and sends no RPC after account change", async () => {
    const h = harness();
    h.respond(response(state({ userId: DEVICE })));
    await expect(h.transport.request("get", {}, COMMAND)).rejects.toThrow("PLAYBACK_INVALID_RESPONSE");
    h.respond({ state: {} });
    await expect(h.transport.request("get", {}, COMMAND)).rejects.toThrow("PLAYBACK_INVALID_RESPONSE");
    h.setUser(null);
    await expect(h.transport.request("get", {}, COMMAND)).rejects.toThrow("PLAYBACK_SESSION_CHANGED");
    expect(h.fetcher).toHaveBeenCalledTimes(2);
    await h.transport.close();
  });

  test("refreshes a rejected token once and retains the identical command retry envelope", async () => {
    const h = harness();
    const user = { id: USER, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2026-01-01T00:00:00Z" };
    jest.spyOn(h.client.auth, "refreshSession").mockResolvedValue({ data: {
      session: { access_token: "offline-refreshed-token", refresh_token: "offline-refresh-token", expires_in: 3600, token_type: "bearer", user }, user,
    }, error: null });
    h.respond({ code: "PGRST301", message: "JWT expired" }, 401);
    h.respond(response());
    await h.transport.request("command", { type: "next" }, COMMAND);
    expect(h.fetcher).toHaveBeenCalledTimes(2);
    expect(h.fetcher.mock.calls[0][1]?.body).toBe(h.fetcher.mock.calls[1][1]?.body);
    expect(h.client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(h.client.realtime.setAuth).toHaveBeenCalledWith("offline-refreshed-token");
    await h.transport.close();
  });

  test("normalizes SQL NULL active flag in devices list to false when no device is active", async () => {
    const h = harness();
    const res = response(state({ activeDeviceId: null, activeInstanceId: null }));
    (res.devices[0] as unknown as Record<string, unknown>).active = null;
    h.respond(res);
    const parsed = (await h.transport.request(
      "register",
      { name: "Pixel", type: "mobile", platform: "android", appVersion: "1.1.2" },
      COMMAND
    )) as { devices: { active: boolean }[] };
    expect(parsed.devices[0].active).toBe(false);
    await h.transport.close();
  });
});
