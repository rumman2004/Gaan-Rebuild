/**
 * TopArtistsSection — circular avatars of the user's top affinity & followed artists.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useHomeFeed } from "../../services/recs/feed";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import type { Artist } from "../../types";
import { ArtistCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { HorizontalShelf } from "./HorizontalShelf";

export function TopArtistsSection() {
  const { sections, profile } = useHomeFeed();
  const followed = useLibrary((s) => s.followedArtists);
  const navigate = useUI((s) => s.navigate);

  const artists = useMemo<Artist[]>(() => {
    const out: Artist[] = [];
    const seen = new Set<string>();
    const add = (a: Artist) => {
      if (!a.id || seen.has(a.id)) return;
      seen.add(a.id);
      out.push(a);
    };
    const favSec = sections.find((s) => s.id === "favorite-artists");
    if (favSec) {
      for (const it of favSec.items) {
        if (it.style === "artist") add(it.artist);
      }
    }
    for (const f of followed) {
      add({ id: f.id, name: f.name, thumb: f.thumb ?? "", subtitle: "Following" });
    }
    return out.slice(0, 14);
  }, [sections, followed]);

  const loading = !profile && sections.length === 0 && followed.length === 0;
  if (!loading && artists.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title="Top artists"
        subtitle="Artists shaping your sound"
        onSeeAll={() => navigate({ name: "library" })}
      />
      <HorizontalShelf
        data={artists}
        loading={loading}
        skeletonCircle
        itemWidth={136}
        keyExtractor={(a) => `top-art-${a.id}`}
        renderItem={({ item }) => <ArtistCard artist={item} size={136} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
