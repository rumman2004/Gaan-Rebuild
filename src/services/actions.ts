/**
 * Track, Playlist, Browse Context Menu Actions & Page Loaders — mobile port of
 * SOURCE src/lib/{trackActions,album,playlist,searchOnce}.ts.
 */
import * as Clipboard from "expo-clipboard";
import {
  ArrowDown,
  ArrowUp,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  ListStart,
  Pencil,
  Play,
  RotateCcw,
  Share2,
  Trash2,
  User,
} from "lucide-react-native";
import { useLibrary, type Playlist } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI, type MenuItem } from "../store/ui";
import type { BrowseItem, SearchFilter, SearchPageResult, Track } from "../types";
import { addSongsToPlaylists, newPlaylistWith } from "../utils/devicePlaylists";
import { plural, shortTitle } from "../utils/format";
import { downloadAll, downloadedFileExists, shareDownloadedFile, startDownload } from "./downloadsOrchestrator";
import { getAlbum, getPlaylist, searchPage } from "./musicService";
import { youtubeAlbumLink, youtubePlaylistLink } from "./playlistShare";

export async function copyLink(url: string): Promise<void> {
  try {
    await Clipboard.setStringAsync(url);
    useUI.getState().toast("Link copied");
  } catch {
    useUI.getState().toast("Couldn't copy link", "error");
  }
}

export async function fetchAlbum(
  albumId: string
): Promise<{ title: string; artist: string; year?: string; thumb: string; tracks: Track[] }> {
  const { album, tracks } = await getAlbum(albumId);
  return { title: album.title, artist: album.artist, year: album.year, thumb: album.thumb, tracks };
}

export async function playAlbum(albumId: string): Promise<void> {
  try {
    const { tracks } = await getAlbum(albumId);
    if (!tracks.length) throw new Error("No playable tracks");
    usePlayer.getState().playQueue(tracks, 0);
  } catch {
    useUI.getState().toast("Couldn't load that album", "error");
  }
}

export async function queueAlbum(albumId: string, playNext: boolean): Promise<void> {
  try {
    const { tracks } = await getAlbum(albumId);
    usePlayer.getState().addToQueue(tracks, playNext);
    useUI.getState().toast(playNext ? "Album playing next" : "Album added to queue");
  } catch {
    useUI.getState().toast("Couldn't load that album", "error");
  }
}

export async function playPlaylist(playlistId: string): Promise<void> {
  const ui = useUI.getState();
  try {
    ui.toast("Loading playlist…");
    const { tracks } = await getPlaylist(playlistId);
    if (!tracks.length) throw new Error("No playable tracks");
    usePlayer.getState().playQueue(tracks, 0);
  } catch {
    useUI.getState().toast("Couldn't load that playlist", "error");
  }
}

const KEEP_MS = 60_000;
const KEEP_MAX = 40;
const recentSearches = new Map<string, { at: number; page: Promise<SearchPageResult> }>();

export function searchPageOnce(query: string, filter: SearchFilter): Promise<SearchPageResult> {
  const key = `${filter}:${query.toLowerCase()}`;
  const hit = recentSearches.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.page;
  const page = searchPage(query, filter);
  recentSearches.delete(key);
  recentSearches.set(key, { at: Date.now(), page });
  page.catch(() => {
    if (recentSearches.get(key)?.page === page) recentSearches.delete(key);
  });
  const oldest = recentSearches.keys().next().value;
  if (recentSearches.size > KEEP_MAX && oldest !== undefined) recentSearches.delete(oldest);
  return page;
}

