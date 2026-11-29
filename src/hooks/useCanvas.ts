/**
 * Canvas lookup hook — mobile port of SOURCE src/lib/canvas.ts.
 * Fetches looping animated video artwork (HLS/MP4) when animatedCanvas is enabled.
 */
import { useEffect, useState } from "react";
import { canvasFor } from "../services/canvas";
import { useSettings } from "../store/settings";
import type { Track } from "../types";

export interface CanvasClip {
  url: string;
  source: string;
}

export function useCanvas(track: Track | null): CanvasClip | null {
  const enabled = useSettings((s) => s.animatedCanvas);
  const [clip, setClip] = useState<CanvasClip | null>(null);

  useEffect(() => {
    if (!enabled || !track || track.localPath || track.id.startsWith("local:") || !track.thumb) {
      setClip(null);
      return;
    }
    let cancelled = false;
    setClip(null);
    void canvasFor(track.title, track.artist, track.album)
      .then((hit) => {
        if (!cancelled && hit?.url) setClip({ url: hit.url, source: String(hit.source ?? "") });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, track?.id]);

  return clip;
}
