/**
 * 4-Concurrent Song Matcher Hook — mobile port of SOURCE src/lib/useSongMatches.ts.
 */
import { useEffect, useState } from "react";
import { matchSong } from "../services/spotify";
import type { ImportSong, Track } from "../types";

export type MatchState =
  | { state: "matching" }
  | { state: "matched"; track: Track }
  | { state: "missing" }
  | { state: "failed" };

const known = new Map<string, MatchState>();
const keyOf = (s: ImportSong, prefer: string): string =>
  `${s.spotifyId ?? `${s.title}|${s.artist}|${s.duration}`}|${prefer}`;

export function useSongMatches(songs: ImportSong[] | null, prefer: string, attempt: number): MatchState[] {
  const [states, setStates] = useState<MatchState[]>([]);

  useEffect(() => {
    if (!songs) {
      setStates([]);
      return;
    }
    let live = true;
    const out: MatchState[] = songs.map((s) => known.get(keyOf(s, prefer)) ?? { state: "matching" });
    setStates([...out]);
    const todo = out.flatMap((s, i) => (s.state === "matching" ? [i] : []));
    let cursor = 0;
    let frame = 0;

    const show = (): void => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (live) setStates([...out]);
      });
    };

    const worker = async (): Promise<void> => {
      while (live && cursor < todo.length) {
        const i = todo[cursor++];
        try {
          const track = await matchSong(songs[i], prefer);
          out[i] = track ? { state: "matched", track } : { state: "missing" };
          known.set(keyOf(songs[i], prefer), out[i]);
        } catch {
          out[i] = { state: "failed" };
        }
        show();
      }
    };

    for (let n = 0; n < 4; n++) void worker();

    return () => {
      live = false;
      if (frame) cancelAnimationFrame(frame);
    };
  }, [songs, prefer, attempt]);

  return states;
}
