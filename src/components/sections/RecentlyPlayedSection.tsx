/**
 * RecentlyPlayedSection — horizontal shelf of recently played tracks with resume support
 * for the active queued track and quick jump to full History/Library.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { shownTrack, usePlayer } from "../../store/player";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import type { Track } from "../../types";
import { SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { homeTrackMenu } from "../recCards";
import { HorizontalShelf } from "./HorizontalShelf";

export function RecentlyPlayedSection() {
  const history = useLibrary((s) => s.history);
  const current = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const toggle = usePlayer((s) => s.toggle);
  const navigate = useUI((s) => s.navigate);

  const items = useMemo<Track[]>(() => {
    const out: Track[] = [];
    const seen = new Set<string>();
    if (current) {
      seen.add(current.id);
      out.push(current);
    }
    for (const t of history) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= 16) break;
    }
    return out;
  }, [current, history]);

  if (items.length === 0) return null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title="Recently played"
        subtitle={current && !playing ? `Resume ${current.title}` : "Jump back to your last listens"}
        onSeeAll={() => navigate({ name: "library" })}
      />
      <HorizontalShelf
        data={items}
        itemWidth={152}
        keyExtractor={(t, i) => `recent-${t.id}-${i}`}
        renderItem={({ item }) => (
          <SongCard
            track={item}
            menu={() => homeTrackMenu(item)}
            onPress={
              current?.id === item.id && !playing
                ? () => toggle()
                : undefined
            }
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
