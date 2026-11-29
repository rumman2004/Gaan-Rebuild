/**
 * Library row arrangement — ported verbatim from SOURCE src/lib/libraryOrder.ts.
 */
export function arrange(defaults: readonly string[], saved: readonly string[]): string[] {
  const present = new Set(defaults);
  const placed = new Set<string>();
  const out: string[] = [];
  for (const key of saved) {
    if (present.has(key) && !placed.has(key)) {
      out.push(key);
      placed.add(key);
    }
  }
  let before: string | null = null;
  for (const key of defaults) {
    if (!placed.has(key)) {
      out.splice(before === null ? 0 : out.indexOf(before) + 1, 0, key);
      placed.add(key);
    }
    before = key;
  }
  return out;
}

export function moveKey(keys: readonly string[], from: number, to: number): string[] {
  const out = [...keys];
  const [key] = out.splice(from, 1);
  if (key !== undefined) out.splice(to, 0, key);
  return out;
}
