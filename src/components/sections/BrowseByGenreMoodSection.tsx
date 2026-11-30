/**
 * BrowseByGenreMoodSection — horizontal 2-row colorful mood & genre tiles backed by Explore/YouTube Music moods.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { loadMoods, MOOD_BROWSE_ID } from "../../screens/ExploreScreen";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import type { MoodEntry } from "../../utils/moods";
import { ErrorBoundary } from "../ErrorBoundary";
import { GenreCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { ShelfSkeleton } from "../ui/Skeleton";

export function BrowseByGenreMoodSection({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const navigate = useUI((s) => s.navigate);
  const setSearchQuery = useUI((s) => s.setSearchQuery);
  const [moods, setMoods] = useState<MoodEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (force = false) => {
    setLoading((prev) => prev && moods.length === 0);
    const list = await loadMoods(force);
    setMoods(list.slice(0, 16));
    setLoading(false);
  }, [moods.length]);

  useEffect(() => {
    void load(refreshSignal > 0);
  }, [load, refreshSignal]);

  const columns = useMemo<MoodEntry[][]>(() => {
    const cols: MoodEntry[][] = [];
    for (let i = 0; i < moods.length; i += 2) {
      cols.push(moods.slice(i, i + 2));
    }
    return cols;
  }, [moods]);

  const openMood = (mood: MoodEntry) => {
    const params = mood.params ?? "";
    if (params && mood.browseId === MOOD_BROWSE_ID) {
      navigate({ name: "mood", param: params });
    } else {
      setSearchQuery(mood.title);
      navigate({ name: "search" });
    }
  };

  if (!loading && moods.length === 0) return null;

  return (
    <ErrorBoundary>
      <View style={styles.section}>
        <SectionHeader
          title="Browse by mood & genre"
          subtitle="Soundtracks for every focus, vibe, and hour"
          onSeeAll={() => navigate({ name: "explore" })}
        />
        {loading ? (
          <ShelfSkeleton count={3} />
        ) : (
          <FlatList
            horizontal
            data={columns}
            keyExtractor={(_c, i) => `mood-col-${i}`}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={() => <View style={styles.sep} />}
            initialNumToRender={4}
            renderItem={({ item: pair }) => (
              <View style={styles.col}>
                {pair.map((m) => (
                  <GenreCard
                    key={`${m.title}-${m.params ?? ""}`}
                    title={m.title}
                    color={m.color}
                    subtitle={m.section ?? undefined}
                    width={168}
                    height={68}
                    onPress={() => openMood(m)}
                  />
                ))}
              </View>
            )}
          />
        )}
      </View>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
  },
  sep: {
    width: 10,
  },
  col: {
    gap: 10,
  },
});
