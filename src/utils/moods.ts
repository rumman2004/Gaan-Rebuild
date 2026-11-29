/** Moods & genres fallback — ported verbatim from SOURCE electron/moods.ts. */
export interface MoodEntry {
  title: string;
  browseId: string;
  params: string | null;
  color: string | null;
  section?: string | null;
}

export const FALLBACK_MOODS: MoodEntry[] = [
  { title: "Today's hits", browseId: "", params: null, color: "#E13300" },
  { title: "Lo-fi beats", browseId: "", params: null, color: "#4B2AAD" },
  { title: "Workout energy", browseId: "", params: null, color: "#D00000" },
  { title: "Focus flow", browseId: "", params: null, color: "#023E8A" },
  { title: "Rock classics", browseId: "", params: null, color: "#370617" },
  { title: "Jazz evenings", browseId: "", params: null, color: "#2B2D42" },
  { title: "Pop hits", browseId: "", params: null, color: "#C9184A" },
  { title: "Chill mix", browseId: "", params: null, color: "#2D6A4F" },
];
