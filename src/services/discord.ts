/**
 * Discord Rich Presence for GAAN Mobile (iOS & Android).
 *
 * Uses Discord's Gateway WebSocket (`wss://gateway.discord.gg/?v=9&encoding=json`) with the
 * user's session token stored locally in OS Keychain / Keystore via `src/services/secure.ts`.
 * External artwork and the GAAN icon are registered via `/applications/1518210534070292541/external-assets`
 * so Listening status displays GAAN branding cleanly across Discord.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { create } from "zustand";
import type { Track } from "../types";
import { getSecret, setSecret } from "./secure";

export const DISCORD_APP_ID = "1518210534070292541";
export const GAAN_APP_NAME = "Gaan";
export const GAAN_ICON_URL = "https://raw.githubusercontent.com/rumman2004/Gaan/main/assets/Gaan.png";
export const GAAN_WEBSITE_URL = "https://gaan.website";

const DISCORD_GATEWAY_URL = "wss://gateway.discord.gg/?v=9&encoding=json";
const DISCORD_API_BASE = "https://discord.com/api/v10";
const TOKEN_SECRET_KEY = "discord_token";
const CONFIG_STORAGE_KEY = "gaan:discord_config";
const PROFILE_STORAGE_KEY = "gaan:discord_profile";

export type DiscordImageOption = "song_art" | "gaan_logo" | "custom_url" | "none";

export interface DiscordConfig {
  enabled: boolean;
  showWhenPaused: boolean;
  largeImageType: DiscordImageOption;
  largeImageCustomUrl: string;
  smallImageType: DiscordImageOption;
  smallImageCustomUrl: string;
  button2Enabled: boolean;
}

export interface DiscordProfile {
  id?: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
}

export interface DiscordPlaybackSnapshot {
  track: Track | null;
  playing: boolean;
  positionSec: number;
  updatedAtMs: number;
}

export interface DiscordState {
  config: DiscordConfig;
  accountConnected: boolean;
  gatewayConnected: boolean;
  connecting: boolean;
  profile: DiscordProfile | null;
  lastError: string | null;
  updateConfig(patch: Partial<DiscordConfig>): Promise<void>;
  connect(): Promise<boolean>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
}

export const DEFAULT_DISCORD_CONFIG: DiscordConfig = {
  enabled: true,
  showWhenPaused: true,
  largeImageType: "song_art",
  largeImageCustomUrl: "",
  smallImageType: "gaan_logo",
  smallImageCustomUrl: "",
  button2Enabled: true,
};

function clampDiscordText(value: string | undefined | null, fallback: string, minLen = 2, maxLen = 128): string {
  const clean = (value ?? "").replace(/\s+/g, " ").trim();
  const base = clean.length >= minLen ? clean : fallback;
  return base.length > maxLen ? `${base.slice(0, maxLen - 1)}…` : base;
}

export function sanitizeHttpUrl(value: string | undefined | null): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    /* invalid url */
  }
  return "";
}

