/** Track matching & similarity — ported verbatim from SOURCE electron/track-match.ts. */
import { normalizeTitle } from "./radioFilter";
import type { Track } from "../types";

export interface MatchTarget {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
}

export const MATCH_LANGUAGES = ["telugu", "tamil", "hindi", "kannada", "malayalam", "english"] as const;
export type MatchLanguage = (typeof MATCH_LANGUAGES)[number];
const LANGUAGE_WORDS = [...MATCH_LANGUAGES, "bengali", "marathi", "punjabi", "gujarati"];

const VERSION =
  /\b(remix|live|acoustic|instrumental|unplugged|karaoke|slowed|reverb|sped|nightcore|lo-?fi|cover|reprise|mashup|8d)\b/gu;
const MAX_LENGTH_GAP = 15;
const MIN_TITLE_SIMILARITY = 0.85;

export function titleWords(title: string): string {
  const bare = title
    .replace(/[([{【「『][^)\]}】」』]*[)\]}】」』]/g, " ")
    .replace(/\s[-–—]\s.*$/u, " ");
  return normalizeTitle(bare) || normalizeTitle(title);
}

export function versionMarks(title: string): string {
  const found = title.normalize("NFKC").toLocaleLowerCase().match(VERSION) ?? [];
  return [...new Set(found.map((w) => w.replace("-", "")))].sort().join(" ");
}

export function artistNames(artist: string): string[] {
  return artist
    .split(/\s*(?:,|&|\+|\/|;|、|\sx\s|\sand\s|\s(?:feat|ft)\.?\s|\sfeaturing\s|\swith\s|\svs\.?\s)\s*/iu)
    .map((name) => normalizeTitle(name).replace(/\s+/g, ""))
    .filter(Boolean);
}

export function similarity(a: string, b: string): number {
  const x = a.replace(/\s+/g, "");
  const y = b.replace(/\s+/g, "");
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) pairs.set(x.slice(i, i + 2), (pairs.get(x.slice(i, i + 2)) ?? 0) + 1);
  let shared = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const n = pairs.get(y.slice(i, i + 2)) ?? 0;
    if (n > 0) {
      shared++;
      pairs.set(y.slice(i, i + 2), n - 1);
    }
  }
  return (2 * shared) / (x.length - 1 + y.length - 1);
}

export function languageOf(text: string): string | null {
  const folded = text.normalize("NFKC").toLocaleLowerCase();
  return LANGUAGE_WORDS.find((l) => new RegExp(`\\b${l}\\b`, "u").test(folded)) ?? null;
}

export function matchScore(target: MatchTarget, song: Track, prefer = ""): number | null {
  if (versionMarks(target.title) !== versionMarks(song.title)) return null;
  const words = titleWords(target.title);
  const sim = similarity(words, titleWords(song.title));
  if (sim < MIN_TITLE_SIMILARITY) return null;
  const gap = target.duration && song.duration ? Math.abs(target.duration - song.duration) : null;
  if (gap !== null && gap > MAX_LENGTH_GAP) return null;

  const wanted = artistNames(target.artist);
  const credited = artistNames(song.artist);
  const shared = wanted.filter((w) => credited.includes(w)).length;
  if (wanted.length && credited.length && !shared) return null;

  let score = sim * 100 + (shared ? 30 + 10 * (shared / wanted.length) : 0);
  if (gap !== null) score += gap <= 3 ? 20 : gap <= 8 ? 10 : 0;
  if (target.album && song.album && titleWords(target.album) === titleWords(song.album)) score += 10;
  const lang = languageOf(`${target.title} ${target.album ?? ""}`) || prefer;
  if (lang) {
    const got = languageOf(`${song.title} ${song.album ?? ""}`);
    if (got === lang) score += 15;
    else if (got) score -= 40;
  }
  return score;
}

export function bestMatch(target: MatchTarget, candidates: readonly Track[], prefer = ""): Track | null {
  let best: Track | null = null;
  let bestScore = -Infinity;
  for (const song of candidates) {
    if (!song?.id) continue;
    const score = matchScore(target, song, prefer);
    if (score !== null && score > bestScore) {
      best = song;
      bestScore = score;
    }
  }
  return best;
}

export function searchQueries(target: MatchTarget): string[] {
  const title = target.title
    .replace(/[([{【「『][^)\]}】」』]*[)\]}】」』]/g, " ")
    .replace(/\s[-–—]\s.*$/u, " ")
    .replace(/\s+/g, " ")
    .trim();
  const name = [title || target.title.trim(), versionMarks(target.title)].filter(Boolean).join(" ");
  const first = target.artist.split(/\s*(?:,|&|\sx\s|\s(?:feat|ft)\.?\s)\s*/iu)[0]?.trim() ?? "";
  return [...new Set([first ? `${name} ${first}` : name, name])].filter(Boolean);
}
