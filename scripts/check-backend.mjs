import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

export const PROJECT_REF = "hbzwisaftgjkcnnknhou";
export const REQUIRED_ENV = ["GAAN_SUPABASE_URL", "GAAN_SUPABASE_KEY", "BACKEND_CHECK_EMAIL", "BACKEND_CHECK_PASSWORD"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function expectedConfig(env) {
  if (REQUIRED_ENV.some((name) => !env[name]?.trim())) return false;
  try {
    const url = new URL(env.GAAN_SUPABASE_URL);
    const key = env.GAAN_SUPABASE_KEY;
    if (url.protocol !== "https:" || url.hostname !== `${PROJECT_REF}.supabase.co` || key.startsWith("sb_secret_")) return false;
    if (key.startsWith("sb_publishable_")) return true;
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims.role === "anon" && (!claims.ref || claims.ref === PROJECT_REF);
  } catch {
    return false;
  }
}

export function isPlaybackResponse(value, userId, identity, online) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const response = value;
  const state = response.state;
  if (!state || typeof state !== "object" || Array.isArray(state) || state.userId !== userId ||
      !UUID.test(state.transportEpoch) || state.topic !== `playback:${userId}:${state.transportEpoch}` ||
      !Number.isSafeInteger(state.ownerEpoch) || !Number.isSafeInteger(state.seq) ||
      !(state.activeDeviceId === null || UUID.test(state.activeDeviceId)) ||
      !(state.activeInstanceId === null || UUID.test(state.activeInstanceId)) ||
      !(state.leaseUntilMs === null || Number.isFinite(state.leaseUntilMs)) ||
      !(state.blockedUntilMs === null || Number.isFinite(state.blockedUntilMs)) ||
      !(state.track === null || (state.track && typeof state.track === "object" && !Array.isArray(state.track))) ||
      !Array.isArray(state.queuePreview) || !Number.isFinite(state.queueRevision) ||
      !Number.isFinite(state.queueLength) || !Number.isFinite(state.index) ||
      !Number.isFinite(state.positionMs) || !Number.isFinite(state.anchorMs) ||
      typeof state.playing !== "boolean" || !Number.isFinite(state.volume) || typeof state.muted !== "boolean" ||
      typeof state.shuffle !== "boolean" || !["off", "all", "one"].includes(state.repeat) ||
      !Number.isFinite(state.playbackRate) || !Number.isFinite(state.autoplayCount) ||
      !(state.playingFrom === null || typeof state.playingFrom === "string") ||
      !Number.isFinite(state.serverMs) ||
      !Array.isArray(response.devices) || !Array.isArray(response.commands) || !Number.isFinite(response.serverMs)) return false;
  if (!response.devices.every((device) => device && typeof device === "object" && UUID.test(device.deviceId) &&
      UUID.test(device.instanceId) && typeof device.name === "string" &&
      ["desktop", "mobile", "web"].includes(device.type) && typeof device.platform === "string" &&
      typeof device.appVersion === "string" && Number.isFinite(device.lastSeenMs) &&
      typeof device.online === "boolean" && (typeof device.active === "boolean" || device.active === null) &&
      Number.isFinite(device.volume) && typeof device.muted === "boolean")) return false;
  if (!response.commands.every((command) => command && typeof command === "object" && !("payload" in command) &&
      UUID.test(command.commandId) && UUID.test(command.sourceDeviceId) &&
      typeof command.action === "string" && typeof command.type === "string" &&
      (command.targetDeviceId === null || UUID.test(command.targetDeviceId)) &&
      (command.targetInstanceId === null || UUID.test(command.targetInstanceId)) &&
      ["pending", "applied", "failed", "superseded"].includes(command.status) &&
      Number.isSafeInteger(command.ownerEpoch) && Number.isSafeInteger(command.seq) &&
      (command.errorCode === null || typeof command.errorCode === "string") &&
      Number.isFinite(command.createdMs) && (command.acknowledgedMs === null || Number.isFinite(command.acknowledgedMs)))) return false;
  const ownDevice = response.devices.find((device) => device.deviceId === identity.deviceId && device.instanceId === identity.instanceId);
  return !!ownDevice && ownDevice.online === online;
}

