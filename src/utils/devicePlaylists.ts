/**
 * Device-only playlist rules for local songs — ported verbatim from SOURCE src/lib/devicePlaylists.ts.
 */
import { useLibrary, type Playlist } from "../store/library";
import { useSession } from "../store/session";
import { useUI } from "../store/ui";
import type { Track } from "../types";
import { shortTitle } from "./format";

export const isLocalSong = (t: Track): boolean => t.id.startsWith("local:");

export const staysOnDevice = (p: Playlist): boolean => p.tracks.length > 0 && p.tracks.every(isLocalSong);

let explained = false;

function tell(body: string): void {
  if (explained) {
    useUI.getState().toast(body, "info", 6000);
    return;
  }
  explained = true;
  useUI.getState().openDialog({
    title: "Kept on this device",
    body,
    notice: true,
    confirmLabel: "OK",
    onConfirm: () => undefined,
  });
}

function explain(playlists: Playlist[], local: Track[]): void {
  if (playlists.length === 1 && staysOnDevice(playlists[0])) {
    tell(`"${playlists[0].name}" stays on this device: all its songs are from this device, so it doesn't sync.`);
    return;
  }
  const songs = local.length === 1 ? `"${shortTitle(local[0].title)}" stays` : `These ${local.length} songs stay`;
  const where = playlists.length === 1 ? `"${playlists[0].name}" syncs` : "the playlists sync";
  tell(
    `${songs} on this device. Songs from this device don't sync, so ${where} to your account without ${
      local.length === 1 ? "it" : "them"
    }.`
  );
}

export function addSongsToPlaylists(playlistIds: string[], tracks: Track[]): { added: number; told: boolean } {
  let added = 0;
  const gotLocal: Playlist[] = [];
  for (const id of playlistIds) {
    const went = tracks.filter((t) => useLibrary.getState().addToPlaylist(id, t));
    added += went.length;
    const p = useLibrary.getState().playlists.find((pl) => pl.id === id);
    if (p && went.some(isLocalSong)) gotLocal.push(p);
  }
  if (!gotLocal.length || useSession.getState().mode !== "account") return { added, told: false };
  explain(gotLocal, tracks.filter(isLocalSong));
  return { added, told: true };
}

export function newPlaylistWith(name: string, tracks: Track[]): Playlist {
  const created = useLibrary.getState().createPlaylist(name);
  for (const t of tracks) useLibrary.getState().addToPlaylist(created.id, t);
  const playlist = useLibrary.getState().playlists.find((p) => p.id === created.id) ?? created;
  if (useSession.getState().mode === "account" && tracks.some(isLocalSong)) {
    explain([playlist], tracks.filter(isLocalSong));
  }
  return playlist;
}
