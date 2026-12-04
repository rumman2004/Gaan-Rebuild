import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { sha256Bytes, utf8Encode } from "../../utils/crypto";
import { getSecret, setSecret } from "../secure";

const IDENTITY_KEY = "gaan.playback.identity.v1";
const SECURE_IDENTITY_KEY = "playback_device_identity_v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlaybackIdentity {
  deviceId: string;
  name: string;
}

let identityTask: Promise<PlaybackIdentity> | null = null;

export function newPlaybackUuid(): string {
  return Crypto.randomUUID();
}

export function deterministicDeviceUuid(seed: string): string {
  const digest = sha256Bytes(utf8Encode(`gaan:playback:device:${seed}`)).slice(0, 16);
  digest[6] = (digest[6]! & 0x0f) | 0x40;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

export function installPlaybackCrypto(): void {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") return;
  if (!cryptoObject || typeof cryptoObject.getRandomValues !== "function") {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: { getRandomValues: Crypto.getRandomValues, randomUUID: Crypto.randomUUID },
    });
    return;
  }
  Object.defineProperty(cryptoObject, "randomUUID", { configurable: true, value: Crypto.randomUUID });
}

export function defaultPlaybackDeviceName(): string {
  return Platform.OS === "ios" ? "This iPhone" : "This Android phone";
}

function parseIdentity(raw: string): PlaybackIdentity {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    console.error("[Gaan] Invalid persisted playback identity:", error);
    throw new Error("PLAYBACK_INVALID_DEVICE_IDENTITY");
  }
  if (!parsed || typeof parsed !== "object" || !("deviceId" in parsed) || !("name" in parsed) ||
      typeof parsed.deviceId !== "string" || !UUID.test(parsed.deviceId) || typeof parsed.name !== "string") {
    throw new Error("PLAYBACK_INVALID_DEVICE_IDENTITY");
  }
  return { deviceId: parsed.deviceId, name: playbackDeviceName(parsed.name) };
}

async function persistIdentity(identity: PlaybackIdentity): Promise<void> {
  const serialized = JSON.stringify(identity);
  await Promise.all([
    AsyncStorage.setItem(IDENTITY_KEY, serialized),
    setSecret(SECURE_IDENTITY_KEY, serialized).catch(() => undefined),
  ]);
}

async function deriveStableFallbackDeviceId(): Promise<string> {
  try {
    if (Platform.OS === "android" && typeof Application.getAndroidId === "function") {
      const androidId = Application.getAndroidId()?.trim();
      if (androidId) return deterministicDeviceUuid(`android:${androidId}`);
    }
  } catch {
    // Fall back to random UUID if platform hardware/install ID is unavailable.
  }
  return newPlaybackUuid();
}

export function resetPlaybackIdentityCache(): void {
  identityTask = null;
}

export async function getPlaybackIdentity(): Promise<PlaybackIdentity> {
  if (!identityTask) {
    identityTask = (async () => {
      const rawAsync = await AsyncStorage.getItem(IDENTITY_KEY);
      if (rawAsync) {
        const identity = parseIdentity(rawAsync);
        // Mirror legacy AsyncStorage identity into SecureStore so a future reinstall preserves it.
        const rawSecure = await getSecret(SECURE_IDENTITY_KEY).catch(() => "");
        if (!rawSecure) {
          await setSecret(SECURE_IDENTITY_KEY, JSON.stringify(identity)).catch(() => undefined);
        }
        return identity;
      }

      const rawSecure = await getSecret(SECURE_IDENTITY_KEY).catch(() => "");
      if (rawSecure) {
        try {
          const restored = parseIdentity(rawSecure);
          await AsyncStorage.setItem(IDENTITY_KEY, JSON.stringify(restored));
          return restored;
        } catch {
          // Ignore corrupted secondary backup and regenerate safely.
        }
      }

      const identity: PlaybackIdentity = {
        deviceId: await deriveStableFallbackDeviceId(),
        name: defaultPlaybackDeviceName(),
      };
      await persistIdentity(identity);
      return identity;
    })().catch((error: unknown) => {
      identityTask = null;
      throw error;
    });
  }
  return identityTask;
}

export async function setPlaybackDeviceName(value: string): Promise<PlaybackIdentity> {
  const name = playbackDeviceName(value);
  const identity = await getPlaybackIdentity();
  const next = { ...identity, name };
  await persistIdentity(next);
  identityTask = Promise.resolve(next);
  return next;
}

export function playbackDeviceName(value: string): string {
  const name = value.trim();
  if (!name || [...name].length > 64 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error("Device name must be 1-64 printable characters.");
  }
  return name;
}
