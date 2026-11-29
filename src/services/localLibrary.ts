/**
 * Mobile Local Music Library — scans user-picked folders (Android SAF / iOS DocumentDirectory)
 * and "Open With / Pick Audio Files", extracts native tags via modules/gaan-audio, caches
 * artwork to Paths.cache/localart/ using localart://<hash>.<ext> URIs.
 */
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as Linking from "expo-linking";
import type {
  AddFoldersResult,
  FolderStatus,
  LocalFolderEntry,
  LocalLibrary,
  LocalTrack,
} from "../types";
import { isKnownAudio, isPlayableAudio, unplayableFormat } from "../utils/audioTypes";
import { base64DecodeBytes, sha1Hex } from "../utils/crypto";
import { baseName, baseNameWithoutExt, isUnderPath } from "../utils/localPaths";
import { setLocalArtBaseDir } from "../utils/artwork";
import { extractAudioMetadata } from "./audioBridge";
import { readData, writeData } from "./storage";

const STORE = "local-library";
const OPENED_STORE = "opened-files";
const MIN_DURATION_SEC = 30;
const MAX_FOLDERS = 200;
const MAX_WALK_DEPTH = 8;

const NON_MUSIC_PATHS = [
  "recordings",
  "voice recorder",
  "sound_recorder",
  "voicenotes",
  "whatsapp voice notes",
  "telegram",
  "screen recorder",
  "call recordings",
  "call_rec",
  "alarms",
  "ringtones",
  "notifications",
  "podcasts",
  "audiobooks",
];

const NON_MUSIC_FILE = /(?:recording|voice.?note|call.?rec|screen.?rec|whatsapp audio|ptt-\d+|aud-\d{8}-wa)/i;

let cache: LocalLibrary | null = null;
let openedCache: LocalTrack[] | null = null;
const pendingQueue: { tracks: LocalTrack[]; unplayable: string[] }[] = [];
const openedListeners = new Set<() => void>();

export function ensureLocalArtDir(): Directory | null {
  try {
    const dir = new Directory(Paths.cache, "localart");
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    setLocalArtBaseDir(dir.uri);
    return dir;
  } catch {
    return null;
  }
}

ensureLocalArtDir();

export function onFilesOpened(cb: () => void): () => void {
  openedListeners.add(cb);
  return () => openedListeners.delete(cb);
}

function hashId(prefix: string, uri: string): string {
  return `${prefix}:${sha1Hex(uri.toLowerCase()).slice(0, 16)}`;
}

function parseFilenameFallback(uri: string): { title: string; artist: string } {
  const stem = baseNameWithoutExt(uri).replace(/_/g, " ").trim();
  const dash = stem.indexOf(" - ");
  if (dash > 0) {
    return {
      artist: stem.slice(0, dash).trim() || "Unknown artist",
      title: stem.slice(dash + 3).trim() || stem,
    };
  }
  return { title: stem || "Unknown title", artist: "Unknown artist" };
}

function isNonMusic(uri: string, durationSec: number): boolean {
  if (durationSec > 0 && durationSec < MIN_DURATION_SEC) return true;
  const lower = decodeURIComponent(uri).toLowerCase();
  if (NON_MUSIC_PATHS.some((seg) => lower.includes(`/${seg}/`) || lower.endsWith(`/${seg}`))) return true;
  const name = baseName(lower);
  return NON_MUSIC_FILE.test(name);
}

async function persistCoverArt(trackHash: string, base64?: string, ext: "jpg" | "png" = "jpg"): Promise<string | undefined> {
  if (!base64) return undefined;
  const dir = ensureLocalArtDir();
  if (!dir) return undefined;
  try {
    const filename = `${trackHash}.${ext}`;
    const file = new File(dir, filename);
    if (!file.exists) {
      await file.write(base64DecodeBytes(base64));
    }
    return `localart://${filename}`;
  } catch {
    return undefined;
  }
}

