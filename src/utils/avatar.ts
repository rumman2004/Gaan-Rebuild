/**
 * Avatar helpers shared across Mobile TopBar, Home header, Settings, and Rooms:
 * - deterministic initial-letter + color fallback (`avatarFor`)
 * - path validation, MIME/size validation, and cache-busted public URL builder
 */

export const AVATAR_BUCKET = "avatars";
export const AVATAR_SIZE_PX = 512;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MAX_INPUT_BYTES = 15 * 1024 * 1024;

export const AVATAR_ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarUploadMime = "image/jpeg" | "image/webp";
export type AvatarExt = "jpg" | "webp";

const EXT_BY_MIME: Record<string, AvatarExt | "png"> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const AVATAR_PATH_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/avatar\.(jpg|jpeg|png|webp)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const AVATAR_COLORS = [
  "#d97757", "#e0a458", "#d4c95a", "#8fc74f", "#5fc9a2",
  "#59a5d8", "#8f9bf4", "#c58af9", "#e17bb0", "#e06c75",
];

function avatarColor(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function avatarFor(mode: "guest" | "account" | null, username: string | null, shown: string | null | undefined): { color: string; letter: string } {
  return {
    color: avatarColor(mode === "account" && username?.trim() ? username.trim().toLowerCase() : "guest"),
    letter: shown ? Array.from(shown)[0]!.toUpperCase() : "G",
  };
}

export function avatarObjectPath(userId: string, ext: AvatarExt = "jpg"): string {
  const cleanId = userId.trim();
  if (!UUID_RE.test(cleanId)) {
    throw new Error("Invalid user id for avatar path.");
  }
  return `${cleanId}/avatar.${ext}`;
}

export function isValidAvatarPath(path: string | null | undefined, expectedUserId?: string | null): boolean {
  if (!path || typeof path !== "string") return false;
  const m = path.match(AVATAR_PATH_RE);
  if (!m) return false;
  if (expectedUserId && m[1]!.toLowerCase() !== expectedUserId.toLowerCase()) return false;
  return true;
}

export function validateAvatarInput(file: {
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
}): string | null {
  const mime = (file.mimeType ?? "").trim().toLowerCase();
  const extMatch = (file.fileName ?? "").trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] ?? "";
  const mimeOk = mime ? mime in EXT_BY_MIME : false;
  const extOk = ["jpg", "jpeg", "png", "webp"].includes(ext);

  if (!mimeOk && !extOk) {
    return "Please choose a JPEG, PNG, or WebP image.";
  }
  if (mime && !mimeOk) {
    return "Please choose a JPEG, PNG, or WebP image.";
  }
  if (typeof file.fileSize === "number" && file.fileSize > AVATAR_MAX_INPUT_BYTES) {
    return "Image file is too large (maximum 15 MB before compression).";
  }
  if (typeof file.fileSize === "number" && file.fileSize <= 0) {
    return "Selected image file is empty.";
  }
  return null;
}

export function validateAvatarOutputSize(byteLength: number): string | null {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    return "Processed image is empty.";
  }
  if (byteLength > AVATAR_MAX_BYTES) {
    return "Compressed avatar still exceeds 2 MB. Please choose a different image.";
  }
  return null;
}

export function avatarCacheVersion(updatedAt?: string | number | null): string | null {
  if (updatedAt === null || updatedAt === undefined || updatedAt === "") return null;
  if (typeof updatedAt === "number" && Number.isFinite(updatedAt)) {
    return String(Math.floor(updatedAt));
  }
  if (typeof updatedAt === "string") {
    const ms = Date.parse(updatedAt);
    return Number.isFinite(ms) ? String(ms) : updatedAt;
  }
  return null;
}

export function avatarPublicUrl(
  supabaseUrl: string | null | undefined,
  avatarPath: string | null | undefined,
  updatedAt?: string | number | null
): string | null {
  if (!supabaseUrl || !isValidAvatarPath(avatarPath)) return null;
  const base = supabaseUrl.replace(/\/+$/, "");
  const version = avatarCacheVersion(updatedAt);
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  return `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${avatarPath}${query}`;
}
