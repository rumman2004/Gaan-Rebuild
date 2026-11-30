/**
 * NewReleasesSection — latest albums, EPs, and singles from followed or affinity artists.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { reloadHomeFeed, useHomeFeed } from "../../services/recs/feed";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import type { Album } from "../../types";
import { AlbumCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { HorizontalShelf } from "./HorizontalShelf";

export function NewReleasesSection() {
  const { sections, profile } = useHomeFeed();
  const navigate = useUI((s) => s.navigate);

  const albums = useMemo<Album[]>(() => {
    const out: Album[] = [];
    const seen = new Set<string>();
    const add = (al: Album) => {
      if (seen.has(al.id)) return;
      seen.add(al.id);
      out.push(al);
    };
    for (const id of ["new-from-your-artists", "albums-for-you"]) {
      const sec = sections.find((s) => s.id === id);
      if (!sec) continue;
      for (const it of sec.items) {
        if (it.style === "album") add(it.album);
      }
    }
    for (const sec of sections) {
      if (sec.layout === "yt-shelf" && sec.shelf) {
        for (const it of sec.shelf.items) {
          if (it.kind === "album" && it.album) add(it.album);
        }
      }
    }
    return out.slice(0, 14);
  }, [sections]);

  const loading = !profile && sections.length === 0;
  if (!loading && albums.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title="New releases"
        subtitle="Fresh albums & singles from artists you listen to"
        onSeeAll={() => navigate({ name: "explore" })}
      />
      <HorizontalShelf
        data={albums}
        loading={loading}
        itemWidth={152}
        onRetry={() => reloadHomeFeed()}
        keyExtractor={(al) => `nr-${al.id}`}
        renderItem={({ item }) => <AlbumCard album={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
