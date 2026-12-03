/**
 * Curated Playlists Shelf & Full-Grid Browser ("Playlists for you").
 * Replaces cramped overlapping cards with an editorial horizontal card shelf,
 * dynamic vibe filters derived from the real playlist set, tactile quick-play buttons,
 * and a 2-column searchable modal for browsing the full collection cleanly.
 */
import React, { useMemo, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Search, Sparkles, X } from "lucide-react-native";
import { browseMenuItems, playPlaylist } from "../services/actions";
import { tintHoverHandlers, useUI } from "../store/ui";
import { RADII, SHADOWS, SPACING, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { PlaylistCard as RemotePlaylistCard } from "../types";
import { upgradeArtwork } from "../utils/artwork";
import { FitText } from "./FitText";
import { SectionHeader } from "./layout/SectionHeader";
import { Artwork, PlayOverlay } from "./primitives";

const CARD_WIDTH = 168;
const CARD_GAP = 12;

interface VibeMatcher {
  label: string;
  pattern: RegExp;
}

const VIBE_MATCHERS: VibeMatcher[] = [
  { label: "Bollywood", pattern: /\b(bollywood|hindi|desi|sangeet|punjabi|filmi|indipop)\b/i },
  { label: "Chill", pattern: /\b(chill|lofi|lo-fi|acoustic|unplugged|soft|night|calm|relax|easy)\b/i },
  { label: "Romance", pattern: /\b(love|romanc|ishq|pyar|dil|heart|sufi|soul|melod)\b/i },
  { label: "Party & Dance", pattern: /\b(party|dance|club|fire|beats|workout|gym|hype|pump|bass)\b/i },
  { label: "90s & Retro", pattern: /\b(90s|80s|70s|retro|classic|evergreen|gold|old|vintage)\b/i },
];

const EditorialPlaylistTile = React.memo(function EditorialPlaylistTile({
  playlist,
  width,
  badge,
  onOpen,
}: {
  playlist: RemotePlaylistCard;
  width: number;
  badge?: string | null;
  onOpen: (p: RemotePlaylistCard) => void;
}) {
  const theme = useTheme();
  const artworkUri = upgradeArtwork(playlist.thumb, 544);
  const tint = tintHoverHandlers(artworkUri);

  const handlePlay = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    void playPlaylist(playlist.id);
  };

  const handleLongPress = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    const items = browseMenuItems({
      browseId: playlist.id,
      title: playlist.title,
      subtitle: playlist.subtitle ?? "",
      thumb: playlist.thumb,
      type: "playlist",
    });
    if (items.length) useUI.getState().openContextMenu(0, 0, items);
  };

  return (
    <Pressable
      onPress={() => onOpen(playlist)}
      onLongPress={handleLongPress}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open playlist ${playlist.title}`}
      style={({ pressed }) => [styles.card, { width, opacity: pressed ? 0.86 : 1 }]}
    >
      <View
        style={[
          styles.artBox,
          SHADOWS.md,
          {
            width,
            height: width,
            borderRadius: RADII.lg,
            backgroundColor: theme.elevated,
            borderColor: theme.hairlineColor,
          },
        ]}
      >
        <Artwork src={artworkUri} size={width} radius={RADII.lg} iconSize={30} targetPx={544} />

        <LinearGradient
          pointerEvents="none"
          colors={["transparent", "rgba(0,0,0,0.48)"]}
          style={styles.bottomScrim}
        />

        {badge ? (
          <View style={styles.badgePill}>
            <Sparkles size={10} color="#ffffff" />
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}

        <View style={styles.playPin}>
          <PlayOverlay onPress={handlePlay} title={`Play ${playlist.title}`} />
        </View>
      </View>

      <View style={styles.meta}>
        <FitText lines={2} text={playlist.title} style={[styles.title, { color: theme.inkHi }]} />
        {!!playlist.subtitle && (
          <Text style={[styles.subtitle, { color: theme.inkDim }]} numberOfLines={2}>
            {playlist.subtitle}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

export function Crate({ title, playlists }: { title: string; playlists: RemotePlaylistCard[] }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const { width: screenWidth } = useWindowDimensions();

  const [selectedVibe, setSelectedVibe] = useState<string>("All");
  const [browserOpen, setBrowserOpen] = useState(false);
  const [query, setQuery] = useState("");

  const availableVibes = useMemo(() => {
    const matched = VIBE_MATCHERS.filter((matcher) => {
      const count = playlists.filter((p) =>
        matcher.pattern.test(`${p.title} ${p.subtitle ?? ""}`)
      ).length;
      return count >= 2;
    }).map((m) => m.label);
    return matched.length >= 2 ? ["All", ...matched] : [];
  }, [playlists]);

  const activeVibe = availableVibes.includes(selectedVibe) ? selectedVibe : "All";

  const filteredPlaylists = useMemo(() => {
    if (activeVibe === "All") return playlists;
    const matcher = VIBE_MATCHERS.find((m) => m.label === activeVibe);
    if (!matcher) return playlists;
    return playlists.filter((p) => matcher.pattern.test(`${p.title} ${p.subtitle ?? ""}`));
  }, [playlists, activeVibe]);

  const modalSearched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.subtitle ?? "").toLowerCase().includes(q)
    );
  }, [playlists, query]);

  const openPlaylist = (p: RemotePlaylistCard) => {
    setBrowserOpen(false);
    navigate({ name: "ytplaylist", param: p.id });
  };

  const gridCardWidth = Math.max(140, Math.floor((screenWidth - SPACING.lg * 2 - 12) / 2));

  return (
    <View style={styles.section}>
      <SectionHeader
        title={title}
        subtitle={`${playlists.length} taste-matched mixes & artist spotlights`}
        actionLabel={`All ${playlists.length}`}
        onSeeAll={() => setBrowserOpen(true)}
      />

      {availableVibes.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
          style={styles.chipsRow}
        >
          {availableVibes.map((vibe) => {
            const active = vibe === activeVibe;
            return (
              <Pressable
                key={vibe}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => undefined);
                  setSelectedVibe(vibe);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? theme.primary : theme.elevated,
                    borderColor: active ? theme.primary : theme.hairlineColor,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: active ? theme.onPrimary : theme.inkDim },
                  ]}
                >
                  {vibe}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <FlatList
        horizontal
        data={filteredPlaylists}
        keyExtractor={(item, idx) => `${item.id}-${idx}`}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={{ width: CARD_GAP }} />}
        snapToInterval={CARD_WIDTH + CARD_GAP}
        decelerationRate="fast"
        initialNumToRender={5}
        maxToRenderPerBatch={6}
        windowSize={5}
        getItemLayout={(_, index) => ({
          length: CARD_WIDTH + CARD_GAP,
          offset: (CARD_WIDTH + CARD_GAP) * index,
          index,
        })}
        renderItem={({ item, index }) => (
          <EditorialPlaylistTile
            playlist={item}
            width={CARD_WIDTH}
            badge={activeVibe === "All" && index < 3 ? `Pick #${index + 1}` : null}
            onOpen={openPlaylist}
          />
        )}
      />

      <Modal
        visible={browserOpen}
        animationType="slide"
        onRequestClose={() => setBrowserOpen(false)}
      >
        <SafeAreaView style={[styles.modalRoot, { backgroundColor: theme.base }]}>
          <View style={[styles.modalHeader, { borderBottomColor: theme.hairlineColor }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: theme.inkHi }]}>{title}</Text>
              <Text style={[styles.modalSub, { color: theme.inkDim }]}>
                {playlists.length} curated mixes based on your listening
              </Text>
            </View>
            <Pressable
              onPress={() => setBrowserOpen(false)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close playlist browser"
              style={styles.modalCloseBtn}
            >
              <X size={22} color={theme.inkHi} />
            </Pressable>
          </View>

          <View
            style={[
              styles.searchWrap,
              {
                backgroundColor: theme.elevated,
                borderColor: theme.hairlineColor,
              },
            ]}
          >
            <Search size={16} color={theme.inkDim} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Filter playlists by mood, genre, or artist"
              placeholderTextColor={theme.inkGhost}
              style={[styles.searchInput, { color: theme.inkHi }]}
              autoCorrect={false}
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery("")} hitSlop={8}>
                <X size={16} color={theme.inkDim} />
              </Pressable>
            )}
          </View>

          <FlatList
            data={modalSearched}
            numColumns={2}
            keyExtractor={(item, idx) => `all-${item.id}-${idx}`}
            contentContainerStyle={styles.gridContent}
            columnWrapperStyle={styles.gridRow}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <EditorialPlaylistTile
                playlist={item}
                width={gridCardWidth}
                onOpen={openPlaylist}
              />
            )}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.md,
  },
  chipsRow: {
    marginBottom: 12,
  },
  chipsScroll: {
    paddingHorizontal: SPACING.lg,
    gap: 8,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 13,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  listContent: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 2,
  },
  card: {
    flexShrink: 0,
  },
  artBox: {
    position: "relative",
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  bottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 60,
  },
  badgePill: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(0,0,0,0.62)",
  },
  badgeText: {
    color: "#ffffff",
    fontSize: 10.5,
    fontWeight: "700",
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
  },
  meta: {
    marginTop: 8,
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    fontWeight: "700",
    lineHeight: 19,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "800",
  },
  modalSub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  modalCloseBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: SPACING.lg,
    marginVertical: 12,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  gridContent: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: 32,
    gap: 18,
  },
  gridRow: {
    gap: 12,
  },
});