function print(name, passed) {
  console.log(`${passed ? "PASS" : "FAIL"} ${name}`);
}

function stableUuid(value) {
  const hex = createHash("sha256").update(value).digest("hex").slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ((Number.parseInt(hex[16], 16) & 3) | 8).toString(16);
  const compact = hex.join("");
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

export async function runBackendCheck(env = process.env) {
  const result = { auth: false, register: false, heartbeat: false, realtime: false, disconnect: false, cleanup: true };
  if (!expectedConfig(env)) {
    for (const name of ["auth", "playback register", "playback heartbeat", "realtime authorization", "playback disconnect", "cleanup"]) print(name, false);
    return false;
  }

  const client = createClient(env.GAAN_SUPABASE_URL, env.GAAN_SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  let userId = null;
  const accountId = env.BACKEND_CHECK_EMAIL.trim().toLowerCase();
  const deviceId = stableUuid(`${accountId}:backend-check:device`);
  const instanceId = stableUuid(`${accountId}:backend-check:instance`);
  let topic = null;
  let channel = null;

  try {
    const signedIn = await client.auth.signInWithPassword({
      email: env.BACKEND_CHECK_EMAIL,
      password: env.BACKEND_CHECK_PASSWORD,
    });
    userId = signedIn.data.user?.id ?? null;
    result.auth = !signedIn.error && !!signedIn.data.session && !!userId;
  } catch {
    result.auth = false;
  }
  print("auth", result.auth);

  if (result.auth) {
    try {
      const { data, error } = await client.rpc("playback_request", {
        p_device_id: deviceId,
        p_instance_id: instanceId,
        p_action: "register",
        p_payload: { name: "backend-contract-check", type: "mobile", platform: "node", appVersion: "contract-check" },
        p_request_id: randomUUID(),
      });
      result.register = !error && isPlaybackResponse(data, userId, { deviceId, instanceId }, true);
      topic = result.register ? data.state.topic : null;
    } catch {
      result.register = false;
    }
    print("playback register", result.register);

    if (result.register) {
      try {
        const { data, error } = await client.rpc("playback_request", {
          p_device_id: deviceId,
          p_instance_id: instanceId,
          p_action: "heartbeat",
          p_payload: {},
          p_request_id: randomUUID(),
        });
        result.heartbeat = !error && isPlaybackResponse(data, userId, { deviceId, instanceId }, true);
      } catch {
        result.heartbeat = false;
      }
    }
    print("playback heartbeat", result.heartbeat);

    if (result.register) {
      try {
        channel = client.channel(topic, { config: { private: true } });
        result.realtime = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve(false), 10000);
          channel.subscribe((status) => {
            if (status === "SUBSCRIBED") {
              clearTimeout(timer);
              resolve(true);
            } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
              clearTimeout(timer);
              resolve(false);
            }
          });
        });
      } catch {
        result.realtime = false;
      }
    }
    print("realtime authorization", result.realtime);

    if (result.register) {
      try {
        const { data, error } = await client.rpc("playback_request", {
          p_device_id: deviceId,
          p_instance_id: instanceId,
          p_action: "disconnect",
          p_payload: {},
          p_request_id: randomUUID(),
        });
        result.disconnect = !error && isPlaybackResponse(data, userId, { deviceId, instanceId }, false);
      } catch {
        result.disconnect = false;
      }
    }
    print("playback disconnect", result.disconnect);
  } else {
    print("playback register", false);
    print("playback heartbeat", false);
    print("realtime authorization", false);
    print("playback disconnect", false);
  }

  try {
    if (channel) result.cleanup = (await client.removeChannel(channel)) === "ok";
    const { error } = await client.auth.signOut();
    result.cleanup = result.cleanup && !error;
  } catch {
    result.cleanup = false;
  }
  print("cleanup", result.cleanup);
  return Object.values(result).every(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runBackendCheck().then((passed) => {
    process.exitCode = passed ? 0 : 1;
  }).catch(() => {
    for (const name of ["auth", "playback register", "playback heartbeat", "realtime authorization", "playback disconnect", "cleanup"]) print(name, false);
    process.exitCode = 1;
  });
}
