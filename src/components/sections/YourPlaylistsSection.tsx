/**
 * YourPlaylistsSection — horizontal list of the user's own playlists with cover collage,
 * track count, quick-play button, and a dedicated "Create playlist" card.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Plus } from "lucide-react-native";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { RADII, SPACING, useTheme } from "../../theme";
import { promptCreatePlaylist } from "../CreateMenuButton";
import { PlaylistCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { HorizontalShelf } from "./HorizontalShelf";

function CreatePlaylistCard() {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        promptCreatePlaylist();
      }}
      accessibilityRole="button"
      accessibilityLabel="Create new playlist"
      style={({ pressed }) => [styles.createWrap, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View
        style={[
          styles.createBox,
          {
            backgroundColor: theme.panel,
            borderColor: theme.hairlineStrongColor,
          },
        ]}
      >
        <View style={[styles.plusCircle, { backgroundColor: theme.elevated }]}>
          <Plus size={28} color={theme.accent} />
        </View>
        <Text style={[styles.createTitle, { color: theme.inkHi }]}>Create playlist</Text>
        <Text style={[styles.createSub, { color: theme.inkDim }]}>Start a collection</Text>
      </View>
    </Pressable>
  );
}

export function YourPlaylistsSection() {
  const playlists = useLibrary((s) => s.playlists);
  const navigate = useUI((s) => s.navigate);

  return (
    <View style={styles.section}>
      <SectionHeader
        title="Your playlists"
        subtitle={
          playlists.length > 0
            ? `${playlists.length} custom ${playlists.length === 1 ? "collection" : "collections"}`
            : "Build playlists tailored to your mood"
        }
        onSeeAll={() => navigate({ name: "library" })}
      />
      <HorizontalShelf
        data={playlists}
        itemWidth={152}
        ListHeaderComponent={<CreatePlaylistCard />}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <PlaylistCard localPlaylist={item} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  createWrap: {
    width: 152,
    marginRight: 12,
  },
  createBox: {
    width: 152,
    height: 152,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    padding: 14,
    gap: 6,
  },
  plusCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  createTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    textAlign: "center",
  },
  createSub: {
    fontSize: 12,
    textAlign: "center",
  },
});
