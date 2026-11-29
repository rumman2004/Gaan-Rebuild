/**
 * Artwork URL quality & safety — ported from SOURCE src/lib/artwork.ts.
 * Maps localart://<file> hashes to device cache file:// URIs on render while
 * keeping localart:// inside persisted & synced records.
 */

export function artworkUrlOk(url: string): boolean {
  return /^(https?:\/\/|data:image\/|blob:|localart:)/i.test(url);
}

export function largestThumbUrl(thumbnails: unknown): string {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) return "";
  let best: any = thumbnails[thumbnails.length - 1];
  let bestArea = -1;
  for (const t of thumbnails) {
    const w = Number((t as { width?: unknown })?.width) || 0;
    const h = Number((t as { height?: unknown })?.height) || 0;
    const area = w > 0 && h > 0 ? w * h : -1;
    if (area > bestArea) {
      bestArea = area;
      best = t;
    }
  }
  const url = (best as { url?: unknown })?.url;
  return typeof url === "string" ? url : "";
}

export function upgradeThumb(url: string, target = 544): string {
  if (!url || typeof url !== "string") return "";
  let out = url.trim();
  if (!out) return "";

  out = out.replace(/150x150|50x50/g, "500x500");

  out = out.replace(
    /^(https?:\/\/i\.ytimg\.com\/vi\/[^/?#]+\/)(default|mqdefault|hqdefault|sddefault|hq720)(?:\.jpg)?(?:\?.*)?$/i,
    (_m, pre: string, name: string) =>
      `${pre}${/^(default|mqdefault)$/i.test(name) ? "hqdefault" : name.toLowerCase()}.jpg`
  );

  out = out.replace(/=s\d+/g, `=s${target}`);
  out = out.replace(/=w\d+(-c)?-h\d+/g, `=w${target}$1-h${target}`);
  out = out.replace(/\/w\d+(-c)?-h\d+((?:-[a-z0-9]+)*)\//gi, `/w${target}$1-h${target}$2/`);
  out = out.replace(/\/default\.jpg(?:\?.*)?$/i, "/hqdefault.jpg");

  return out;
}

export function bestThumbUrl(thumbnails: unknown, target = 544): string {
  return upgradeThumb(largestThumbUrl(thumbnails), target);
}

export function upgradeArtwork(url: string | null | undefined, target = 544): string {
  if (!url || typeof url !== "string") return "";
  let out = url.trim();
  if (!out || !artworkUrlOk(out)) return "";

  out = out.replace(/150x150|50x50/g, "500x500");

  out = out.replace(
    /^(https?:\/\/i\.ytimg\.com\/vi\/[^/?#]+\/)(default|mqdefault|hqdefault|sddefault|hq720)(?:\.jpg)?(?:\?.*)?$/i,
    (_m, pre: string, name: string) =>
      `${pre}${/^(default|mqdefault)$/i.test(name) ? "hqdefault" : name.toLowerCase()}.jpg`
  );

  out = out.replace(/=s\d+/g, `=s${target}`);
  out = out.replace(/=w\d+(-c)?-h\d+/g, `=w${target}$1-h${target}`);
  out = out.replace(/\/w\d+(-c)?-h\d+((?:-[a-z0-9]+)*)\//gi, `/w${target}$1-h${target}$2/`);
  out = out.replace(/\/default\.jpg(?:\?.*)?$/i, "/hqdefault.jpg");

  return out;
}

export function wideArtwork(url: string | null | undefined): string {
  const out = upgradeArtwork(url);
  return /^https?:\/\/[^/?#]*googleusercontent\.com\//.test(out) && out.includes("=")
    ? out.replace(/=.*$/, "=w1200")
    : out;
}

let localArtBaseDir = "";

export function setLocalArtBaseDir(dirUri: string): void {
  localArtBaseDir = dirUri.endsWith("/") ? dirUri : `${dirUri}/`;
}

export function resolveArtworkUri(url: string | null | undefined, target = 544): string {
  const up = upgradeArtwork(url, target);
  if (!up) return "";
  if (up.toLowerCase().startsWith("localart://")) {
    const file = up.slice("localart://".length).replace(/^\/+/, "");
    return localArtBaseDir ? `${localArtBaseDir}${file}` : "";
  }
  return up;
}
