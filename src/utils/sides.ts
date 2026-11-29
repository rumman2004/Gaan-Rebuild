/** Taste sides average-linkage artist clustering — ported verbatim from SOURCE src/lib/recs/sides.ts. */
import { pairKey } from "./taste";

export interface SideArtist {
  key: string;
  artistId: string | null;
  score: number;
}

const MERGE_AT = 0.3;

export function findSides<T extends SideArtist>(
  artists: readonly T[],
  relatedIds: (artistId: string) => readonly string[] | null | undefined,
  pairs: ReadonlyMap<string, number>,
  maxSides = 4
): T[][] {
  const n = artists.length;
  const tie = (a: T, b: T): number => {
    const ra = a.artistId && b.artistId ? relatedIds(a.artistId) : null;
    const rb = a.artistId && b.artistId ? relatedIds(b.artistId) : null;
    const catalogue =
      (b.artistId && ra?.includes(b.artistId)) || (a.artistId && rb?.includes(a.artistId)) ? 1 : 0;
    const heard = Math.min(1, (pairs.get(pairKey(a.key, b.key)) ?? 0) / 3);
    return Math.min(1, catalogue + heard);
  };
  const w: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : tie(artists[i], artists[j])))
  );

  let groups: number[][] = artists.map((_, i) => [i]);
  for (;;) {
    let best = -1;
    let bi = -1;
    let bj = -1;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        let sum = 0;
        for (const a of groups[i]) for (const b of groups[j]) sum += w[a][b];
        const avg = sum / (groups[i].length * groups[j].length);
        if (avg > best) {
          best = avg;
          bi = i;
          bj = j;
        }
      }
    }
    if (best < MERGE_AT) break;
    const merged = [...groups[bi], ...groups[bj]];
    groups = groups.filter((_, k) => k !== bi && k !== bj);
    groups.push(merged);
  }

  const total = (g: number[]): number => g.reduce((s, i) => s + artists[i].score, 0);
  return groups
    .filter((g) => g.length >= 2)
    .sort((a, b) => total(b) - total(a))
    .slice(0, maxSides)
    .map((g) => g.map((i) => artists[i]).sort((a, b) => b.score - a.score));
}