export function sanitizeExtractedToken(raw: string | undefined | null): string {
  const trimmed = (raw ?? "").trim().replace(/^["']|["']$/g, "");
  if (trimmed.length < 24 || trimmed.startsWith("mfa.expired")) return "";
  return trimmed;
}

export function normalizeDiscordConfig(partial?: Partial<DiscordConfig> | null): DiscordConfig {
  const validOpt = (v: unknown, fb: DiscordImageOption): DiscordImageOption =>
    v === "song_art" || v === "gaan_logo" || v === "custom_url" || v === "none" ? v : fb;
  return {
    enabled: typeof partial?.enabled === "boolean" ? partial.enabled : DEFAULT_DISCORD_CONFIG.enabled,
    showWhenPaused:
      typeof partial?.showWhenPaused === "boolean" ? partial.showWhenPaused : DEFAULT_DISCORD_CONFIG.showWhenPaused,
    largeImageType: validOpt(partial?.largeImageType, DEFAULT_DISCORD_CONFIG.largeImageType),
    largeImageCustomUrl:
      typeof partial?.largeImageCustomUrl === "string"
        ? partial.largeImageCustomUrl.trim()
        : DEFAULT_DISCORD_CONFIG.largeImageCustomUrl,
    smallImageType: validOpt(partial?.smallImageType, DEFAULT_DISCORD_CONFIG.smallImageType),
    smallImageCustomUrl:
      typeof partial?.smallImageCustomUrl === "string"
        ? partial.smallImageCustomUrl.trim()
        : DEFAULT_DISCORD_CONFIG.smallImageCustomUrl,
    button2Enabled:
      typeof partial?.button2Enabled === "boolean" ? partial.button2Enabled : DEFAULT_DISCORD_CONFIG.button2Enabled,
  };
}

export function resolveImageUrlForOption(option: DiscordImageOption, customUrl: string, track: Track): string {
  if (option === "none") return "";
  if (option === "gaan_logo") return GAAN_ICON_URL;
  if (option === "custom_url") return sanitizeHttpUrl(customUrl) || GAAN_ICON_URL;
  return sanitizeHttpUrl(track.thumb) || GAAN_ICON_URL;
}

export function buildYoutubeListenUrl(track: Track): string {
  const id = (track.id ?? "").trim();
  if (!id || id.startsWith("local:") || id.startsWith("opened:") || id.startsWith("spotify:")) return "";
  return `https://music.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

const DISCORD_CAPABILITIES = (1 << 4) | (1 << 5) | (1 << 12) | (1 << 16);

/** User tokens must NOT send `intents`; use capabilities + OS properties only. */
export function buildGatewayIdentifyPayload(token: string, osName = Platform.OS === "ios" ? "iOS" : "Android"): Record<string, unknown> {
  return {
    op: 2,
    d: {
      token,
      capabilities: DISCORD_CAPABILITIES,
      properties: {
        os: osName,
        browser: Platform.OS === "ios" ? "Discord iOS" : "Discord Android",
        device: "",
      },
      presence: {
        status: "online",
        since: 0,
        activities: [],
        afk: false,
      },
    },
  };
}

export function buildGatewayPresencePayload(
  snapshot: DiscordPlaybackSnapshot,
  config: DiscordConfig,
  assetMap: Map<string, string>,
): Record<string, unknown> {
  const { track, playing, positionSec, updatedAtMs } = snapshot;
  if (!config.enabled || !track || !track.id || (!playing && !config.showWhenPaused)) {
    return {
      op: 3,
      d: {
        since: Date.now(),
        activities: [],
        status: "online",
        afk: false,
      },
    };
  }

  const details = clampDiscordText(track.title, GAAN_APP_NAME);
  const stateBase = track.artist || track.album || GAAN_APP_NAME;
  const state = clampDiscordText(playing ? stateBase : `${stateBase} (Paused)`, GAAN_APP_NAME);

  const largeRaw = resolveImageUrlForOption(config.largeImageType, config.largeImageCustomUrl, track);
  const smallRaw = resolveImageUrlForOption(config.smallImageType, config.smallImageCustomUrl, track);
  const largeAsset = largeRaw ? assetMap.get(largeRaw) : undefined;
  const smallAsset = smallRaw ? assetMap.get(smallRaw) : undefined;

  const assets: Record<string, string> = {};
  if (largeAsset) {
    assets.large_image = largeAsset;
    assets.large_text = clampDiscordText(track.album || track.title, GAAN_APP_NAME);
  }
  if (smallAsset) {
    assets.small_image = smallAsset;
    assets.small_text = playing ? GAAN_APP_NAME : `${GAAN_APP_NAME} · Paused`;
  }

  const buttonLabels: string[] = [];
  const buttonUrls: string[] = [];
  const ytUrl = buildYoutubeListenUrl(track);
  if (ytUrl) {
    buttonLabels.push("Listen on YouTube Music");
    buttonUrls.push(ytUrl);
  }
  if (config.button2Enabled) {
    buttonLabels.push("Go to Gaan");
    buttonUrls.push(GAAN_WEBSITE_URL);
  }

  const activity: Record<string, unknown> = {
    application_id: DISCORD_APP_ID,
    name: GAAN_APP_NAME,
    type: 2,
    status_display_type: 1,
    details,
    state,
  };
  if (Object.keys(assets).length > 0) activity.assets = assets;
  if (buttonLabels.length > 0) {
    activity.buttons = buttonLabels.slice(0, 2);
    activity.metadata = { button_urls: buttonUrls.slice(0, 2) };
  }
  if (playing) {
    const startMs = Math.max(0, Math.round(updatedAtMs - Math.max(0, positionSec) * 1000));
    const timestamps: Record<string, number> = { start: startMs };
    if (track.duration && track.duration > 0) {
      timestamps.end = Math.round(startMs + track.duration * 1000);
    }
    activity.timestamps = timestamps;
  }

  return {
    op: 3,
    d: {
      since: Date.now(),
      activities: [activity],
      status: "online",
      afk: false,
    },
  };
}

/* ─── Runtime & WebView login bridge ───────────────────────────────────── */

let connectHandler: (() => Promise<string | null>) | null = null;
let cachedToken = "";
let ws: WebSocket | null = null;
let wsReady = false;
let wsConnecting = false;
let wsSeq: number | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
const assetCache = new Map<string, string>();
let lastPlayback: DiscordPlaybackSnapshot = {
  track: null,
  playing: false,
  positionSec: 0,
  updatedAtMs: Date.now(),
};

export function setDiscordConnectHandler(handler: (() => Promise<string | null>) | null): void {
  connectHandler = handler;
}

function buildAvatarUrl(u: { id?: string; avatar?: string | null } | null | undefined): string | undefined {
  if (!u?.id || !u.avatar) return undefined;
  return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`;
}

async function fetchProfile(token: string): Promise<DiscordProfile | null> {
  try {
    const res = await fetch(`${DISCORD_API_BASE}/users/@me`, {
      headers: { Authorization: token },
    });
    if (!res.ok) return null;
    const u = (await res.json()) as { id?: string; username?: string; global_name?: string; avatar?: string | null };
    return {
      id: u.id,
      username: u.username,
      displayName: u.global_name || u.username,
      avatarUrl: buildAvatarUrl(u),
    };
  } catch {
    return null;
  }
}

async function resolveExternalAssets(token: string, urls: string[]): Promise<void> {
  const missing = [...new Set(urls.map((u) => sanitizeHttpUrl(u)).filter((u) => u && !assetCache.has(u)))];
  if (missing.length === 0) return;

  try {
    const res = await fetch(`${DISCORD_API_BASE}/applications/${DISCORD_APP_ID}/external-assets`, {
      method: "POST",
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ urls: missing.slice(0, 4) }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as Array<{ url?: string; external_asset_path?: string }>;
    if (!Array.isArray(data)) return;
    for (const item of data) {
      if (item?.url && item?.external_asset_path) {
        if (assetCache.size > 250) {
          const oldest = assetCache.keys().next().value;
          if (oldest) assetCache.delete(oldest);
        }
        assetCache.set(item.url, `mp:${item.external_asset_path}`);
      }
    }
  } catch {
    /* keep presence updating without asset if API fails transiently */
  }
}

function disconnectGateway(clearReconnect = false): void {
  if (clearReconnect && reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  wsReady = false;
  wsConnecting = false;
  wsSeq = null;
  if (ws) {
    try {
      ws.close(1000, "disconnect");
    } catch {
      /* ignore */
    }
    ws = null;
  }
  useDiscord.setState({ gatewayConnected: false });
}

function scheduleReconnect(): void {
  const { config } = useDiscord.getState();
  if (!config.enabled || !cachedToken) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const delay = Math.min(60_000, 3_000 * Math.pow(2, Math.min(reconnectAttempt, 4)));
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (useDiscord.getState().config.enabled && cachedToken) {
      void connectGateway();
    }
  }, delay);
}

function schedulePresenceSync(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void pushPresenceNow();
  }, 150);
}

