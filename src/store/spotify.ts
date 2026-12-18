/**
 * Spotify Connection Store — mobile port of SOURCE src/lib/spotify.ts.
 * Tracks Spotify session status, connected playlists, and foreground AppState refresh.
 */
import { AppState } from "react-native";
import { create } from "zustand";
import * as auth from "../services/auth";
import * as spotifySvc from "../services/spotify";
import type { SpotifyPlaylistInfo, SpotifyStatus } from "../types";
import { useUI } from "./ui";

export function errorMessage(err: unknown, fallback: string): string {
  const text =
    err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "";
  return text || fallback;
}

interface SpotifyState {
  status: SpotifyStatus;
  playlists: SpotifyPlaylistInfo[];
  connecting: boolean;
  refresh(): Promise<void>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
}

export const useSpotify = create<SpotifyState>((set, get) => ({
  status: { connected: false },
  playlists: [],
  connecting: false,

  refresh: async () => {
    const status = await spotifySvc.spotifyStatus();
    set({ status, ...(status.connected ? {} : { playlists: [] }) });
    if (!status.connected) return;
    try {
      set({ playlists: await spotifySvc.spotifyPlaylists() });
    } catch {
      // status updates reflect session issue on next read
    }
    set({ status: await spotifySvc.spotifyStatus() });
  },

  connect: async () => {
    if (get().connecting) return;
    set({ connecting: true });
    try {
      set({ status: await spotifySvc.connectSpotify() });
      await get().refresh();
    } finally {
      set({ connecting: false });
    }
  },

  disconnect: async () => {
    await spotifySvc.disconnectSpotify();
    set({ status: { connected: false }, playlists: [] });
  },
}));

export function watchSpotify(): () => void {
  let last = 0;
  let active = true;
  const initSession = auth.sessionInfoSync();
  let lastOwnerKey = `${initSession.mode ?? ""}:${initSession.userId ?? ""}`;
  const reread = (): void => {
    if (!active) return;
    if (Date.now() - last < 15_000) return;
    last = Date.now();
    void useSpotify.getState().refresh().catch(() => undefined);
  };
  const whenConnected = (): void => {
    if (useSpotify.getState().status.connected) reread();
  };
  reread();
  const offAuth = auth.onAuthChanged((info) => {
    const key = `${info.mode ?? ""}:${info.userId ?? ""}`;
    if (key === lastOwnerKey) return;
    lastOwnerKey = key;
    last = 0;
    void useSpotify.getState().refresh().catch(() => undefined);
  });
  const sub = AppState.addEventListener("change", (next) => {
    active = next === "active";
    if (next === "active") whenConnected();
  });
  const timer = setInterval(() => {
    if (!active) return;
    whenConnected();
  }, 5 * 60_000);
  return () => {
    active = false;
    offAuth();
    sub.remove();
    clearInterval(timer);
  };
}

export async function connectSpotifyFlow(): Promise<boolean> {
  const ui = useUI.getState();
  try {
    await useSpotify.getState().connect();
  } catch (err) {
    ui.toast(errorMessage(err, "Couldn't connect Spotify."), "error");
    return false;
  }
  const { status } = useSpotify.getState();
  if (status.problem) ui.toast(status.problem, "error");
  else if (status.connected) ui.toast(`Connected Spotify${status.name ? ` as ${status.name}` : ""}`, "success");
  return status.connected && !status.problem;
}

export function spotifyUrl(id: string): string {
  return id === "liked"
    ? "https://open.spotify.com/collection/tracks"
    : `https://open.spotify.com/playlist/${encodeURIComponent(id)}`;
}

export function askToDisconnectSpotify(): void {
  const ui = useUI.getState();
  ui.openDialog({
    title: "Disconnect Spotify?",
    body: "GAAN forgets your Spotify session and its playlists here. Playlists you saved to your library stay.",
    confirmLabel: "Disconnect",
    danger: true,
    onConfirm: () => void useSpotify.getState().disconnect().then(() => ui.toast("Spotify disconnected")),
  });
}

export function askToConnectSpotify(): void {
  useUI.getState().openDialog({
    title: "Connect Spotify",
    body: "Sign in to Spotify in a view of its own, and your playlists and Liked Songs show up here, played from YouTube Music. GAAN reads them the way Spotify's web player does, which isn't an official Spotify feature, so it may stop working.",
    confirmLabel: "Connect",
    onConfirm: () =>
      void connectSpotifyFlow().then((ok) => {
        if (ok) useUI.getState().navigate({ name: "spotify" });
      }),
  });
}
