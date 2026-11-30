/**
 * FavoritesSection — horizontal shelf of the user's Liked Songs (hidden when none exist).
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import { SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { HorizontalShelf } from "./HorizontalShelf";

export function FavoritesSection() {
  const liked = useLibrary((s) => s.liked);
  const navigate = useUI((s) => s.navigate);

  if (liked.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title="Favorites"
        subtitle={`${liked.length} liked ${liked.length === 1 ? "song" : "songs"}`}
        onSeeAll={() => navigate({ name: "library", param: "liked" })}
      />
      <HorizontalShelf
        data={liked.slice(0, 16)}
        itemWidth={152}
        keyExtractor={(t) => `fav-${t.id}`}
        renderItem={({ item }) => <SongCard track={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
