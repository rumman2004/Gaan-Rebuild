/**
 * HeroSection — unified wrapper exposing `variant="accordion" | "carousel"` and `autoplayOnSelect`,
 * handling loading skeletons, empty state, error retry state, pagination dots, and real playback routing.
 */
import React, { useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Sparkles } from "lucide-react-native";
import { playAlbum, playPlaylist } from "../../services/actions";
import { playSource } from "../../services/recs/playback";
import { usePlayer } from "../../store/player";
import { useUI } from "../../store/ui";
import { SPACING, TOUCH_TARGET_MIN, useTheme } from "../../theme";
import { SectionHeader } from "../layout/SectionHeader";
import { EmptyState, ErrorState } from "../primitives";
import { HeroSkeleton } from "../ui/Skeleton";
import { AccordionGallery } from "./AccordionGallery";
import { CarouselGallery } from "./CarouselGallery";
import type { HeroItem } from "./types";

export interface HeroSectionProps {
  title?: string;
  subtitle?: string;
  items: HeroItem[];
  variant?: "accordion" | "carousel";
  autoplayOnSelect?: boolean;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSeeAll?: () => void;
  height?: number;
}

export function HeroSection({
  title = "Picked for right now",
  subtitle,
  items,
  variant = "accordion",
  autoplayOnSelect = false,
  loading = false,
  error = null,
  onRetry,
  onSeeAll,
  height = 272,
}: HeroSectionProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const navigate = useUI((s) => s.navigate);
  const [activeIndex, setActiveIndex] = useState(0);

  const playHeroItem = (item: HeroItem) => {
    if (item.source) {
      void playSource(item.source);
      return;
    }
    if (item.track) {
      void usePlayer.getState().playTrack(item.track);
      return;
    }
    if (item.album) {
      void playAlbum(item.album.id);
      return;
    }
    if (item.playlist) {
      void playPlaylist(item.playlist.id);
    }
  };

  const openHeroItem = (item: HeroItem) => {
    if (item.album) {
      navigate({ name: "album", param: item.album.id });
    } else if (item.playlist) {
      navigate({ name: "ytplaylist", param: item.playlist.id });
    } else {
      playHeroItem(item);
    }
  };

  const handleChangeIndex = (next: number) => {
    setActiveIndex(next);
    if (autoplayOnSelect && items[next]) {
      playHeroItem(items[next]!);
    }
  };

  if (loading) {
    return <HeroSkeleton height={height} />;
  }

  if (error) {
    return (
      <View style={styles.section}>
        <SectionHeader title={title} subtitle={subtitle} onSeeAll={onSeeAll} />
        <ErrorState title="Could not load highlights" body={error} onRetry={onRetry} />
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeader title={title} subtitle={subtitle} onSeeAll={onSeeAll} />
        <EmptyState
          icon={Sparkles}
          title="Fresh picks appear after a few plays"
          body="Listen to a track or explore genres to populate your hero showcase."
          style={{ paddingVertical: 20 }}
        />
      </View>
    );
  }

  const maxVisibleAccordion = width >= 980 ? 6 : width >= 680 ? 5 : 4;
  const maxIndex = variant === "accordion" ? Math.min(items.length, maxVisibleAccordion) - 1 : Math.min(items.length, 8) - 1;
  const clampedActive = Math.max(0, Math.min(activeIndex, Math.max(0, maxIndex)));
  const dotCount = variant === "accordion" ? Math.min(items.length, maxVisibleAccordion) : Math.min(items.length, 8);

  return (
    <View style={styles.section} accessibilityRole="summary">
      <SectionHeader title={title} subtitle={subtitle} onSeeAll={onSeeAll} />

      {variant === "carousel" ? (
        <CarouselGallery
          items={items.slice(0, 8)}
          activeIndex={clampedActive}
          onChangeIndex={handleChangeIndex}
          onPlayItem={playHeroItem}
          onOpenItem={openHeroItem}
          height={height}
        />
      ) : (
        <AccordionGallery
          items={items}
          activeIndex={clampedActive}
          onChangeIndex={handleChangeIndex}
          onPlayItem={playHeroItem}
          onOpenItem={openHeroItem}
          height={height}
        />
      )}

      {dotCount > 1 ? (
        <View style={styles.dotsRow}>
          {Array.from({ length: dotCount }).map((_, idx) => {
            const on = idx === clampedActive;
            return (
              <Pressable
                key={idx}
                onPress={() => handleChangeIndex(idx)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Show recommendation ${idx + 1} of ${dotCount}`}
                accessibilityState={{ selected: on }}
                style={styles.dotHit}
              >
                <View
                  style={[
                    styles.dot,
                    {
                      width: on ? 18 : 6,
                      backgroundColor: on ? theme.accent : theme.inkGhost,
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  dotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    gap: 2,
  },
  dotHit: {
    minWidth: 22,
    minHeight: Math.min(32, TOUCH_TARGET_MIN),
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
});