async function readTrackFromUri(uri: string, prefix: "local" | "opened", size = 0, mtime = Date.now()): Promise<{ track?: LocalTrack; unplayable?: string }> {
  const unplayable = unplayableFormat(uri);
  if (unplayable) return { unplayable };
  if (!isPlayableAudio(uri)) return {};

  const meta = await extractAudioMetadata(uri);
  const codec = meta?.codec?.toLowerCase();
  const alac = unplayableFormat(uri, codec);
  if (alac) return { unplayable: alac };

  const fallback = parseFilenameFallback(uri);
  const id = hashId(prefix, uri);
  const hashOnly = id.slice(prefix.length + 1);
  const art = await persistCoverArt(hashOnly, meta?.artworkBase64, meta?.artworkExt ?? "jpg");

  return {
    track: {
      id,
      path: uri,
      title: meta?.title?.trim() || fallback.title,
      artist: meta?.artist?.trim() || fallback.artist,
      album: meta?.album?.trim() || "",
      genre: meta?.genre?.trim() || undefined,
      duration: Math.max(0, Math.round(meta?.duration ?? 0)),
      size,
      mtime,
      art,
      codec,
      gainDb: typeof meta?.gainDb === "number" && Number.isFinite(meta.gainDb) ? meta.gainDb : undefined,
    },
  };
}

export async function getLocalLibrary(): Promise<LocalLibrary> {
  if (!cache) {
    const saved = (await readData(STORE)) as LocalLibrary | null;
    cache = {
      folders: Array.isArray(saved?.folders) ? saved.folders : [],
      scannedAt: typeof saved?.scannedAt === "number" ? saved.scannedAt : 0,
      tracks: Array.isArray(saved?.tracks) ? saved.tracks : [],
      unplayable: Array.isArray(saved?.unplayable) ? saved.unplayable : undefined,
    };
  }
  return cache;
}

async function saveLib(lib: LocalLibrary): Promise<LocalLibrary> {
  cache = lib;
  await writeData(STORE, lib);
  return lib;
}

export async function getOpenedFiles(): Promise<LocalTrack[]> {
  if (!openedCache) {
    const saved = (await readData(OPENED_STORE)) as LocalTrack[] | null;
    openedCache = Array.isArray(saved) ? saved : [];
  }
  return openedCache;
}

async function saveOpened(tracks: LocalTrack[]): Promise<LocalTrack[]> {
  openedCache = tracks;
  await writeData(OPENED_STORE, tracks);
  return tracks;
}

export function localTrackById(id: string): LocalTrack | undefined {
  if (id.startsWith("opened:")) return openedCache?.find((t) => t.id === id);
  return cache?.tracks.find((t) => t.id === id);
}

export function localTrackUrl(id: string): string | null {
  return localTrackById(id)?.path ?? null;
}

function collectAudioFilesRecursive(dir: Directory, depth = 0, out: File[] = []): File[] {
  if (depth > MAX_WALK_DEPTH) return out;
  try {
    const entries = dir.list();
    for (const entry of entries) {
      if (entry instanceof Directory) {
        collectAudioFilesRecursive(entry, depth + 1, out);
      } else if (entry instanceof File && isKnownAudio(entry.uri)) {
        out.push(entry);
      }
    }
  } catch {
    /* ignore unreadable directory entries */
  }
  return out;
}

export async function scanLibrary(filterNonMusic = true): Promise<LocalLibrary> {
  const current = await getLocalLibrary();
  const prevByUri = new Map(current.tracks.map((t) => [t.path, t]));
  const unplayableCounts = new Map<string, number>();
  const tracks: LocalTrack[] = [];
  const seenUris = new Set<string>();

  for (const folder of current.folders) {
    try {
      const dir = new Directory(folder.path);
      if (!dir.exists) continue;
      const files = collectAudioFilesRecursive(dir);
      for (const f of files) {
        if (seenUris.has(f.uri)) continue;
        seenUris.add(f.uri);

        const size = f.size ?? 0;
        const mtime = f.modificationTime ?? 0;
        const cachedTrack = prevByUri.get(f.uri);
        if (cachedTrack && cachedTrack.size === size && cachedTrack.mtime === mtime && cachedTrack.codec) {
          if (!filterNonMusic || !isNonMusic(f.uri, cachedTrack.duration)) {
            tracks.push(cachedTrack);
          }
          continue;
        }

        const res = await readTrackFromUri(f.uri, "local", size, mtime);
        if (res.unplayable) {
          unplayableCounts.set(res.unplayable, (unplayableCounts.get(res.unplayable) ?? 0) + 1);
          continue;
        }
        if (res.track && (!filterNonMusic || !isNonMusic(f.uri, res.track.duration))) {
          tracks.push(res.track);
        }
      }
    } catch {
      /* folder offline or permission expired */
    }
  }

  const unplayable = [...unplayableCounts.entries()].map(([format, count]) => ({ format, count }));
  return saveLib({
    folders: current.folders,
    scannedAt: Date.now(),
    tracks,
    ...(unplayable.length ? { unplayable } : {}),
  });
}

