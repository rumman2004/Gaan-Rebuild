/**
 * Stand-in copy phrases while lyrics load or during instrumental intros — ported verbatim from SOURCE src/lib/lyricsPhrases.ts.
 */
export const LYRICS_LOADING_LINES: string[] = [
  "Getting the lyrics",
  "Finding the words",
  "Fetching the verses",
  "Lyrics are loading",
  "Checking the lyric sheet",
  "Searching the songbook",
  "Lining up the lyrics",
  "Words are on the way",
  "Checking the archives",
  "Finding the right words",
  "Lyrics are coming together",
  "Almost found the words",
];

export const LYRICS_INTRO_LINES: string[] = [
  "The beat is landing",
  "The song is starting",
  "Warming up",
  "Setting the mood",
  "Bass first, words later",
  "Wait for it",
  "Feel that build",
  "Just the groove for now",
  "The hook is on the way",
  "Let it breathe",
  "Cue the vocals",
  "First notes in",
];

export function pickLyricsLine(list: string[]): string {
  return list[Math.floor(Math.random() * list.length)] ?? list[0];
}
