import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";

const IDENTITY_KEY = "gaan.playback.identity.v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlaybackIdentity {
  deviceId: string;
  name: string;
}

let identityTask: Promise<PlaybackIdentity> | null = null;

export function newPlaybackUuid(): string {
  return Crypto.randomUUID();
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

export async function getPlaybackIdentity(): Promise<PlaybackIdentity> {
  if (!identityTask) {
    identityTask = (async () => {
      const raw = await AsyncStorage.getItem(IDENTITY_KEY);
      if (raw) {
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
      const identity = { deviceId: newPlaybackUuid(), name: defaultPlaybackDeviceName() };
      await AsyncStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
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
  await AsyncStorage.setItem(IDENTITY_KEY, JSON.stringify(next));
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
