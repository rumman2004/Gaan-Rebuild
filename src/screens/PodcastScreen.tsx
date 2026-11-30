/**
 * Podcast Show Detail Screen — ported from SOURCE src/views/PodcastView.tsx.
 */
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Mic, MoreHorizontal, Play } from "lucide-react-native";
import { Artwork, Btn, EqBars, ErrorState, ListSkeleton, ShelfSkeleton } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { trackMenuItems } from "../services/actions";
import { getPodcast } from "../services/musicService";
import { usePlayer, useTrackPlayback } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { PodcastEpisode, PodcastPage } from "../types";

function EpisodeRow({ episode }: { episode: PodcastEpisode }) {
  const theme = useTheme();
  const state = useTrackPlayback(episode.id);
  const play = () => usePlayer.getState().playQueue([episode], 0);
  const menu = () => useUI.getState().openContextMenu(0, 0, trackMenuItems(episode));

  return (
    <Pressable
      onPress={play}
      onLongPress={menu}
      style={[
        styles.epRow,
        { backgroundColor: state ? theme.selectedTint : "transparent", borderBottomColor: theme.hairlineColor },
      ]}
    >
      <View style={{ position: "relative" }}>
        <Artwork src={episode.thumb} size={76} radius={10} iconSize={24} />
        {state === "playing" && (
          <View style={styles.eqOverlay}>
            <EqBars size={15} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: state ? theme.accent : theme.inkHi }} numberOfLines={2}>
          {episode.title}
        </Text>
        {!!episode.published && (
          <Text style={{ fontSize: 12, color: theme.inkDim }}>{episode.published}</Text>
        )}
        {!!episode.description && (
          <Text style={{ fontSize: 12.5, color: theme.inkFaint, lineHeight: 18 }} numberOfLines={2}>
            {episode.description}
          </Text>
        )}
      </View>
      <Pressable onPress={menu} hitSlop={8} style={styles.moreBtn}>
        <MoreHorizontal size={18} color={theme.inkFaint} />
      </Pressable>
    </Pressable>
  );
}

export function PodcastScreen({ id }: { id: string }) {
  const theme = useTheme();
  const { contentBottomPadding } = useFloatingInsets();
  const [page, setPage] = useState<PodcastPage | null>(null);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    setPage(null);
    setError(false);
    void getPodcast(id)
      .then((p) => alive && setPage(p))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [id, nonce]);

  if (error) {
    return (
      <ErrorState
        title="This podcast didn't load"
        body="Give it another try."
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  }

  if (!page) {
    return (
      <ScrollView contentContainerStyle={{ paddingTop: 20 }}>
        <ShelfSkeleton />
        <ListSkeleton rows={5} />
      </ScrollView>
    );
  }

  const latest = page.episodes[0];

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <View style={styles.headerCard}>
        <Artwork src={page.thumb} size={132} radius={16} iconSize={38} />
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Mic size={14} color={theme.inkDim} />
            <Text style={{ fontSize: 11.5, fontWeight: "700", letterSpacing: 1.2, color: theme.inkDim }}>
              PODCAST
            </Text>
          </View>
          <Text style={{ fontSize: 22, fontWeight: "900", color: theme.inkHi }} numberOfLines={3}>
            {page.title}
          </Text>
          {!!page.author && <Text style={{ fontSize: 14, color: theme.ink }}>{page.author}</Text>}
        </View>
      </View>

      {!!page.description && (
        <Text style={{ paddingHorizontal: 16, fontSize: 13.5, lineHeight: 20, color: theme.inkDim, marginBottom: 14 }}>
          {page.description}
        </Text>
      )}

      {latest && (
        <View style={{ paddingHorizontal: 16, marginBottom: 20, alignItems: "flex-start" }}>
          <Btn variant="primary" icon={Play} onPress={() => usePlayer.getState().playQueue([latest], 0)}>
            Play latest episode
          </Btn>
        </View>
      )}

      <Text style={[styles.epHead, { color: theme.inkHi }]}>Episodes</Text>
      {page.episodes.length ? (
        page.episodes.map((ep) => <EpisodeRow key={ep.id} episode={ep} />)
      ) : (
        <Text style={{ paddingHorizontal: 16, fontSize: 13.5, color: theme.inkDim }}>No episodes to play yet.</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 14,
    paddingBottom: 120,
  },
  headerCard: {
    paddingHorizontal: 16,
    marginBottom: 14,
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
  },
  epHead: {
    paddingHorizontal: 16,
    marginBottom: 8,
    fontSize: 19,
    fontWeight: "800",
  },
  epRow: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  eqOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.md,
    backgroundColor: "rgba(0,0,0,0.52)",
    alignItems: "center",
    justifyContent: "center",
  },
  moreBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
