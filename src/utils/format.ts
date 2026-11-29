/** Formatting helpers — ported from SOURCE src/lib/format.ts. */

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

const FROM_TAG = /^\s*from\s/i;
const SOUNDTRACK_TAG = /music from|motion picture|soundtrack|original series/i;
const VERSION_WORDS = /version|mix|edit|remaster|live|acoustic/i;
const VIDEO_LABEL =
  /^\s*(?:(?:official\s+)?(?:music\s+|lyric(?:al)?\s+|full\s+)?(?:video|audio|visuali[sz]er|lyrics?|lyrical)(?:\s+song)?|4k|hd|hq)\s*$/i;

function sourceName(words: string): string | null {
  const quoted = /["“”]([^"“”]+)["“”]/.exec(words);
  const name = quoted ? quoted[1] : words.replace(/^\s*from\s+/i, "").replace(/\s*[([].*$/, "");
  return name.trim() || null;
}

function splitTitle(title: string): { short: string; source: string | null } {
  let out = "";
  let source: string | null = null;
  for (let i = 0; i < title.length; ) {
    const open = title[i];
    const close = open === "(" ? ")" : open === "[" ? "]" : "";
    if (close) {
      let depth = 0;
      let j = i;
      for (; j < title.length; j++) {
        if (title[j] === open) depth++;
        else if (title[j] === close && --depth === 0) break;
      }
      const inner = title.slice(i + 1, j);
      const from = FROM_TAG.test(inner);
      if (j < title.length && (from || VIDEO_LABEL.test(inner) || (SOUNDTRACK_TAG.test(inner) && !VERSION_WORDS.test(inner)))) {
        if (from) source ??= sourceName(inner);
        i = j + 1;
        continue;
      }
    }
    out += title[i++];
  }
  const dash = /\s+[-–—]\s+(from\s.+)$/i.exec(out);
  if (dash) {
    source ??= sourceName(dash[1]);
    out = out.slice(0, dash.index);
  }
  const short = out.replace(/\s+/g, " ").replace(/[\s\-–—|:,]+$/, "").trim();
  return { short: short || title.trim(), source };
}

export function shortTitle(title: string): string {
  return splitTitle(title).short;
}

export function titleSource(title: string): string | null {
  return splitTitle(title).source;
}

export function titleStep(name: string): 0 | 1 | 2 {
  return name.length <= 26 ? 0 : name.length <= 48 ? 1 : 2;
}

export const PAGE_TITLE_FONT_SIZES = [32, 26, 22] as const;

export function fmtTotal(sec: number): string {
  const minutes = Math.max(1, Math.round(sec / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
