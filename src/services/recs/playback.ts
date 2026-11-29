/**
 * Recommendation Card Playback Resolver — ported from SOURCE src/lib/recs/playback.ts.
 */
import { usePlayer } from "../../store/player";
import { useUI } from "../../store/ui";
import type { Track } from "../../types";
import { hash32, seededShuffle } from "../../utils/seeded";
import { playAlbum, playPlaylist } from "../actions";
import { getArtistBundle } from "./candidates";

export type PlaySource =
  | { type: "tracks"; tracks: Track[]; label: string }
  | { type: "artist-mix"; artistId: string; name: string }
  | { type: "artist-radio"; artistId: string; name: string }
  | { type: "album"; albumId: string; name: string }
  | { type: "yt-playlist"; playlistId: string; name: string };

function dedupeById(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  return tracks.filter((t) => {
    if (!t || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
}

function playResolved(tracks: Track[], label: string): void {
  if (!tracks.length) {
    useUI.getState().toast(`Couldn't build "${label}" right now`, "error");
    return;
  }
  usePlayer.getState().playQueue(tracks, 0);
}

export async function playSource(source: PlaySource): Promise<void> {
  const ui = useUI.getState();
  try {
    if (source.type === "tracks") {
      playResolved(dedupeById(source.tracks), source.label);
      return;
    }
    if (source.type === "album") {
      await playAlbum(source.albumId);
      return;
    }
    if (source.type === "yt-playlist") {
      await playPlaylist(source.playlistId);
      return;
    }

    ui.toast(`Loading ${source.name}…`);
    const bundle = await getArtistBundle(source.artistId);
    if (!bundle || bundle.topSongs.length === 0) {
      ui.toast(`Couldn't build "${source.name}" right now`, "error");
      return;
    }

    if (source.type === "artist-mix") {
      const tracks = seededShuffle(dedupeById(bundle.topSongs), hash32(source.artistId) ^ Date.now()).slice(0, 30);
      playResolved(tracks, source.name);
      return;
    }

    const related = bundle.related.slice(0, 4);
    const relatedBundles = await Promise.all(related.map((a) => getArtistBundle(a.id)));
    const seed = dedupeById(bundle.topSongs);
    const extras: Track[] = [];
    const seenArtists = new Map<string, number>();
    for (const rb of relatedBundles) {
      if (!rb) continue;
      for (const t of rb.topSongs) {
        const n = seenArtists.get(t.artist) ?? 0;
        if (n >= 4) continue;
        seenArtists.set(t.artist, n + 1);
        extras.push(t);
      }
    }
    const mixed: Track[] = [];
    let si = 0;
    let ei = 0;
    const extrasShuffled = seededShuffle(extras, hash32(source.artistId) ^ Date.now());
    while (si < seed.length || ei < extrasShuffled.length) {
      for (let k = 0; k < 2 && si < seed.length; k++) mixed.push(seed[si++]);
      if (ei < extrasShuffled.length) mixed.push(extrasShuffled[ei++]);
    }
    playResolved(mixed.slice(0, 40), source.name);
  } catch {
    ui.toast("Couldn't play that right now", "error");
  }
}
