/**
 * Artwork URL quality & safety — ported from SOURCE src/lib/artwork.ts.
 * Maps localart://<file> hashes to device cache file:// URIs on render while
 * keeping localart:// inside persisted & synced records.
 */

export function artworkUrlOk(url: string): boolean {
  return /^(https?:\/\/|data:image\/|blob:|localart:)/i.test(url);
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
