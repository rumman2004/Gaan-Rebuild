/**
 * Explore Moods, Genres & Podcasts Screen — ported from SOURCE src/views/ExploreView.tsx.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Mic, Sparkles } from "lucide-react-native";
import { useCovers } from "../hooks/useExploreCovers";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { getMoodCovers, getMoods, getPodcasts } from "../services/musicService";
import { useUI } from "../store/ui";
import { RADII, useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { FALLBACK_MOODS, type MoodEntry } from "../utils/moods";

const MOODS_TTL_MS = 24 * 3_600_000;
export const MOOD_BROWSE_ID = "FEmusic_moods_and_genres_category";

let moodCache: { moods: MoodEntry[]; at: number } | null = null;

export function moodByParams(params: string): MoodEntry | undefined {
  return moodCache?.moods.find((m) => m.params === params);
}

export async function loadMoods(force = false): Promise<MoodEntry[]> {
  if (!force && moodCache && Date.now() - moodCache.at < MOODS_TTL_MS) return moodCache.moods;
  try {
    const moods = await getMoods();
    const usable = moods.filter((m) => m.browseId.includes("moods_and_genres_category"));
    if (usable.length >= 6) {
      moodCache = { moods: usable, at: Date.now() };
      return usable;
    }
  } catch {
    /* fallback below */
  }
  return moodCache?.moods ?? FALLBACK_MOODS;
}

function bySection(moods: MoodEntry[]): Array<[string, MoodEntry[]]> {
  const groups = new Map<string, MoodEntry[]>();
  for (const m of moods) {
    const title = m.section || "Moods & genres";
    groups.set(title, [...(groups.get(title) ?? []), m]);
  }
  return [...groups];
}

function MoodCard({ mood, width }: { mood: MoodEntry; width: number }) {
  const navigate = useUI((s) => s.navigate);
  const setSearchQuery = useUI((s) => s.setSearchQuery);
  const params = mood.params ?? "";
  const key = params && mood.browseId === MOOD_BROWSE_ID ? `mood:${MOOD_BROWSE_ID}|${params}` : "";
  const { covers } = useCovers(key, () => getMoodCovers(mood.browseId, params));

  const coverUri = covers?.[0] ? resolveArtworkUri(covers[0], 300) : null;
  const accentColor = mood.color ?? "#5b4bd6";

  return (
    <Pressable
      onPress={() => {
        if (key) {
          navigate({ name: "mood", param: params });
        } else {
          setSearchQuery(mood.title);
          navigate({ name: "search" });
        }
      }}
      accessibilityRole="button"
      accessibilityLabel={mood.title}
      style={({ pressed }) => [
        styles.moodCard,
        { width, backgroundColor: accentColor, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <LinearGradient
        colors={["rgba(255,255,255,0.16)", "rgba(0,0,0,0.34)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Text style={styles.moodTitle} numberOfLines={2}>
        {mood.title}
      </Text>
      {!!coverUri && (
        <Image source={{ uri: coverUri }} style={styles.moodThumb} contentFit="cover" />
      )}
    </Pressable>
  );
}

export function ExploreScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const [moods, setMoods] = useState<MoodEntry[]>(moodCache?.moods ?? FALLBACK_MOODS);
  const [podcastShows, setPodcastShows] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const sections = useMemo(() => bySection(moods), [moods]);

  useEffect(() => {
    let alive = true;
    void loadMoods().then((m) => {
      if (alive) setMoods(m);
    });
    void getPodcasts()
      .then((shelves) => {
        if (!alive) return;
        const thumbs = shelves.flatMap((s) => s.shows.map((sh) => sh.thumb)).filter(Boolean).slice(0, 3);
        setPodcastShows(thumbs);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    const fresh = await loadMoods(true);
    setMoods(fresh);
    setRefreshing(false);
  };

  const cols = width >= 768 ? 4 : 2;
  const horizontalPad = 16;
  const gap = 10;
  const cardWidth = Math.floor((width - horizontalPad * 2 - gap * (cols - 1)) / cols);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={theme.primary} />
      }
    >
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Sparkles size={24} color={theme.inkHi} />
          <Text style={[styles.pageTitle, { color: theme.inkHi }]}>Explore</Text>
        </View>
        <Text style={{ fontSize: 13.5, color: theme.inkDim, marginTop: 4 }}>
          Moods, genres &amp; podcasts picked for your region
        </Text>
      </View>

      {/* Podcasts Banner */}
      <Pressable
        onPress={() => navigate({ name: "podcasts" })}
        accessibilityRole="button"
        accessibilityLabel="Open Podcasts"
        style={({ pressed }) => [styles.podBanner, { opacity: pressed ? 0.86 : 1 }]}
      >
        <LinearGradient
          colors={["#6d5dfc", "#3e2eb8"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Mic size={16} color="#ffffff" />
            <Text style={styles.podTitle}>Podcasts</Text>
          </View>
          <Text style={styles.podSub}>Popular shows and episodes in your region</Text>
        </View>
        <View style={styles.fan}>
          {podcastShows.map((u, idx) => {
            const resolved = resolveArtworkUri(u, 200);
            if (!resolved) return null;
            return (
              <Image
                key={idx}
                source={{ uri: resolved }}
                style={[styles.fanTile, { marginLeft: idx === 0 ? 0 : -14, zIndex: idx + 1 }]}
                contentFit="cover"
              />
            );
          })}
        </View>
      </Pressable>

      {sections.map(([title, list]) => (
        <View key={title} style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={[styles.sectionTitle, { color: theme.inkHi }]}>{title}</Text>
            <Text style={{ fontSize: 13, fontWeight: "600", color: theme.inkFaint }}>{list.length}</Text>
          </View>
          <View style={[styles.grid, { gap }]}>
            {list.map((m) => (
              <MoodCard key={`${m.title}-${m.params ?? ""}`} mood={m} width={cardWidth} />
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 120,
    paddingHorizontal: 16,
  },
  header: {
    marginBottom: 18,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pageTitle: {
    fontSize: 30,
    fontWeight: "900",
    letterSpacing: -0.8,
  },
  podBanner: {
    minHeight: 96,
    borderRadius: RADII.lg,
    overflow: "hidden",
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 24,
  },
  podTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#ffffff",
  },
  podSub: {
    fontSize: 13,
    color: "rgba(255,255,255,0.82)",
  },
  fan: {
    flexDirection: "row",
    alignItems: "center",
  },
  fanTile: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.28)",
  },
  section: {
    marginBottom: 26,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "800",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  moodCard: {
    height: 92,
    borderRadius: RADII.md,
    overflow: "hidden",
    padding: 12,
    justifyContent: "flex-start",
    position: "relative",
  },
  moodTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: "#ffffff",
    zIndex: 2,
    maxWidth: "74%",
  },
  moodThumb: {
    position: "absolute",
    right: -10,
    bottom: -10,
    width: 64,
    height: 64,
    borderRadius: 10,
    transform: [{ rotate: "16deg" }],
  },
});
