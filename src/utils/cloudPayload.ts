/** Cloud payload validator & sanitizer — ported from SOURCE electron/cloud-payload.ts without Node Buffer. */
import { SYNCED_STORES } from "./config";
import { artworkUrlOk } from "./artwork";
import { eqGainsOk, eqPresetsOk, matchLanguageOk } from "./backupTransfer";
import { DEVICE_SETTINGS_FIELDS } from "./syncMerge";
import { REMOVED_AI_SETTINGS_FIELDS } from "./settingsPrivacy";
import { utf8ByteLength } from "./crypto";

export const MAX_CLOUD_PAYLOAD_BYTES = 8 * 1024 * 1024;
const MAX_NODES = 200_000;
const forbidden = new Set(["__proto__", "constructor", "prototype"]);
const invalid = (): never => {
  throw new Error("Invalid cloud backup data.");
};
const object = (v: unknown): v is Record<string, any> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length <= 16_384;
const id = (v: unknown): v is string => text(v) && v.length > 0 && v.length <= 1024 && !forbidden.has(v);
const timestamp = (v: unknown): boolean => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function boundedJson(value: unknown): void {
  let nodes = 0;
  let bytes = 0;
  const visit = (v: unknown, depth: number): void => {
    if (++nodes > MAX_NODES || depth > 24) invalid();
    if (v === null || typeof v === "boolean") bytes += 5;
    else if (typeof v === "number") {
      if (!Number.isFinite(v)) invalid();
      bytes += 24;
    } else if (typeof v === "string") {
      if (v.length > MAX_CLOUD_PAYLOAD_BYTES) invalid();
      bytes += utf8ByteLength(JSON.stringify(v));
    } else if (Array.isArray(v)) {
      if (v.length > 50_000) invalid();
      bytes += v.length + 2;
      for (const item of v) visit(item, depth + 1);
    } else if (object(v)) {
      bytes += 2;
      for (const [key, item] of Object.entries(v)) {
        if (forbidden.has(key) || key.length > 1024) invalid();
        bytes += utf8ByteLength(JSON.stringify(key)) + 2;
        visit(item, depth + 1);
      }
    } else invalid();
    if (bytes > MAX_CLOUD_PAYLOAD_BYTES) invalid();
  };
  visit(value, 0);
}

