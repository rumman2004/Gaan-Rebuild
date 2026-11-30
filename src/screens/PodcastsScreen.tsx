/**
 * Podcasts Directory Screen — ported from SOURCE src/views/PodcastsView.tsx.
 */
import React, { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Mic } from "lucide-react-native";
import { Artwork, PlayOverlay, Shelf, ShelfScroller, ShelfSkeleton } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { trackMenuItems } from "../services/actions";
import { getPodcasts } from "../services/musicService";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { useTheme } from "../theme";
import type { PodcastShelf } from "../types";

export function PodcastsScreen() {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const playQueue = usePlayer((s) => s.playQueue);
  const [shelves, setShelves] = useState<PodcastShelf[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    try {
      const res = await getPodcasts();
      setShelves(res);
    } catch {
      setShelves([]);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={theme.primary} />
      }
    >
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Mic size={24} color={theme.inkHi} />
          <Text style={[styles.title, { color: theme.inkHi }]}>Podcasts</Text>
        </View>
        <Text style={{ fontSize: 13.5, color: theme.inkDim, marginTop: 4 }}>
          Popular shows &amp; episodes in your region
        </Text>
      </View>

      {shelves === null ? (
        <>
          <ShelfSkeleton />
          <ShelfSkeleton />
        </>
      ) : (
        shelves.map((shelf, sIdx) => (
          <Shelf key={`${shelf.title}-${sIdx}`} title={shelf.title}>
            <ShelfScroller>
              {shelf.shows.map((show, i) => (
                <Pressable
                  key={`sh-${show.id}-${i}`}
                  onPress={() => navigate({ name: "podcast", param: show.id })}
                  style={styles.card}
                >
                  <Artwork src={show.thumb} size={150} radius={12} iconSize={28} />
                  <Text style={[styles.cardTitle, { color: theme.inkHi }]} numberOfLines={2}>
                    {show.title}
                  </Text>
                  <Text style={[styles.cardSub, { color: theme.inkDim }]} numberOfLines={1}>
                    {show.author || "Podcast"}
                  </Text>
                </Pressable>
              ))}
              {shelf.episodes.map((ep, i) => (
                <Pressable
                  key={`ep-${ep.id}-${i}`}
                  onPress={() => playQueue([ep], 0)}
                  onLongPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(ep))}
                  style={styles.card}
                >
                  <View style={{ position: "relative" }}>
                    <Artwork src={ep.thumb} size={150} radius={12} iconSize={28} />
                    <View style={styles.playPin}>
                      <PlayOverlay onPress={() => playQueue([ep], 0)} />
                    </View>
                  </View>
                  <Text style={[styles.cardTitle, { color: theme.inkHi }]} numberOfLines={2}>
                    {ep.title}
                  </Text>
                  <Text style={[styles.cardSub, { color: theme.inkDim }]} numberOfLines={1}>
                    {ep.artist}
                  </Text>
                </Pressable>
              ))}
            </ShelfScroller>
          </Shelf>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 120,
  },
  header: {
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  title: {
    fontSize: 30,
    fontWeight: "900",
    letterSpacing: -0.8,
  },
  card: {
    width: 150,
    flexShrink: 0,
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
  },
  cardTitle: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 19,
  },
  cardSub: {
    marginTop: 2,
    fontSize: 12.5,
  },
});
