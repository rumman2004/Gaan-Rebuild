/**
 * Pure TypeScript M4A/MP4 iTunes metadata atom writer (Uint8Array / DataView, zero Node Buffer/fs deps).
 * Ported from SOURCE electron/m4a-tags.ts.
 */
import { concatBytes, utf8Encode } from "./crypto";

export interface M4aTags {
  title: string;
  artist: string;
  album?: string;
  cover?: { data: Uint8Array; mime: "image/jpeg" | "image/png" };
}

interface Box {
  type: string;
  start: number;
  header: number;
  end: number;
}

const OWNED = new Set(["©nam", "©ART", "©alb", "covr"]);

function asciiBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function readU32(buf: Uint8Array, at: number): number {
  return ((buf[at] << 24) | (buf[at + 1] << 16) | (buf[at + 2] << 8) | buf[at + 3]) >>> 0;
}

function writeU32(buf: Uint8Array, at: number, val: number): void {
  buf[at] = (val >>> 24) & 0xff;
  buf[at + 1] = (val >>> 16) & 0xff;
  buf[at + 2] = (val >>> 8) & 0xff;
  buf[at + 3] = val & 0xff;
}

function readU64(buf: Uint8Array, at: number): bigint {
  const hi = BigInt(readU32(buf, at));
  const lo = BigInt(readU32(buf, at + 4));
  return (hi << 32n) | lo;
}

function writeU64(buf: Uint8Array, at: number, val: bigint): void {
  writeU32(buf, at, Number((val >> 32n) & 0xffffffffn));
  writeU32(buf, at + 4, Number(val & 0xffffffffn));
}

function fourcc(buf: Uint8Array, at: number): string {
  return String.fromCharCode(buf[at], buf[at + 1], buf[at + 2], buf[at + 3]);
}

function u32(n: number): Uint8Array {
  const out = new Uint8Array(4);
  writeU32(out, 0, n >>> 0);
  return out;
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const out = concatBytes(new Uint8Array(8), ...parts);
  writeU32(out, 0, out.length);
  out.set(asciiBytes(type.slice(0, 4).padEnd(4, " ")), 4);
  return out;
}

const HDLR_MDIR = box("hdlr", u32(0), u32(0), asciiBytes("mdirappl"), u32(0), u32(0), new Uint8Array(1));

export function tagM4a(file: Uint8Array, tags: M4aTags): Uint8Array {
  if (file.length < 8 || fourcc(file, 4) !== "ftyp") throw new Error("Not an MP4/M4A file (no ftyp box)");
  const moovs = readBoxes(file, 0, file.length).filter((b) => b.type === "moov");
  if (moovs.length !== 1) throw new Error(`Unsupported MP4: expected one moov box, found ${moovs.length}`);
  const moov = moovs[0];

  const kids = children(file, moov);
  const udta = kids.find((b) => b.type === "udta");
  const newUdta = buildUdta(file, udta, tags);
  const parts = kids.map((b) => (b === udta ? newUdta : file.subarray(b.start, b.end)));
  const newMoov = box("moov", ...parts, ...(udta ? [] : [newUdta]));

  const out = concatBytes(file.subarray(0, moov.start), newMoov, file.subarray(moov.end));
  shiftOffsets(out, moov.end, newMoov.length - (moov.end - moov.start));
  return out;
}

function buildUdta(buf: Uint8Array, udta: Box | undefined, tags: M4aTags): Uint8Array {
  const parts: Uint8Array[] = [];
  const keptItems: Uint8Array[] = [];
  let metaAt = -1;
  for (const b of udta ? children(buf, udta) : []) {
    const items = itunesItems(buf, b);
    if (!items) {
      parts.push(buf.subarray(b.start, b.end));
      continue;
    }
    if (metaAt < 0) metaAt = parts.length;
    for (const it of items) if (!OWNED.has(it.type)) keptItems.push(buf.subarray(it.start, it.end));
  }

  const items = [item("©nam", 1, utf8Encode(tags.title)), item("©ART", 1, utf8Encode(tags.artist))];
  if (tags.album) items.push(item("©alb", 1, utf8Encode(tags.album)));
  if (tags.cover) items.push(item("covr", tags.cover.mime === "image/png" ? 14 : 13, tags.cover.data));
  const meta = box("meta", new Uint8Array(4), HDLR_MDIR, box("ilst", ...items, ...keptItems));
  parts.splice(metaAt < 0 ? parts.length : metaAt, 0, meta);
  return box("udta", ...parts);
}

