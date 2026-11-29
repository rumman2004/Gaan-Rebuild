/**
 * Playlist .m3u8 & GAAN JSON export / import — ported from SOURCE src/lib/playlistShare.ts.
 */
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { Track } from "../types";
import { baseNameWithoutExt } from "../utils/localPaths";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_IMPORT = 5000;

export function youtubePlaylistLink(id: string): string {
  return `https://music.youtube.com/playlist?list=${encodeURIComponent(id.replace(/^VL/, ""))}`;
}

export function youtubeAlbumLink(browseId: string): string {
  return `https://music.youtube.com/browse/${encodeURIComponent(browseId)}`;
}

export async function copyLinkToClipboard(url: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(url);
    return true;
  } catch {
    return false;
  }
}

const shareable = (tracks: Track[]): Track[] => tracks.filter((t) => YT_ID.test(t.id));

export function playlistToJson(name: string, tracks: Track[]): string {
  return JSON.stringify(
    {
      format: "GAAN-playlist",
      version: 1,
      name,
      tracks: shareable(tracks).map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        ...(t.album ? { album: t.album } : {}),
        ...(t.duration ? { duration: Math.round(t.duration) } : {}),
      })),
    },
    null,
    2
  );
}

export function playlistToM3u8(name: string, tracks: Track[]): string {
  const clean = (s: string): string => s.replace(/[\r\n]+/g, " ").trim();
  const lines = ["#EXTM3U", `#PLAYLIST:${clean(name)}`];
  for (const t of shareable(tracks)) {
    lines.push(`#EXTINF:${t.duration ? Math.round(t.duration) : -1},${clean(t.artist)} - ${clean(t.title)}`);
    lines.push(`https://music.youtube.com/watch?v=${t.id}`);
  }
  return `${lines.join("\n")}\n`;
}

const trackFrom = (id: string, title: string, artist: string, duration = 0, album?: string): Track => ({
  id,
  title: title.slice(0, 300) || "Unknown title",
  artist: artist.slice(0, 300) || "Unknown artist",
  duration: Number.isFinite(duration) && duration > 0 && duration < 86_400 ? Math.round(duration) : 0,
  thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  ...(album ? { album } : {}),
});

function videoIdOf(line: string): string | null {
  const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/)([A-Za-z0-9_-]{11})/.exec(line);
  return m ? m[1] : null;
}

export function parsePlaylistFile(text: string, fallbackName: string): { name: string; tracks: Track[]; skipped: number } {
  const body = text.replace(/^\ufeff/, "");
  const tracks: Track[] = [];
  let skipped = 0;
  if (body.trimStart().startsWith("{")) {
    let doc: { format?: unknown; name?: unknown; tracks?: unknown };
    try {
      doc = JSON.parse(body);
    } catch {
      return { name: fallbackName, tracks, skipped };
    }
    const rows = doc?.format === "GAAN-playlist" && Array.isArray(doc.tracks) ? doc.tracks : [];
    const str = (v: unknown): string => (typeof v === "string" ? v.slice(0, 300) : "");
    for (const r of rows as Record<string, unknown>[]) {
      const id = str(r?.id);
      if (!YT_ID.test(id) || tracks.length >= MAX_IMPORT) {
        skipped++;
        continue;
      }
      tracks.push(trackFrom(id, str(r.title), str(r.artist), Number(r.duration) || 0, str(r.album) || undefined));
    }
    const name = typeof doc.name === "string" && doc.name.trim() ? doc.name.trim().slice(0, 200) : fallbackName;
    return { name, tracks, skipped };
  }
  let name = fallbackName;
  let pending: { title: string; artist: string; duration: number } | null = null;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#PLAYLIST:")) {
      name = line.slice(10).trim().slice(0, 200) || name;
    } else if (line.startsWith("#EXTINF:")) {
      const m = /^#EXTINF:(-?\d+)[^,]*,(.*)$/.exec(line);
      const info = m?.[2] ?? "";
      const dash = info.indexOf(" - ");
      pending = {
        duration: Number(m?.[1]) || 0,
        artist: dash > 0 ? info.slice(0, dash).trim() : "",
        title: dash > 0 ? info.slice(dash + 3).trim() : info.trim(),
      };
    } else if (!line.startsWith("#")) {
      const id = videoIdOf(line);
      if (id && tracks.length < MAX_IMPORT) tracks.push(trackFrom(id, pending?.title ?? "", pending?.artist ?? "", pending?.duration ?? 0));
      else skipped++;
      pending = null;
    }
  }
  return { name, tracks, skipped };
}

export async function exportPlaylistFile(
  name: string,
  tracks: Track[],
  format: "m3u8" | "json" = "m3u8"
): Promise<{ path?: string; empty?: boolean }> {
  if (!shareable(tracks).length) return { empty: true };
  const cleanName = name.replace(/[\\/:*?"<>|]/g, "_").trim() || "playlist";
  const ext = format === "json" ? "json" : "m3u8";
  const content = format === "json" ? playlistToJson(name, tracks) : playlistToM3u8(name, tracks);
  const out = new File(Paths.cache, `${cleanName}.${ext}`);
  await out.write(content);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(out.uri, {
      mimeType: format === "json" ? "application/json" : "audio/x-mpegurl",
      dialogTitle: `Export "${name}"`,
    });
  }
  return { path: out.uri };
}

export async function pickPlaylistFileForImport(): Promise<{ name: string; ext: string; text: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["audio/x-mpegurl", "application/vnd.apple.mpegurl", "application/json", "text/csv", "text/plain", "*/*"],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  const text = await new File(asset.uri).text();
  const dot = asset.name.lastIndexOf(".");
  const ext = dot >= 0 ? asset.name.slice(dot + 1).toLowerCase() : "";
  return { name: baseNameWithoutExt(asset.name) || "Imported Playlist", ext, text };
}
