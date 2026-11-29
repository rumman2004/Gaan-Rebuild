/**
 * Collection Helpers — mobile port of SOURCE src/lib/collection.ts.
 */
import { Pencil, Trash2 } from "lucide-react-native";
import { useLibrary, type LibraryFolder } from "../store/library";
import { useUI, type MenuItem, type View } from "../store/ui";
import type { Track } from "../types";
import { fmtTotal, plural, shortTitle } from "./format";
import { getAlbum, getPlaylist } from "../services/musicService";

export function folderMenuItems(folder: LibraryFolder, afterDelete?: () => void): MenuItem[] {
  return [
    {
      label: "Rename folder",
      icon: Pencil,
      action: () =>
        useUI.getState().openDialog({
          title: "Rename folder",
          initialValue: folder.name,
          placeholder: "Folder name",
          confirmLabel: "Save",
          onConfirm: (value) => useLibrary.getState().renameFolder(folder.id, value),
        }),
    },
    {
      label: "Delete folder",
      icon: Trash2,
      danger: true,
      action: () => {
        useLibrary.getState().deleteFolder(folder.id);
        afterDelete?.();
      },
    },
  ];
}

export function wallCovers(thumbs: ReadonlyArray<string | null | undefined>, count: number): string[] {
  const distinct = [...new Set(thumbs.filter((t): t is string => !!t))];
  return distinct.length ? Array.from({ length: count }, (_, i) => distinct[i % distinct.length]) : [];
}

export interface CollectionFacts {
  songs: string;
  length: string | null;
  topArtist: { name: string; songs: number } | null;
}

export function collectionFacts(tracks: Track[]): CollectionFacts {
  const seconds = tracks.reduce((sum, t) => sum + (t.duration > 0 ? t.duration : 0), 0);
  const artists = new Map<string, { name: string; songs: number }>();
  for (const t of tracks) {
    if (!t.artist) continue;
    const key = t.artistId || t.artist;
    const seen = artists.get(key);
    if (!seen) artists.set(key, { name: t.artist, songs: 1 });
    else {
      seen.songs++;
      if (t.artist.length < seen.name.length) seen.name = t.artist;
    }
  }
  let topArtist: CollectionFacts["topArtist"] = null;
  for (const a of artists.values()) if (a.songs >= 3 && a.songs > (topArtist?.songs ?? 0)) topArtist = a;
  return { songs: plural(tracks.length, "song", "songs"), length: seconds > 0 ? fmtTotal(seconds) : null, topArtist };
}

export function rowIsOpen(row: { id: string; kind: string; artistId?: string }, view: View): boolean {
  switch (view.name) {
    case "library":
      return (view.param === "liked" && row.id === "__liked__") || (view.param === "downloaded" && row.kind === "downloads");
    case "downloads":
    case "local":
    case "replay":
    case "spotify":
      return row.kind === view.name;
    case "playlist":
    case "folder":
      return row.kind === view.name && row.id === view.param;
    case "artist":
      return (row.kind === "artist" && row.id === view.param) || (row.kind === "playlist" && !!row.artistId && row.artistId === view.param);
    default:
      return false;
  }
}

export function askForNewFolder(): void {
  const suggested = `New Folder ${useLibrary.getState().folders.length + 1}`;
  useUI.getState().openDialog({
    title: "New folder",
    body: "Give your folder a name.",
    initialValue: suggested,
    placeholder: "Folder name",
    confirmLabel: "Create",
    onConfirm: (value) => {
      const folder = useLibrary.getState().createFolder(value.trim() || suggested);
      useUI.getState().navigate({ name: "folder", param: folder.id });
    },
  });
}

export async function importRemotePlaylistToFolder(playlistId: string, title: string, folder: LibraryFolder): Promise<void> {
  const lib = useLibrary.getState();
  const ui = useUI.getState();
  const own = lib.playlists.find((p) => p.id === playlistId);
  if (own) {
    if (own.folderId === folder.id) return;
    lib.setPlaylistFolder(playlistId, folder.id);
    ui.toast(`Moved "${title}" into "${folder.name}"`, "success");
    return;
  }
  ui.toast(`Importing "${title}"…`);
  try {
    const page = await getPlaylist(playlistId);
    const seen = new Set<string>();
    const unique = (page.tracks ?? []).filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
    if (!unique.length) throw new Error("no tracks");
    const created = lib.importPlaylist((page.title || title).trim() || "Imported playlist", unique, folder.id);
    ui.toast(`"${created.name}" · ${unique.length} songs added to "${folder.name}"`, "success");
  } catch {
    ui.toast(`Couldn't import "${title}"`, "error");
  }
}

export async function importAlbumToFolder(albumId: string, title: string, folder: LibraryFolder): Promise<void> {
  const lib = useLibrary.getState();
  const ui = useUI.getState();
  ui.toast(`Importing "${shortTitle(title)}"…`);
  try {
    const page = await getAlbum(albumId);
    const seen = new Set<string>();
    const unique = (page.tracks ?? []).filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
    if (!unique.length) throw new Error("no tracks");
    const created = lib.importPlaylist((page.album?.title || title).trim() || "Imported album", unique, folder.id);
    ui.toast(`"${created.name}" · ${unique.length} songs added to "${folder.name}"`, "success");
  } catch {
    ui.toast(`Couldn't import "${shortTitle(title)}"`, "error");
  }
}
