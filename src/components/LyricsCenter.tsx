/**
 * Lyrics Cache, Prefetcher & LyricsCenter Surface — ported from SOURCE src/components/LyricsCenter.tsx.
 */
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { X } from "lucide-react-native";
import { getLyrics } from "../services/musicService";
import { useLyricsOffset } from "../store/lyricsOffset";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { TOUCH_TARGET_MIN } from "../theme";
import type { LyricsResult, Track } from "../types";
import { tripletToRgb, useArtworkPalette } from "../utils/palette";
import { LyricsTiming } from "./LyricsTiming";
import { SyncedLyricsView } from "./SyncedLyrics";

const lyricsCache = new Map<string, Promise<LyricsResult | null>>();

export function requestLyrics(track: Track): Promise<LyricsResult | null> {
  let p = lyricsCache.get(track.id);
  if (!p) {
    p = getLyrics({
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      duration: track.duration || undefined,
    }).catch(() => null);
    lyricsCache.set(track.id, p);
    if (lyricsCache.size > 24) {
      const oldest = lyricsCache.keys().next().value;
      if (oldest) lyricsCache.delete(oldest);
    }
  }
  return p;
}

export function prefetchLyrics(track: Track | null): void {
  if (track) void requestLyrics(track);
}

export function LyricsCenter({ onClose }: { onClose?: () => void }) {
  const track = usePlayer((s) => s.queue[s.index] ?? null);
  const close = onClose ?? (() => useUI.setState({ lyricsOpen: false }));
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track?.id) {
      setLyrics(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void requestLyrics(track).then((r) => {
      if (cancelled) return;
      setLyrics(r ?? null);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [track?.id]);

  const offset = useLyricsOffset(track?.id);
  const palette = useArtworkPalette(track?.thumb ?? null);

  return (
    <View style={[styles.host, { backgroundColor: tripletToRgb(palette.background) }]}>
      <LinearGradient
        pointerEvents="none"
        colors={[tripletToRgb(palette.accent, 0.2), "transparent", tripletToRgb(palette.wash, 0.26)]}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.headerBar}>
        {track ? <LyricsTiming trackId={track.id} lightOnDark /> : <View />}
        <Pressable
          onPress={close}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close lyrics"
          style={styles.closeBtn}
        >
          <X size={20} color="#ffffff" />
        </Pressable>
      </View>

      {track ? (
        <SyncedLyricsView
          key={track.id}
          trackKey={track.id}
          lyrics={lyrics}
          loading={loading}
          large
          offset={offset}
          lightOnDark
        />
      ) : (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>Play something to sing along.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
    position: "relative",
    overflow: "hidden",
  },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    zIndex: 10,
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyText: {
    fontSize: 15,
    color: "rgba(255,255,255,0.65)",
  },
});
