/** Pure filesystem path helpers — ported from SOURCE electron/local-paths.ts + POSIX/URI helpers. */

export function isUnderPath(child: string, root: string): boolean {
  const c = String(child ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const r = String(root ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  if (!c || !r) return false;
  if (c === r) return true;
  return c.startsWith(r + "/");
}

export function baseName(p: string): string {
  const clean = decodeURIComponent(p.split("?")[0]).replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function baseNameWithoutExt(p: string): string {
  const b = baseName(p);
  const dot = b.lastIndexOf(".");
  return dot > 0 ? b.slice(0, dot) : b;
}

export function joinUri(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, "") : p.replace(/^\/+|\/+$/g, "")))
    .join("/");
}
