/**
 * Hero Gallery shared data contract & action resolution helpers.
 */
import type { Album, PlaylistCard, Track } from "../../types";
import type { PlaySource } from "../../services/recs/playback";

export type HeroItemKind = "track" | "album" | "playlist" | "mix";

export interface HeroItem {
  id: string;
  kind: HeroItemKind;
  title: string;
  subtitle: string;
  badge?: string;
  thumb: string;
  track?: Track;
  album?: Album;
  playlist?: PlaylistCard;
  source?: PlaySource;
}
