/**
 * DownloadsSection — offline cached/downloaded songs (rendered only when downloads exist).
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import type { Track } from "../../types";
import { SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { HorizontalShelf } from "./HorizontalShelf";

export function DownloadsSection() {
  const downloads = useLibrary((s) => s.downloads);
  const navigate = useUI((s) => s.navigate);

  const doneTracks = useMemo<Track[]>(() => {
    return Object.values(downloads)
      .filter((d) => d.status === "done")
      .map((d) => d.track);
  }, [downloads]);

  if (doneTracks.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title="Offline downloads"
        subtitle={`${doneTracks.length} ready without connection`}
        onSeeAll={() => navigate({ name: "downloads" })}
      />
      <HorizontalShelf
        data={doneTracks.slice(0, 16)}
        itemWidth={152}
        keyExtractor={(t) => `dl-${t.id}`}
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