export async function pickAndAddFolder(): Promise<AddFoldersResult> {
  const picked = await Directory.pickDirectoryAsync();
  if (!picked?.uri) {
    return { lib: await getLocalLibrary(), added: [], skipped: [] };
  }
  return addLibraryFolders([picked.uri]);
}

export async function addLibraryFolders(paths: string[]): Promise<AddFoldersResult> {
  const lib = await getLocalLibrary();
  const folders = [...lib.folders];
  const added: LocalFolderEntry[] = [];
  const skipped: string[] = [];

  for (const rawPath of paths) {
    if (!rawPath || folders.length >= MAX_FOLDERS) {
      skipped.push(rawPath);
      continue;
    }
    if (folders.some((f) => isUnderPath(rawPath, f.path) || isUnderPath(f.path, rawPath))) {
      skipped.push(rawPath);
      continue;
    }
    const entry: LocalFolderEntry = {
      path: rawPath,
      name: baseName(rawPath) || "Music Folder",
      addedAt: Date.now(),
    };
    folders.push(entry);
    added.push(entry);
  }

  const nextLib = await saveLib({ ...lib, folders });
  return { lib: nextLib, added, skipped };
}

export async function pickAndImportAudioFiles(): Promise<LocalTrack[]> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["audio/*"],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return [];
  return handleIncomingFileUris(res.assets.map((a) => a.uri));
}

export async function handleIncomingFileUris(uris: string[]): Promise<LocalTrack[]> {
  const existing = await getOpenedFiles();
  const tracks: LocalTrack[] = [];
  const unplayable: string[] = [];

  for (const uri of uris) {
    const res = await readTrackFromUri(uri, "opened");
    if (res.unplayable) unplayable.push(`${baseName(uri)} (${res.unplayable})`);
    else if (res.track) tracks.push(res.track);
  }

  if (tracks.length || unplayable.length) {
    pendingQueue.push({ tracks, unplayable });
    if (tracks.length) {
      const merged = [
        ...tracks,
        ...existing.filter((t) => !tracks.some((n) => n.id === t.id)),
      ].slice(0, 200);
      await saveOpened(merged);
    }
    for (const cb of openedListeners) cb();
  }
  return tracks;
}

export function takeOpenedFiles(): { tracks: LocalTrack[]; unplayable: string[] }[] {
  return pendingQueue.splice(0, pendingQueue.length);
}

export async function forgetOpenedFile(id: string): Promise<LocalTrack[]> {
  const existing = await getOpenedFiles();
  return saveOpened(existing.filter((t) => t.id !== id));
}

export async function renameLibraryFolder(folderPath: string, displayName: string): Promise<LocalLibrary> {
  const lib = await getLocalLibrary();
  const clean = displayName.trim();
  const folders = lib.folders.map((f) =>
    f.path === folderPath ? { ...f, displayName: clean || undefined } : f
  );
  return saveLib({ ...lib, folders });
}

export async function removeLibraryFolder(folderPath: string): Promise<LocalLibrary> {
  const lib = await getLocalLibrary();
  const folders = lib.folders.filter((f) => f.path !== folderPath);
  const tracks = lib.tracks.filter((t) => !isUnderPath(t.path, folderPath));
  return saveLib({ ...lib, folders, tracks });
}

export async function libraryFolderStatuses(): Promise<FolderStatus[]> {
  const lib = await getLocalLibrary();
  return lib.folders.map((f) => {
    try {
      const d = new Directory(f.path);
      return { path: f.path, exists: d.exists };
    } catch {
      return { path: f.path, exists: false };
    }
  });
}

export function isIncomingAudioLink(url: string | null): boolean {
  if (!url) return false;
  return /^(file:|content:)/i.test(url) && isKnownAudio(url);
}

export async function checkInitialAudioFileLaunch(): Promise<void> {
  const url = await Linking.getInitialURL();
  if (isIncomingAudioLink(url) && url) {
    await handleIncomingFileUris([url]);
  }
}