async function verifyTokenStatus(token: string): Promise<"valid" | "invalid" | "error"> {
  try {
    const res = await fetch(`${DISCORD_API_BASE}/users/@me`, {
      headers: { Authorization: token },
    });
    if (res.ok) return "valid";
    if (res.status === 401 || res.status === 403) return "invalid";
    return "error";
  } catch {
    return "error";
  }
}

let authFailStreak = 0;

async function connectGateway(): Promise<void> {
  const { config } = useDiscord.getState();
  if (!config.enabled || !cachedToken || wsConnecting || wsReady) return;
  if (typeof WebSocket === "undefined") {
    useDiscord.setState({ lastError: "WebSocket unavailable" });
    return;
  }

  wsConnecting = true;
  try {
    const socket = new WebSocket(DISCORD_GATEWAY_URL);
    ws = socket;

    socket.onopen = () => {
      useDiscord.setState({ lastError: null });
    };

    socket.onmessage = (event) => {
      if (ws !== socket) return;
      let payload: { op?: number; t?: string; s?: number | null; d?: unknown } | null = null;
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!payload) return;
      if (typeof payload.s === "number") wsSeq = payload.s;

      if (payload.op === 10) {
        const interval = Number((payload.d as { heartbeat_interval?: number })?.heartbeat_interval) || 41250;
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          try {
            if (ws === socket && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ op: 1, d: wsSeq }));
            }
          } catch {
            /* close event handles reconnect */
          }
        }, interval);
        socket.send(JSON.stringify(buildGatewayIdentifyPayload(cachedToken)));
      } else if (payload.op === 1) {
        try {
          socket.send(JSON.stringify({ op: 1, d: wsSeq }));
        } catch {
          /* ignore */
        }
      } else if (payload.op === 7 || payload.op === 9) {
        disconnectGateway(false);
        scheduleReconnect();
      } else if (payload.op === 0 && payload.t === "READY") {
        wsReady = true;
        wsConnecting = false;
        reconnectAttempt = 0;
        authFailStreak = 0;
        const u = (payload.d as { user?: { id?: string; username?: string; global_name?: string; avatar?: string | null } })
          ?.user;
        if (u) {
          const profile: DiscordProfile = {
            id: u.id,
            username: u.username,
            displayName: u.global_name || u.username,
            avatarUrl: buildAvatarUrl(u),
          };
          useDiscord.setState({ profile, gatewayConnected: true, lastError: null });
          void AsyncStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile)).catch(() => undefined);
        } else {
          useDiscord.setState({ gatewayConnected: true, lastError: null });
        }
        schedulePresenceSync();
      }
    };

    socket.onclose = (ev) => {
      if (ws !== socket) return;
      const activeToken = cachedToken;
      disconnectGateway(false);
      if (ev.code === 4004 && activeToken) {
        void verifyTokenStatus(activeToken).then((status) => {
          if (status === "invalid") {
            cachedToken = "";
            void setSecret(TOKEN_SECRET_KEY, "").catch(() => undefined);
            void AsyncStorage.removeItem(PROFILE_STORAGE_KEY).catch(() => undefined);
            useDiscord.setState({
              accountConnected: false,
              profile: null,
              lastError: "Discord session expired. Please sign in again.",
            });
          } else {
            authFailStreak += 1;
            useDiscord.setState({
              lastError: "Discord Gateway paused updates; your account stays linked.",
            });
            if (useDiscord.getState().config.enabled && cachedToken && authFailStreak <= 2) {
              scheduleReconnect();
            }
          }
        });
      } else if (useDiscord.getState().config.enabled && cachedToken) {
        scheduleReconnect();
      }
    };

    socket.onerror = () => {
      if (ws !== socket) return;
      useDiscord.setState({ lastError: "Discord connection failed" });
    };
  } finally {
    wsConnecting = false;
  }
}