export function trackMenuItems(track: Track): MenuItem[] {
  const lib = useLibrary.getState();
  const liked = lib.isLiked(track.id);
  const dl = lib.downloads[track.id];
  const done = downloadedFileExists(dl);

  const items: MenuItem[] = [
    {
      label: "Play now",
      icon: Play,
      action: () => usePlayer.getState().playTrack(done && dl?.path ? { ...track, localPath: dl.path } : track),
    },
    {
      label: "Play next",
      icon: ListStart,
      action: () => {
        usePlayer.getState().addToQueue(track, true);
        useUI.getState().toast("Playing next");
      },
    },
    {
      label: "Add to queue",
      icon: ListPlus,
      action: () => {
        const added = usePlayer.getState().addToQueue(track);
        useUI.getState().toast(added ? "Added to queue" : "Already in your queue");
      },
    },
    {
      separatorBefore: true,
      label: liked ? "Remove from Liked" : "Add to Liked",
      icon: Heart,
      action: () => useLibrary.getState().toggleLike(track),
    },
  ];

  const playlists = lib.playlists.slice(0, 4);
  for (const p of playlists) {
    items.push({
      label: `Add to "${p.name}"`,
      action: () => {
        const { added, told } = addSongsToPlaylists([p.id], [track]);
        if (!told) useUI.getState().toast(added ? `Added to "${p.name}"` : "Already in this playlist");
      },
    });
  }
  if (lib.playlists.length > 1) {
    items.push({
      label: "Add to playlists",
      icon: ListPlus,
      action: () => useUI.getState().openPlaylistPicker([track]),
    });
  }
  items.push({
    label: "New playlist",
    icon: ListMusic,
    action: () => {
      const suggested = `Playlist ${useLibrary.getState().playlists.length + 1}`;
      useUI.getState().openDialog({
        title: "New playlist",
        body: `Add "${track.title}" to a new playlist.`,
        initialValue: suggested,
        placeholder: "Playlist name",
        confirmLabel: "Create",
        onConfirm: (value) => {
          const playlist = newPlaylistWith(value.trim() || suggested, [track]);
          useUI.getState().navigate({ name: "playlist", param: playlist.id });
        },
      });
    },
  });

  const local = !!track.localPath || track.id.startsWith("local:");
  if (!local) {
    items.push({
      separatorBefore: true,
      label: done ? "Share downloaded file" : "Download",
      icon: done ? Share2 : Download,
      action: () => {
        if (done && dl?.path) {
          void shareDownloadedFile(dl.path, track.title);
        } else {
          void startDownload(track);
        }
      },
    });
  }

  if (track.artistId) {
    items.push({
      separatorBefore: true,
      label: "Go to artist",
      icon: User,
      action: () => useUI.getState().navigate({ name: "artist", param: track.artistId }),
    });
  }
  if (track.albumId) {
    items.push({
      separatorBefore: !track.artistId,
      label: "Go to album",
      icon: Disc3,
      action: () => useUI.getState().navigate({ name: "album", param: track.albumId }),
    });
  }

  if (!local) {
    items.push({
      label: "Copy link",
      icon: Link2,
      action: () => void copyLink(`https://music.youtube.com/watch?v=${track.id}`),
    });
  }

  items.push({ subject: { title: track.title, subtitle: track.artist, thumb: track.thumb } });
  return items;
}

export function playlistMenuItems(playlist: Playlist, track: Track): MenuItem[] {
  const tracks = useLibrary.getState().getPlaylist(playlist.id)?.tracks ?? playlist.tracks;
  const at = tracks.findIndex((t) => t.id === track.id);
  const move = (to: number): void => useLibrary.getState().moveInPlaylist(playlist.id, at, to);
  const last = tracks.length - 1;
  const moves: MenuItem[] =
    at < 0 || tracks.length < 2
      ? []
      : [
          { label: "Move up", icon: ArrowUp, disabled: at === 0, action: () => move(at - 1) },
          { label: "Move down", icon: ArrowDown, disabled: at === last, action: () => move(at + 1) },
          { label: "Move to top", disabled: at === 0, action: () => move(0) },
          { label: "Move to bottom", disabled: at === last, action: () => move(last) },
        ];
  return [
    ...moves,
    {
      label: "Remove from this playlist",
      icon: Trash2,
      danger: true,
      separatorBefore: moves.length > 0,
      action: () => {
        useLibrary.getState().removeFromPlaylist(playlist.id, track.id);
        useUI.getState().toast("Removed from playlist");
      },
    },
    ...trackMenuItems(track),
  ];
}

export function playlistHeaderItems(playlist: Playlist): MenuItem[] {
  return [
    {
      label: "Rename",
      icon: Pencil,
      action: () => {
        useUI.getState().openDialog({
          title: "Rename playlist",
          initialValue: playlist.name,
          placeholder: "Playlist name",
          confirmLabel: "Rename",
          onConfirm: (value) => {
            if (value.trim()) useLibrary.getState().renamePlaylist(playlist.id, value);
          },
        });
      },
    },
    {
      label: "Delete playlist",
      icon: Trash2,
      danger: true,
      action: () => {
        useUI.getState().openDialog({
          title: `Delete "${playlist.name}"?`,
          body: "This can't be undone. The tracks themselves aren't affected.",
          confirmLabel: "Delete",
          danger: true,
          onConfirm: () => {
            useLibrary.getState().deletePlaylist(playlist.id);
            useUI.getState().navigate({ name: "playlists" });
            useUI.getState().toast("Playlist deleted", "info");
          },
        });
      },
    },
    {
      subject: {
        title: playlist.name,
        subtitle: `Playlist · ${plural(playlist.tracks.length, "song", "songs")}`,
        thumb: playlist.artistThumb ?? playlist.tracks[0]?.thumb,
      },
    },
  ];
}

