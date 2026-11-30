/**
 * TrendingSection — numbered chart-style track list backed live by musicService.getCharts().
 */
import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { getCharts } from "../../services/musicService";
import { useUI } from "../../store/ui";
import { RADII, SPACING, useTheme } from "../../theme";
import type { Track } from "../../types";
import { ErrorBoundary } from "../ErrorBoundary";
import { SongRow } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { ErrorState } from "../primitives";
import { RowSkeleton } from "../ui/Skeleton";

const CHARTS_TTL_MS = 15 * 60_000;
let chartsCache: { tracks: Track[]; at: number } | null = null;

export function invalidateTrendingCache(): void {
  chartsCache = null;
}

export function TrendingSection({ limit = 6, refreshSignal = 0 }: { limit?: number; refreshSignal?: number }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const [tracks, setTracks] = useState<Track[]>(() => chartsCache?.tracks ?? []);
  const [loading, setLoading] = useState(!chartsCache);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!force && chartsCache && Date.now() - chartsCache.at < CHARTS_TTL_MS) {
      setTracks(chartsCache.tracks);
      setLoading(false);
      setError(null);
      return;
    }
    if (!chartsCache) setLoading(true);
    setError(null);
    try {
      const shelves = await getCharts();
      const extracted: Track[] = [];
      const seen = new Set<string>();
      for (const shelf of shelves) {
        for (const item of shelf.items) {
          if (item.kind === "track" && item.track && !seen.has(item.track.id)) {
            seen.add(item.track.id);
            extracted.push(item.track);
          }
          if (extracted.length >= 20) break;
        }
        if (extracted.length >= 20) break;
      }
      if (extracted.length > 0) {
        chartsCache = { tracks: extracted, at: Date.now() };
      }
      setTracks(extracted);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load trending charts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(refreshSignal > 0);
  }, [load, refreshSignal]);

  if (!loading && !error && tracks.length === 0) return null;

  const shown = tracks.slice(0, limit);

  return (
    <ErrorBoundary>
      <View style={styles.section}>
        <SectionHeader
          title="Trending now"
          subtitle="Top moving songs across the charts"
          onSeeAll={() => navigate({ name: "explore" })}
        />
        {loading && shown.length === 0 ? (
          <RowSkeleton count={5} />
        ) : error && shown.length === 0 ? (
          <ErrorState title="Could not load charts" body={error} onRetry={() => void load(true)} />
        ) : (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairlineColor,
              },
            ]}
          >
            {shown.map((track, idx) => (
              <SongRow
                key={`chart-${track.id}`}
                track={track}
                rank={idx + 1}
                showLike
                showDuration
              />
            ))}
          </View>
        )}
      </View>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  card: {
    marginHorizontal: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
});