async function pushPresenceNow(): Promise<void> {
  if (!wsReady || !ws || ws.readyState !== WebSocket.OPEN || !cachedToken) return;
  const { config } = useDiscord.getState();
  if (config.enabled && lastPlayback.track && (lastPlayback.playing || config.showWhenPaused)) {
    const urls: string[] = [];
    const l = resolveImageUrlForOption(config.largeImageType, config.largeImageCustomUrl, lastPlayback.track);
    const s = resolveImageUrlForOption(config.smallImageType, config.smallImageCustomUrl, lastPlayback.track);
    if (l) urls.push(l);
    if (s) urls.push(s);
    if (urls.length > 0) await resolveExternalAssets(cachedToken, urls);
  }
  if (!wsReady || !ws || ws.readyState !== WebSocket.OPEN) return;
  const frame = buildGatewayPresencePayload(lastPlayback, config, assetCache);
  try {
    ws.send(JSON.stringify(frame));
  } catch {
    /* ignore */
  }
}

export const useDiscord = create<DiscordState>((set, get) => ({
  config: { ...DEFAULT_DISCORD_CONFIG },
  accountConnected: false,
  gatewayConnected: false,
  connecting: false,
  profile: null,
  lastError: null,

  updateConfig: async (patch) => {
    const next = normalizeDiscordConfig({ ...get().config, ...patch });
    set({ config: next });
    await AsyncStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
    if (!next.enabled) {
      await pushPresenceNow();
      disconnectGateway(true);
    } else if (cachedToken) {
      if (!wsReady && !wsConnecting) void connectGateway();
      else schedulePresenceSync();
    }
  },

  connect: async () => {
    if (get().connecting) return false;
    if (!connectHandler) {
      set({ lastError: "Discord login view isn't ready" });
      return false;
    }
    set({ connecting: true, lastError: null });
    try {
      const raw = await connectHandler();
      const token = sanitizeExtractedToken(raw);
      if (!token) return false;
      const profile = await fetchProfile(token);
      if (!profile) {
        set({ lastError: "Could not verify Discord account" });
        return false;
      }
      cachedToken = token;
      await setSecret(TOKEN_SECRET_KEY, token);
      await AsyncStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile)).catch(() => undefined);
      set({ accountConnected: true, profile, lastError: null });
      if (get().config.enabled) {
        await connectGateway();
      }
      return true;
    } finally {
      set({ connecting: false });
    }
  },

  disconnect: async () => {
    if (wsReady && ws) {
      try {
        ws.send(
          JSON.stringify({
            op: 3,
            d: { since: Date.now(), activities: [], status: "online", afk: false },
          }),
        );
      } catch {
        /* ignore */
      }
    }
    cachedToken = "";
    assetCache.clear();
    disconnectGateway(true);
    await setSecret(TOKEN_SECRET_KEY, "").catch(() => undefined);
    await AsyncStorage.removeItem(PROFILE_STORAGE_KEY).catch(() => undefined);
    set({ accountConnected: false, gatewayConnected: false, profile: null, lastError: null });
  },

  refresh: async () => {
    if (!cachedToken) return;
    if (useDiscord.getState().config.enabled && !wsReady && !wsConnecting) {
      await connectGateway();
    } else {
      await pushPresenceNow();
    }
  },
}));

