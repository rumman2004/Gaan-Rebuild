/**
 * Artwork Palette Hook & Native Pixel Sampler — mobile port of SOURCE src/lib/palette.ts.
 * Uses native Bitmap/CGContext pixel sampling via GaanAudio.sampleImageRgba into perceptual OKLab readCover.
 */
import { useEffect, useState } from "react";
import { sampleImageRgbaBase64 } from "../services/audioBridge";
import { resolveArtworkUri } from "./artwork";
import { coverPalette, readCover, type CoverRead, type Rgb } from "./coverColor";
import { base64DecodeBytes } from "./crypto";

export interface ArtworkPalette {
  /** R G B triplet string e.g. "28 32 45" */
  background: string;
  wash: string;
  elevated: string;
  accent: string;
  onBackground: string;
  onBackgroundVariant: string;
  divider: string;
}

export function tripletToRgb(triplet: string, alpha = 1): string {
  const [r = "13", g = "13", b = "15"] = triplet.trim().split(/\s+/);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const READ_CACHE_ENTRIES = 128;
const readCache = new Map<string, CoverRead>();
const PALETTE_PX = 64;

async function readArtwork(url: string): Promise<CoverRead | null> {
  const resolved = resolveArtworkUri(url);
  if (!resolved) return null;
  try {
    const b64 = await sampleImageRgbaBase64(resolved, PALETTE_PX);
    if (!b64) return null;
    const rgba = base64DecodeBytes(b64);
    if (rgba.length < PALETTE_PX * PALETTE_PX * 4) return null;
    return readCover(rgba, PALETTE_PX, PALETTE_PX);
  } catch {
    return null;
  }
}

function remember(url: string, read: CoverRead): void {
  readCache.delete(url);
  if (readCache.size >= READ_CACHE_ENTRIES) {
    const oldest = readCache.keys().next().value;
    if (oldest) readCache.delete(oldest);
  }
  readCache.set(url, read);
}

export function useCoverRead(url: string | null | undefined): CoverRead | null {
  const [read, setRead] = useState<CoverRead | null>(() => (url ? (readCache.get(url) ?? null) : null));
  useEffect(() => {
    if (!url) {
      setRead(null);
      return;
    }
    const known = readCache.get(url);
    if (known) {
      remember(url, known);
      setRead(known);
      return;
    }
    let cancelled = false;
    void readArtwork(url).then((fresh) => {
      if (cancelled) return;
      if (fresh) remember(url, fresh);
      setRead(fresh);
    });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return read;
}

export async function coverRead(url: string): Promise<CoverRead | null> {
  const known = readCache.get(url);
  if (known) return known;
  const fresh = await readArtwork(url);
  if (fresh) remember(url, fresh);
  return fresh;
}

const triplet = (rgb: Rgb): string => `${rgb[0]} ${rgb[1]} ${rgb[2]}`;

export function toPalette(read: CoverRead): ArtworkPalette {
  const p = coverPalette(read);
  return {
    background: triplet(p.background),
    wash: triplet(p.wash),
    elevated: triplet(p.elevated),
    accent: triplet(p.accent),
    onBackground: "255 255 255",
    onBackgroundVariant: "204 204 204",
    divider: "31 31 31",
  };
}

export const NEUTRAL_DARK: ArtworkPalette = {
  background: "13 13 15",
  wash: "13 13 15",
  elevated: "28 28 30",
  accent: "255 255 255",
  onBackground: "255 255 255",
  onBackgroundVariant: "142 142 147",
  divider: "31 31 31",
};

export function useArtworkPalette(url: string | null | undefined): ArtworkPalette {
  const [palette, setPalette] = useState<ArtworkPalette>(() => {
    const known = url ? readCache.get(url) : undefined;
    return known ? toPalette(known) : NEUTRAL_DARK;
  });

  useEffect(() => {
    if (!url) {
      setPalette(NEUTRAL_DARK);
      return;
    }
    const known = readCache.get(url);
    if (known) {
      remember(url, known);
      setPalette(toPalette(known));
      return;
    }
    let cancelled = false;
    void readArtwork(url).then((read) => {
      if (cancelled) return;
      if (!read) {
        setPalette(NEUTRAL_DARK);
        return;
      }
      remember(url, read);
      setPalette(toPalette(read));
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return palette;
}
