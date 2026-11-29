/**
 * Record Crate Carousel — ported from SOURCE src/components/Crate.tsx.
 * Displays angled leaning playlist sleeves that lift up when selected or pressed.
 */
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { browseMenuItems } from "../services/actions";
import { useUI } from "../store/ui";
import { useTheme } from "../theme";
import type { PlaylistCard } from "../types";
import { Artwork } from "./primitives";

export function Crate({ title, playlists }: { title: string; playlists: PlaylistCard[] }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const shown = playlists[focusedIdx];

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={[styles.heading, { color: theme.inkHi }]}>{title}</Text>
        <Text style={[styles.count, { color: theme.inkFaint }]}>{playlists.length}</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        {playlists.map((p, i) => {
          const active = i === focusedIdx;
          return (
            <Pressable
              key={p.id}
              onPress={() => {
                if (active) navigate({ name: "ytplaylist", param: p.id });
                else setFocusedIdx(i);
              }}
              onLongPress={() => {
                const items = browseMenuItems({
                  browseId: p.id,
                  title: p.title,
                  subtitle: p.subtitle ?? "",
                  thumb: p.thumb,
                  type: "playlist",
                });
                if (items.length) useUI.getState().openContextMenu(0, 0, items);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Playlist ${p.title}`}
              style={[
                styles.sleeveWrap,
                {
                  transform: [
                    { translateY: active ? -8 : 2 },
                    { rotate: active ? "0deg" : i < focusedIdx ? "-5deg" : "5deg" },
                    { scale: active ? 1.04 : 0.96 },
                  ],
                  zIndex: active ? 10 : playlists.length - i,
                },
              ]}
            >
              <View style={[styles.sleeveCard, { borderColor: active ? theme.accent : theme.hairlineColor }]}>
                <Artwork src={p.thumb} size={136} radius={12} iconSize={28} />
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {!!shown && (
        <Pressable
          onPress={() => navigate({ name: "ytplaylist", param: shown.id })}
          style={styles.caption}
        >
          <Text style={[styles.captionTitle, { color: theme.inkHi }]} numberOfLines={1}>
            {shown.title}
          </Text>
          {!!shown.subtitle && (
            <Text style={[styles.captionSub, { color: theme.inkDim }]} numberOfLines={1}>
              {shown.subtitle}
            </Text>
          )}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: 24,
  },
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  heading: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  count: {
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 10,
    alignItems: "center",
  },
  sleeveWrap: {
    marginRight: -18,
  },
  sleeveCard: {
    borderRadius: 13,
    borderWidth: 1.5,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  caption: {
    paddingHorizontal: 16,
    marginTop: 6,
  },
  captionTitle: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  captionSub: {
    fontSize: 12.5,
    marginTop: 1,
  },
});