export async function initDiscord(): Promise<void> {
  try {
    const [rawCfg, rawProfile, token] = await Promise.all([
      AsyncStorage.getItem(CONFIG_STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(PROFILE_STORAGE_KEY).catch(() => null),
      getSecret(TOKEN_SECRET_KEY).catch(() => ""),
    ]);

    const config = rawCfg ? normalizeDiscordConfig(JSON.parse(rawCfg) as Partial<DiscordConfig>) : DEFAULT_DISCORD_CONFIG;
    const profile = rawProfile ? (JSON.parse(rawProfile) as DiscordProfile) : null;
    cachedToken = sanitizeExtractedToken(token);

    useDiscord.setState({
      config,
      profile,
      accountConnected: Boolean(cachedToken),
    });

    if (cachedToken && config.enabled) {
      void connectGateway();
    }
  } catch {
    /* ignore bootstrap failure */
  }
}

export function onDiscordPlaybackEvent(
  type: string,
  track: Track | null | undefined,
  positionSec: number,
): void {
  if (type === "stop") {
    lastPlayback = { track: null, playing: false, positionSec: 0, updatedAtMs: Date.now() };
  } else if (track?.id) {
    const playing = type === "start" || type === "resume" || type === "progress" || type === "seek";
    lastPlayback = {
      track,
      playing,
      positionSec: Math.max(0, positionSec || 0),
      updatedAtMs: Date.now(),
    };
  } else if (type === "pause") {
    lastPlayback = {
      ...lastPlayback,
      playing: false,
      positionSec: Math.max(0, positionSec || lastPlayback.positionSec),
      updatedAtMs: Date.now(),
    };
  }

  const { config } = useDiscord.getState();
  if (!config.enabled || !cachedToken) return;
  if (!wsReady && !wsConnecting) {
    void connectGateway();
  }
  schedulePresenceSync();
}

export function onDiscordAppStateChange(nextState: string): void {
  if (nextState === "active") {
    const { config } = useDiscord.getState();
    if (config.enabled && cachedToken) {
      if (!wsReady && !wsConnecting) {
        void connectGateway();
      } else {
        schedulePresenceSync();
      }
    }
  }
}

export async function resetDiscordData(): Promise<void> {
  await useDiscord.getState().disconnect();
  useDiscord.setState({ config: { ...DEFAULT_DISCORD_CONFIG } });
  await AsyncStorage.multiRemove([CONFIG_STORAGE_KEY, PROFILE_STORAGE_KEY]).catch(() => undefined);
}