export function playlistFolderItems(playlist: Playlist): MenuItem[] {
  const folders = useLibrary.getState().folders;
  if (!folders.length) return [];
  return [
    { label: "Folder", header: true, separatorBefore: true },
    ...folders.map((f) => ({
      label: f.name,
      icon: FolderOpen,
      checked: f.id === playlist.folderId,
      action: () => useLibrary.getState().setPlaylistFolder(playlist.id, f.id),
    })),
  ];
}

export function playlistOwnItems(playlist: Playlist): MenuItem[] {
  const [rename, remove, subject] = playlistHeaderItems(playlist);
  const folder = playlistFolderItems(playlist);
  if (!playlist.folderId || !folder.length) return [rename, remove, subject, ...folder];
  return [
    rename,
    {
      label: "Remove from folder",
      icon: FolderOpen,
      danger: true,
      action: () => useLibrary.getState().setPlaylistFolder(playlist.id, null),
    },
    subject,
    ...folder,
    { ...remove, danger: false, separatorBefore: true },
  ];
}

export function historyMenuItems(track: Track): MenuItem[] {
  return [
    {
      label: "Remove from Recently played",
      icon: Trash2,
      danger: true,
      action: () => useLibrary.getState().removeFromHistory(track.id),
    },
    ...trackMenuItems(track),
  ];
}

export function confirmClearHistory(): void {
  useUI.getState().openDialog({
    title: "Clear Recently played?",
    body: "Your recently played songs will be removed. Replay keeps its stats.",
    confirmLabel: "Clear",
    danger: true,
    onConfirm: () => useLibrary.getState().clearHistory(),
  });
}

export function downloadMenuItems(track: Track, path: string | null): MenuItem[] {
  return [
    {
      label: "Share file",
      icon: Share2,
      action: () => {
        if (path) void shareDownloadedFile(path, track.title);
      },
    },
    {
      label: "Retry download",
      icon: RotateCcw,
      action: () => void startDownload(track, undefined, { force: true }),
    },
  ];
}

export function browseMenuItems(item: BrowseItem): MenuItem[] {
  const ui = useUI.getState();
  const tracksOf = async (): Promise<Track[]> =>
    item.type === "album"
      ? (await getAlbum(item.browseId)).tracks ?? []
      : (await getPlaylist(item.browseId)).tracks ?? [];
  const failed = (): void => {
    ui.toast("Couldn't load those songs", "error");
  };
  if (item.type === "artist") {
    return [
      { label: "Open artist", icon: User, action: () => ui.navigate({ name: "artist", param: item.browseId }) },
      {
        label: "Copy link",
        icon: Link2,
        action: () => void copyLink(`https://music.youtube.com/channel/${encodeURIComponent(item.browseId)}`),
      },
      { subject: { title: item.title, subtitle: "Artist", thumb: item.thumb, round: true } },
    ];
  }
  if (item.type !== "album" && item.type !== "playlist") return [];
  const album = item.type === "album";
  return [
    { subject: { title: item.title, subtitle: item.subtitle || (album ? "Album" : "Playlist"), thumb: item.thumb } },
    {
      label: "Play",
      icon: Play,
      action: () => void (album ? playAlbum(item.browseId) : playPlaylist(item.browseId)),
    },
    {
      label: "Play next",
      icon: ListStart,
      action: () => void tracksOf().then((t) => usePlayer.getState().addToQueue(t, true)).catch(failed),
    },
    {
      label: "Add to queue",
      icon: ListPlus,
      action: () => void tracksOf().then((t) => usePlayer.getState().addToQueue(t)).catch(failed),
    },
    {
      label: "Download all",
      icon: Download,
      separatorBefore: true,
      action: () => void tracksOf().then((t) => downloadAll(t, `"${shortTitle(item.title)}"`)).catch(failed),
    },
    {
      label: "Copy link",
      icon: Link2,
      action: () => void copyLink(album ? youtubeAlbumLink(item.browseId) : youtubePlaylistLink(item.browseId)),
    },
  ];
}
