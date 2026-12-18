/**
 * User Library Store — ported from SOURCE src/stores/library.ts.
 * Holds Liked Songs, Custom Playlists, Folders, Followed Artists, History (200),
 * Downloads Registry, Pinned Singles, Library Order, and Deletion Sync tombstones.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { coalescedStorage } from "../services/storage";
import type { Track } from "../types";
import {
  readDeletionSync,
  recordDeletionChanges,
  type DeletionChange,
  type DeletionSync,
} from "../utils/deletionSync";

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
  pinned?: boolean;
  folderId?: string;
  orderedAt?: number;
  artistThumb?: string;
  artistId?: string;
}

export interface LibraryFolder {
  id: string;
  name: string;
  createdAt: number;
}

export interface FollowedArtist {
  id: string;
  name: string;
  thumb?: string;
  followedAt: number;
}

export interface DownloadItem {
  track: Track;
  path: string | null;
  status: "queued" | "downloading" | "paused" | "finalizing" | "done" | "failed";
  progress: number;
  downloaded: number;
  total: number;
  reason?: string;
}

export const SINGLE_KEYS = ["liked", "spotify", "replay", "downloads", "local"] as const;
export type PinnedSingleKey = (typeof SINGLE_KEYS)[number];

export interface PinnedSingles {
  liked?: boolean;
  spotify?: boolean;
  replay?: boolean;
  downloads?: boolean;
  local?: boolean;
  v2?: boolean;
}

export const PIN_DEFAULTS: Record<PinnedSingleKey, boolean> = {
  liked: true,
  spotify: true,
  replay: true,
  downloads: false,
  local: false,
};

export function isPinned(pins: PinnedSingles | undefined | null, key: PinnedSingleKey): boolean {
  if (!pins) return PIN_DEFAULTS[key];
  if (pins.v2) return pins[key] ?? PIN_DEFAULTS[key];
  return pins[key] === false ? false : PIN_DEFAULTS[key];
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function withChanges(
  set: (partial: Partial<LibraryState>) => void,
  get: () => LibraryState,
  next: Partial<LibraryState>,
  changes: DeletionChange[]
): void {
  const prev = get();
  const deletionSync = recordDeletionChanges(prev, { ...prev, ...next }, changes);
  set({ ...next, deletionSync });
}

let hydrationLikes: Map<string, { track: Track; liked: boolean }> | null = null;
let hydrationHistory: Array<Track | { remove: string } | null> | null = null;

export interface LibraryState {
  liked: Track[];
  playlists: Playlist[];
  folders: LibraryFolder[];
  followedArtists: FollowedArtist[];
  history: Track[];
  downloads: Record<string, DownloadItem>;
  pinnedSingles: PinnedSingles;
  libraryOrder: string[];
  deletionSync: DeletionSync;

  setLibraryOrder(keys: string[]): void;
  togglePinSingle(key: PinnedSingleKey): void;
  isLiked(id: string): boolean;
  toggleLike(track: Track): void;
  createPlaylist(name: string): Playlist;
  importPlaylist(name: string, tracks: Track[], folderId?: string): Playlist;
  renamePlaylist(id: string, name: string): void;
  togglePinPlaylist(id: string): void;
  deletePlaylist(id: string): void;
  addToPlaylist(playlistId: string, track: Track): boolean;
  removeFromPlaylist(playlistId: string, trackId: string): void;
  moveInPlaylist(playlistId: string, from: number, to: number): void;
  getPlaylist(id: string): Playlist | null;
  createFolder(name: string): LibraryFolder;
  renameFolder(id: string, name: string): void;
  deleteFolder(id: string): void;
  setPlaylistFolder(playlistId: string, folderId: string | null): void;
  pushHistory(track: Track): void;
  clearHistory(): void;
  removeFromHistory(id: string): void;
  followArtist(artist: { id: string; name: string; thumb?: string }): boolean;
  unfollowArtist(id: string): void;
  setDownload(id: string, item: DownloadItem): void;
  patchDownload(id: string, patch: Partial<DownloadItem>): void;
  removeDownload(id: string): void;
}

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      playlists: [],
      folders: [],
      followedArtists: [],
      history: [],
      downloads: {},
      pinnedSingles: { ...PIN_DEFAULTS, v2: true },
      libraryOrder: [],
      deletionSync: readDeletionSync(null),

      setLibraryOrder(keys) {
        set({ libraryOrder: keys });
      },

      togglePinSingle(key) {
        const pins = get().pinnedSingles;
        const now = Object.fromEntries(SINGLE_KEYS.map((k) => [k, isPinned(pins, k)])) as Record<
          PinnedSingleKey,
          boolean
        >;
        set({ pinnedSingles: { ...now, [key]: !now[key], v2: true } });
      },

      isLiked(id) {
        return get().liked.some((t) => t.id === id);
      },

      toggleLike(track) {
        const { liked } = get();
        const wasLiked = liked.some((t) => t.id === track.id);
        hydrationLikes?.set(track.id, { track, liked: !wasLiked });
        if (wasLiked) {
          withChanges(
            set,
            get,
            { liked: liked.filter((t) => t.id !== track.id) },
            [{ kind: "delete", group: "liked", id: track.id }]
          );
        } else {
          withChanges(
            set,
            get,
            { liked: [track, ...liked] },
            [{ kind: "add", group: "liked", id: track.id }]
          );
        }
      },

      createPlaylist(name) {
        const playlist: Playlist = {
          id: uid(),
          name: name.trim() || "New Playlist",
          tracks: [],
          createdAt: Date.now(),
        };
        withChanges(
          set,
          get,
          { playlists: [playlist, ...get().playlists] },
          [{ kind: "add", group: "playlists", id: playlist.id }]
        );
        return playlist;
      },

      importPlaylist(name, tracks, folderId) {
        const taken = new Set(get().playlists.map((p) => p.name.trim().toLowerCase()));
        const base = name.trim() || "Imported playlist";
        let unique = base;
        for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${base} (${n})`;
        const seen = new Set<string>();
        const list = tracks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
        const now = Date.now();
        const playlist: Playlist = {
          id: uid(),
          name: unique,
          tracks: list,
          createdAt: now,
          orderedAt: now,
          ...(folderId ? { folderId } : {}),
        };
        withChanges(set, get, { playlists: [playlist, ...get().playlists] }, [
          { kind: "add", group: "playlists", id: playlist.id },
          ...list.map((t): DeletionChange => ({ kind: "add", group: "tracks", id: t.id, parent: playlist.id })),
        ]);
        return playlist;
      },

      renamePlaylist(id, name) {
        withChanges(
          set,
          get,
          {
            playlists: get().playlists.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)),
          },
          [{ kind: "edit", group: "playlists", id }]
        );
      },

      togglePinPlaylist(id) {
        withChanges(
          set,
          get,
          {
            playlists: get().playlists.map((p) => (p.id === id ? { ...p, pinned: !p.pinned } : p)),
          },
          [{ kind: "edit", group: "playlists", id }]
        );
      },

      deletePlaylist(id) {
        withChanges(
          set,
          get,
          { playlists: get().playlists.filter((p) => p.id !== id) },
          [{ kind: "delete", group: "playlists", id }]
        );
      },

      addToPlaylist(playlistId, track) {
        const playlists = get().playlists.map((p) => {
          if (p.id !== playlistId) return p;
          if (p.tracks.some((t) => t.id === track.id)) return p;
          // New additions appear at the top, matching the Recently added order.
          return { ...p, tracks: [track, ...p.tracks] };
        });
        const target = get().playlists.find((p) => p.id === playlistId);
        const dup = target?.tracks.some((t) => t.id === track.id) ?? false;
        if (!target || dup) return false;
        withChanges(set, get, { playlists }, [{ kind: "add", group: "tracks", id: track.id, parent: playlistId }]);
        return true;
      },

      removeFromPlaylist(playlistId, trackId) {
        const target = get().playlists.find((p) => p.id === playlistId);
        if (!target || !target.tracks.some((t) => t.id === trackId)) return;
        withChanges(
          set,
          get,
          {
            playlists: get().playlists.map((p) =>
              p.id === playlistId ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p
            ),
          },
          [{ kind: "delete", group: "tracks", id: trackId, parent: playlistId }]
        );
      },

      moveInPlaylist(playlistId, from, to) {
        const target = get().playlists.find((p) => p.id === playlistId);
        if (
          !target ||
          from === to ||
          from < 0 ||
          to < 0 ||
          from >= target.tracks.length ||
          to >= target.tracks.length
        ) {
          return;
        }
        const tracks = [...target.tracks];
        const [moved] = tracks.splice(from, 1);
        tracks.splice(to, 0, moved);
        withChanges(
          set,
          get,
          {
            playlists: get().playlists.map((p) =>
              p.id === playlistId ? { ...p, tracks, orderedAt: Math.max(Date.now(), (p.orderedAt ?? 0) + 1) } : p
            ),
          },
          []
        );
      },

      getPlaylist(id) {
        return get().playlists.find((p) => p.id === id) ?? null;
      },

      createFolder(name) {
        const folder: LibraryFolder = {
          id: uid(),
          name: name.trim() || "New Folder",
          createdAt: Date.now(),
        };
        withChanges(
          set,
          get,
          { folders: [...get().folders, folder] },
          [{ kind: "add", group: "folders", id: folder.id }]
        );
        return folder;
      },

      renameFolder(id, name) {
        withChanges(
          set,
          get,
          {
            folders: get().folders.map((f) => (f.id === id ? { ...f, name: name.trim() || f.name } : f)),
          },
          [{ kind: "edit", group: "folders", id }]
        );
      },

      deleteFolder(id) {
        if (!get().folders.some((f) => f.id === id)) return;
        withChanges(
          set,
          get,
          {
            folders: get().folders.filter((f) => f.id !== id),
            playlists: get().playlists.map((p) => (p.folderId === id ? { ...p, folderId: undefined } : p)),
          },
          [{ kind: "delete", group: "folders", id }]
        );
      },

      setPlaylistFolder(playlistId, folderId) {
        const target = get().playlists.find((p) => p.id === playlistId);
        const nextFolderId = folderId ?? undefined;
        if (target?.folderId === nextFolderId) return;
        withChanges(
          set,
          get,
          {
            playlists: get().playlists.map((p) => (p.id === playlistId ? { ...p, folderId: nextFolderId } : p)),
          },
          [{ kind: "edit", group: "playlists", id: playlistId }]
        );
      },

      pushHistory(track) {
        hydrationHistory?.push(track);
        const rest = get().history.filter((t) => t.id !== track.id);
        withChanges(
          set,
          get,
          { history: [track, ...rest].slice(0, 200) },
          [{ kind: "add", group: "history", id: track.id }]
        );
      },

      clearHistory() {
        hydrationHistory?.push(null);
        withChanges(set, get, { history: [] }, [{ kind: "clear", group: "history" }]);
      },

      removeFromHistory(id) {
        hydrationHistory?.push({ remove: id });
        withChanges(
          set,
          get,
          { history: get().history.filter((t) => t.id !== id) },
          [{ kind: "delete", group: "history", id }]
        );
      },

      followArtist(artist) {
        if (!artist.id) return false;
        if (get().followedArtists.some((a) => a.id === artist.id)) return false;
        withChanges(
          set,
          get,
          {
            followedArtists: [
              { id: artist.id, name: artist.name, thumb: artist.thumb, followedAt: Date.now() },
              ...get().followedArtists,
            ],
          },
          [{ kind: "add", group: "followedArtists", id: artist.id }]
        );
        return true;
      },

      unfollowArtist(id) {
        withChanges(
          set,
          get,
          { followedArtists: get().followedArtists.filter((a) => a.id !== id) },
          [{ kind: "delete", group: "followedArtists", id }]
        );
      },

      setDownload(id, item) {
        set({ downloads: { ...get().downloads, [id]: item } });
      },

      patchDownload(id, patch) {
        const existing = get().downloads[id];
        if (!existing) return;
        set({ downloads: { ...get().downloads, [id]: { ...existing, ...patch } } });
      },

      removeDownload(id) {
        const next = { ...get().downloads };
        delete next[id];
        set({ downloads: next });
      },
    }),
    {
      name: "library",
      storage: coalescedStorage,
      version: 1,
      onRehydrateStorage: () => {
        const likes = hydrationLikes ?? new Map<string, { track: Track; liked: boolean }>();
        const history = hydrationHistory ?? [];
        hydrationLikes = likes;
        hydrationHistory = history;
        return (state) => {
          if (hydrationLikes !== likes) return;
          hydrationLikes = null;
          hydrationHistory = null;
          if (!state || (likes.size === 0 && history.length === 0)) return;
          let replay = state;
          for (const action of likes.values()) {
            const rest = replay.liked.filter((track) => track.id !== action.track.id);
            const next = { liked: action.liked ? [action.track, ...rest] : rest };
            replay = {
              ...replay,
              ...next,
              deletionSync: recordDeletionChanges(replay, next, [
                { kind: action.liked ? "add" : "delete", group: "liked", id: action.track.id },
              ]),
            };
          }
          for (const action of history) {
            const next = {
              history:
                action === null
                  ? []
                  : "remove" in action
                  ? replay.history.filter((item) => item.id !== action.remove)
                  : [action, ...replay.history.filter((item) => item.id !== action.id)].slice(0, 200),
            };
            replay = {
              ...replay,
              ...next,
              deletionSync: recordDeletionChanges(replay, next, [
                action === null
                  ? { kind: "clear", group: "history" }
                  : "remove" in action
                  ? { kind: "delete", group: "history", id: action.remove }
                  : { kind: "add", group: "history", id: action.id },
              ]),
            };
          }
          useLibrary.setState({ liked: replay.liked, history: replay.history, deletionSync: replay.deletionSync });
        };
      },
      migrate: (persisted: unknown, version: number) => {
        const state = (persisted ?? {}) as Record<string, unknown>;
        if (version < 1 || state.pinnedSingles == null) {
          return {
            ...state,
            pinnedSingles: { ...PIN_DEFAULTS, v2: true },
          };
        }
        return state;
      },
    }
  )
);