function itunesItems(buf: Uint8Array, b: Box): Box[] | null {
  if (b.type !== "meta") return null;
  const at = b.start + b.header;
  const kids = readBoxes(buf, fourcc(buf, at + 4) === "hdlr" ? at : at + 4, b.end);
  const hdlr = kids[0];
  if (hdlr?.type !== "hdlr" || fourcc(buf, body(hdlr, 12) + 8) !== "mdir") return null;
  const ilst = kids.find((k) => k.type === "ilst");
  return ilst ? children(buf, ilst) : [];
}

function item(type: string, dataType: number, value: Uint8Array): Uint8Array {
  return box(type, box("data", u32(dataType), u32(0), value));
}

function shiftOffsets(buf: Uint8Array, from: number, delta: number): void {
  if (delta === 0) return;
  const shift = (at: number, wide: boolean) => {
    const value = wide ? Number(readU64(buf, at)) : readU32(buf, at);
    if (value < from) return;
    if (wide) writeU64(buf, at, BigInt(value + delta));
    else {
      const next = value + delta;
      if (next < 0 || next > 0xffffffff) throw new Error("MP4 offset overflow");
      writeU32(buf, at, next);
    }
  };
  const top = readBoxes(buf, 0, buf.length);

  for (const b of find(buf, top, ["moov", "trak", "mdia", "minf", "stbl"]).flatMap((stbl) => children(buf, stbl))) {
    if (b.type === "saio") throw new Error("Unsupported MP4: sample auxiliary info offsets (encrypted audio)");
    if (b.type !== "stco" && b.type !== "co64") continue;
    const width = b.type === "co64" ? 8 : 4;
    const p = body(b, 8);
    const count = readU32(buf, p + 4);
    body(b, 8 + count * width);
    for (let i = 0; i < count; i++) shift(p + 8 + i * width, width === 8);
  }

  for (const tfhd of find(buf, top, ["moof", "traf", "tfhd"])) {
    if (readU32(buf, body(tfhd, 4)) & 1) shift(body(tfhd, 16) + 8, true);
  }

  for (const tfra of find(buf, top, ["mfra", "tfra"])) {
    const p = body(tfra, 16);
    const wide = buf[p] === 1;
    const sizes = readU32(buf, p + 8);
    const entry = (wide ? 16 : 8) + 3 + ((sizes >> 4) & 3) + ((sizes >> 2) & 3) + (sizes & 3);
    const count = readU32(buf, p + 12);
    body(tfra, 16 + count * entry);
    for (let i = 0; i < count; i++) shift(p + 16 + i * entry + (wide ? 8 : 4), wide);
  }
}

function readBoxes(buf: Uint8Array, from: number, to: number): Box[] {
  const boxes: Box[] = [];
  for (let pos = from; pos < to; ) {
    if (to - pos < 8) throw new Error(`Malformed MP4: stray bytes at ${pos}`);
    let size = readU32(buf, pos);
    let header = 8;
    if (size === 1) {
      header = 16;
      size = to - pos >= 16 ? Number(readU64(buf, pos + 8)) : 0;
    } else if (size === 0) {
      size = to - pos;
    }
    const type = fourcc(buf, pos + 4);
    if (size < header || size > to - pos) throw new Error(`Malformed MP4: bad size for "${type}" box at ${pos}`);
    boxes.push({ type, start: pos, header, end: pos + size });
    pos += size;
  }
  return boxes;
}

function children(buf: Uint8Array, b: Box): Box[] {
  return readBoxes(buf, b.start + b.header, b.end);
}

function find(buf: Uint8Array, boxes: Box[], [type, ...rest]: string[]): Box[] {
  const hits = boxes.filter((b) => b.type === type);
  return rest.length ? find(buf, hits.flatMap((b) => children(buf, b)), rest) : hits;
}

function body(b: Box, need: number): number {
  if (b.end - b.start - b.header < need) throw new Error(`Malformed MP4: "${b.type}" box is too short`);
  return b.start + b.header;
}
