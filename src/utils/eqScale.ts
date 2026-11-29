/** EQ slider math — ported from SOURCE src/lib/eqScale.ts. */

export const EQ_RANGE = 12;

export function eqY(gain: number, height: number, thumb: number): number {
  const g = Math.max(-EQ_RANGE, Math.min(EQ_RANGE, gain));
  return thumb / 2 + (1 - (g + EQ_RANGE) / (2 * EQ_RANGE)) * (height - thumb);
}

export function eqGainFromY(y: number, height: number, thumb: number): number {
  const usable = Math.max(1, height - thumb);
  const clamped = Math.max(thumb / 2, Math.min(height - thumb / 2, y));
  const ratio = 1 - (clamped - thumb / 2) / usable;
  return Math.round((-EQ_RANGE + ratio * 2 * EQ_RANGE) * 2) / 2;
}