function cleanRecords<T = any>(value: unknown, check: (record: Record<string, any>) => boolean): T[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: any[] = [];
  for (const entry of value) {
    if (!object(entry) || !id(entry.id) || seen.has(entry.id) || !check(entry)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out as T[];
}

const trackOk = (t: Record<string, any>): boolean =>
  text(t.title) &&
  text(t.artist) &&
  text(t.thumb) &&
  typeof t.duration === "number" &&
  Number.isFinite(t.duration) &&
  t.duration >= 0;

const stripUnsafeThumbs = (records: unknown): void => {
  for (const record of Array.isArray(records) ? records : []) {
    if (object(record) && typeof record.thumb === "string" && record.thumb !== "" && !artworkUrlOk(record.thumb)) {
      record.thumb = "";
    }
  }
};

export function validateCloudPayload(name: string, payload: unknown): boolean {
  let sanitized = false;
  boundedJson(payload);
  if (!object(payload) || !object(payload.state) || (payload.version !== undefined && !timestamp(payload.version))) invalid();
  const state = (payload as Record<string, any>).state;

  if (name === "library") {
    delete state.downloads;
    for (const key of ["liked", "history"]) {
      const before = JSON.stringify(state[key] ?? null);
      stripUnsafeThumbs(state[key]);
      const clean = cleanRecords(state[key], trackOk);
      if (state[key] !== undefined) state[key] = clean ?? [];
      if (JSON.stringify(state[key]) !== before) sanitized = true;
    }
    if (state.playlists !== undefined) {
      const before = JSON.stringify(state.playlists);
      if (!Array.isArray(state.playlists)) state.playlists = [];
      stripUnsafeThumbs(state.playlists);
      const clean = cleanRecords(state.playlists, (p) => {
        if (!text(p.name) || !timestamp(p.createdAt) || !Array.isArray(p.tracks)) return false;
        stripUnsafeThumbs(p.tracks);
        if (p.orderedAt !== undefined && !timestamp(p.orderedAt)) delete p.orderedAt;
        const tracks = cleanRecords(p.tracks, trackOk);
        if (tracks === undefined) return false;
        p.tracks = tracks;
        return (p.folderId === undefined || id(p.folderId)) && (p.pinned === undefined || typeof p.pinned === "boolean");
      });
      if (clean !== undefined) state.playlists = clean;
      if (JSON.stringify(state.playlists) !== before) sanitized = true;
    }
    const beforeFolders = JSON.stringify(state.folders ?? null);
    const folders = cleanRecords(state.folders, (f) => text(f.name) && timestamp(f.createdAt));
    if (state.folders !== undefined) state.folders = folders ?? [];
    const beforeFollows = JSON.stringify(state.followedArtists ?? null);
    const follows = cleanRecords(state.followedArtists, (a) => text(a.name) && timestamp(a.followedAt));
    if (state.followedArtists !== undefined) state.followedArtists = follows ?? [];
    if (
      JSON.stringify(state.folders ?? null) !== beforeFolders ||
      JSON.stringify(state.followedArtists ?? null) !== beforeFollows
    ) {
      sanitized = true;
    }
    if (state.pinnedSingles !== undefined) {
      const before = JSON.stringify(state.pinnedSingles);
      if (object(state.pinnedSingles)) {
        for (const [k, v] of Object.entries(state.pinnedSingles)) {
          if (typeof v !== "boolean") delete state.pinnedSingles[k];
        }
      } else {
        delete state.pinnedSingles;
      }
      if (JSON.stringify(state.pinnedSingles ?? null) !== before) sanitized = true;
    }
    if (state.libraryOrder !== undefined) {
      const before = JSON.stringify(state.libraryOrder);
      state.libraryOrder = Array.isArray(state.libraryOrder)
        ? state.libraryOrder.filter((k: unknown) => typeof k === "string" && k.length > 0 && k.length <= 200).slice(0, 5000)
        : [];
      if (JSON.stringify(state.libraryOrder) !== before) sanitized = true;
    }
  } else if (name === "recent-searches") {
    if (state.searches !== undefined) {
      const before = JSON.stringify(state.searches);
      state.searches = Array.isArray(state.searches)
        ? state.searches.filter((q: unknown) => text(q) && q.length > 0)
        : [];
      if (JSON.stringify(state.searches) !== before) sanitized = true;
    }
  } else if (name === "listening-signals") {
    if (state.skips !== undefined) {
      const before = JSON.stringify(state.skips);
      if (object(state.skips)) {
        for (const [artist, v] of Object.entries(state.skips)) {
          if (!object(v) || !timestamp(v.count) || !timestamp(v.updatedAt)) delete state.skips[artist];
        }
      } else {
        state.skips = {};
      }
      if (JSON.stringify(state.skips) !== before) sanitized = true;
    }
    if (state.version !== undefined && !timestamp(state.version)) {
      state.version = 0;
      sanitized = true;
    }
  } else if (name === "listening-history") {
    sanitized = sanitizeHistoryBuckets(state) || sanitized;
  } else if (name === "artist-meta-cache") {
    if (state.byName !== undefined) {
      const before = JSON.stringify(state.byName);
      const entries = object(state.byName) ? Object.entries(state.byName) : [];
      const clean: Record<string, any> = {};
      for (const [artistName, meta] of entries.slice(0, 400)) {
        if (!id(artistName) || !object(meta) || !id(meta.id)) continue;
        if (typeof meta.resolvedAt !== "number" || !Number.isFinite(meta.resolvedAt)) continue;
        if (meta.thumb != null && typeof meta.thumb !== "string") continue;
        if (typeof meta.thumb === "string" && meta.thumb !== "" && !artworkUrlOk(meta.thumb)) meta.thumb = "";
        clean[artistName] = { id: meta.id, thumb: meta.thumb ?? null, resolvedAt: meta.resolvedAt };
      }
      state.byName = clean;
      sanitized = JSON.stringify(clean) !== before;
    }
  } else if (name === "settings") {
    for (const [key, v] of Object.entries(state)) {
      if (REMOVED_AI_SETTINGS_FIELDS.some((field) => field === key)) {
        delete state[key];
        sanitized = true;
        continue;
      }
      if ((DEVICE_SETTINGS_FIELDS as readonly string[]).includes(key)) {
        delete state[key];
        sanitized = true;
        continue;
      }
      if (key === "loudnessLevel") {
        if (typeof v !== "string" || !["off", "quiet", "normal", "loud"].includes(v)) {
          delete state[key];
          sanitized = true;
        }
      } else if (key === "matchLanguage") {
        if (!matchLanguageOk(v)) {
          delete state[key];
          sanitized = true;
        }
      } else if (["downloadQuality", "streamingQuality"].includes(key)) {
        const allowed = key === "downloadQuality" ? ["standard", "high", "lossless"] : ["low", "medium", "high", "lossless"];
        if (typeof v !== "string" || !allowed.includes(v)) {
          delete state[key];
          sanitized = true;
        }
      } else if (key === "crossfadeSeconds" || key === "playbackSpeed") {
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > (key === "playbackSpeed" ? 2 : 30)) {
          delete state[key];
          sanitized = true;
        }
      } else if (key === "eqGains") {
        if (!eqGainsOk(v)) {
          delete state[key];
          sanitized = true;
        }
      } else if (key === "eqPresets") {
        if (!eqPresetsOk(v)) {
          delete state[key];
          sanitized = true;
        }
      } else if (typeof v !== "boolean") {
        delete state[key];
        sanitized = true;
      }
    }
  } else invalid();
  return sanitized;
}

function sanitizeHistoryBuckets(state: Record<string, any>): boolean {
  const counters = (v: any): boolean =>
    typeof v.ms === "number" && Number.isFinite(v.ms) && v.ms >= 0 && typeof v.plays === "number" && Number.isFinite(v.plays) && v.plays >= 0;
  const trackEntry = (v: any): boolean => object(v) && text(v.title) && text(v.artist) && text(v.thumb) && counters(v);
  const nameEntry = (v: any): boolean => object(v) && text(v.name) && counters(v);
  const safeThumb = (v: any): void => {
    if (typeof v.thumb === "string" && v.thumb !== "" && !artworkUrlOk(v.thumb)) v.thumb = "";
  };
  const trim = (rec: unknown, max: number): Record<string, any> => {
    if (!object(rec)) return {};
    const keys = Object.keys(rec);
    if (keys.length <= max) return rec;
    const keep = keys.sort((a, b) => (Number(rec[b]?.ms) || 0) - (Number(rec[a]?.ms) || 0)).slice(0, max);
    return Object.fromEntries(keep.map((k) => [k, rec[k]]));
  };
  if (state.buckets === undefined) return false;
  const before = JSON.stringify(state.buckets);
  const seenMonths = new Set<string>();
  const clean: any[] = [];
  for (const b of Array.isArray(state.buckets) ? state.buckets : []) {
    if (!object(b) || !text(b.month) || !/^\d{4}-\d{2}$/.test(b.month) || seenMonths.has(b.month)) continue;
    seenMonths.add(b.month);
    b.tracks = trim(b.tracks, 600);
    b.artists = trim(b.artists, 400);
    b.albums = trim(b.albums, 400);
    for (const [k, v] of Object.entries(b.tracks)) {
      if (!trackEntry(v)) delete b.tracks[k];
      else safeThumb(v);
    }
    for (const rec of [b.artists, b.albums] as Record<string, any>[]) {
      for (const [k, v] of Object.entries(rec)) {
        if (!nameEntry(v)) delete rec[k];
        else safeThumb(v);
      }
    }
    b.hours =
      Array.isArray(b.hours) && b.hours.length === 24
        ? b.hours.map((h: unknown) => (typeof h === "number" && Number.isFinite(h) && h >= 0 ? h : 0))
        : new Array(24).fill(0);
    const days: Record<string, number> = {};
    if (object(b.days)) {
      for (const [d, ms] of Object.entries(b.days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && typeof ms === "number" && Number.isFinite(ms) && ms >= 0) days[d] = ms;
      }
    }
    b.days = days;
    clean.push(b);
  }
  state.buckets = clean.sort((a: any, c: any) => (a.month < c.month ? -1 : 1)).slice(-36);
  return JSON.stringify(state.buckets) !== before;
}

export interface CloudRow {
  store_name: string;
  payload: any;
  updated_at?: string;
  sanitized?: boolean;
}

export function validateCloudRows(value: unknown, dated: boolean): CloudRow[] {
  if (!Array.isArray(value)) invalid();
  const seen = new Set<string>();
  const out: CloudRow[] = [];
  for (const row of value as any[]) {
    if (!object(row)) continue;
    const name = row.store_name;
    if (typeof name !== "string" || !(SYNCED_STORES as readonly string[]).includes(name) || seen.has(name)) continue;
    if (dated && (typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at)))) continue;
    let sanitized = false;
    try {
      sanitized = validateCloudPayload(name, row.payload);
    } catch (err) {
      console.warn(`[GAAN] cloud row for "${name}" was unusable and was skipped:`, err instanceof Error ? err.message : err);
      continue;
    }
    seen.add(name);
    out.push({
      store_name: name,
      payload: row.payload,
      updated_at: typeof row.updated_at === "string" ? row.updated_at : undefined,
      sanitized,
    });
  }
  return out;
}
