/**
 * BecauseYouListenedToSection — renders up to 3 personalized "Because you listened to <Artist>"
 * rows from useHomeFeed() (related artists, artist radio, and albums), each independently styled.
 */
import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { useHomeFeed } from "../../services/recs/feed";
import { useHomeEngagement } from "../../store/homeEngagement";
import { useUI } from "../../store/ui";
import { SPACING } from "../../theme";
import { ErrorBoundary } from "../ErrorBoundary";
import { AlbumCard, ArtistCard, SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { homeTrackMenu, MixCard, RadioCard, SideCard } from "../recCards";
import { HorizontalShelf } from "./HorizontalShelf";

function primaryArtistKey(raw?: string): string {
  if (!raw) return "";
  return raw
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
    .trim()
    .toLowerCase();
}

export function BecauseYouListenedToSection({ maxArtists = 3 }: { maxArtists?: number }) {
  const { sections } = useHomeFeed();
  const navigate = useUI((s) => s.navigate);

  const artistSections = useMemo(() => {
    const out: typeof sections = [];
    const seenKeys = new Set<string>();
    const seenArtistIds = new Set<string>();
    for (const sec of sections) {
      if (sec.kind !== "more-like" || sec.items.length === 0) continue;
      const artistId = sec.eyebrow?.artistId?.trim();
      if (artistId && seenArtistIds.has(artistId)) continue;
      const key = primaryArtistKey(sec.eyebrow?.name ?? sec.title);
      if (key && seenKeys.has(key)) continue;
      if (artistId) seenArtistIds.add(artistId);
      if (key) seenKeys.add(key);
      out.push(sec);
      if (out.length >= maxArtists) break;
    }
    return out;
  }, [sections, maxArtists]);

  if (artistSections.length === 0) return null;

  return (
    <ErrorBoundary>
      <>
        {artistSections.map((sec) => {
          const eyebrow = sec.eyebrow
            ? {
                label: "Because you listened to",
                name: sec.eyebrow.name,
                thumb: sec.eyebrow.thumb ?? undefined,
                artistId: sec.eyebrow.artistId,
              }
            : undefined;
          const openArtist = () => {
            useHomeEngagement.getState().tap(sec.kind);
            if (sec.eyebrow?.artistId) {
              navigate({ name: "artist", param: sec.eyebrow.artistId });
            } else {
              useUI.getState().setSearchQuery(sec.eyebrow?.name ?? sec.title);
              navigate({ name: "search" });
            }
          };

          return (
            <View key={sec.id} style={styles.section}>
              <SectionHeader
                title={sec.title}
                eyebrow={eyebrow}
                onEyebrowPress={openArtist}
                onSeeAll={openArtist}
              />
              <HorizontalShelf
                data={sec.items}
                itemWidth={152}
                keyExtractor={(item, i) => `${sec.id}-${item.style}-${i}`}
                renderItem={({ item }) => {
                  switch (item.style) {
                    case "track":
                      return <SongCard track={item.track} menu={() => homeTrackMenu(item.track)} />;
                    case "album":
                      return <AlbumCard album={item.album} />;
                    case "artist":
                      return <ArtistCard artist={item.artist} />;
                    case "mix":
                      return <MixCard item={item} />;
                    case "side":
                      return <SideCard item={item} />;
                    case "radio":
                      return <RadioCard item={item} />;
                    default:
                      return null;
                  }
                }}
              />
            </View>
          );
        })}
      </>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
});
