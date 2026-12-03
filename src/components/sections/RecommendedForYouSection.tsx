/**
 * RecommendedForYouSection — combines AI Home Curator suggestions (Gemini, Groq, NVIDIA NIM,
 * OpenRouter free models, Cohere, OpenAI) with personalized listening-history mixes & fallback shelves.
 */
import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { RefreshCw, Sparkles } from "lucide-react-native";
import { aiProviderBadgeLabel, curateHomePicks, useAIHomePicks } from "../../services/aiHomeCurator";
import { hasConfiguredAiProvider } from "../../services/aiRecs";
import { reloadHomeFeed, useHomeFeed } from "../../services/recs/feed";
import type { SectionItem } from "../../services/recs/sections";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { RADII, SPACING, useTheme } from "../../theme";
import { AlbumCard, ArtistCard, PlaylistCard, SongCard } from "../cards/index";
import { SectionHeader } from "../layout/SectionHeader";
import { homeTrackMenu, MixCard, RadioCard, SideCard } from "../recCards";
import { HorizontalShelf } from "./HorizontalShelf";

type RecShelfEntry =
  | (SectionItem & { note?: string; badge?: string })
  | { style: "yt-playlist"; id: string; playlist: NonNullable<import("../../types").HomeItem["playlist"]> };

function canonicalThumbKey(url?: string | null): string {
  if (!url) return "";
  return url
    .replace(/=w\d+-h\d+[^&?]*/gi, "")
    .replace(/=s\d+[^&?]*/gi, "")
    .split("?")[0]
    .trim();
}

export function RecommendedForYouSection() {
  const theme = useTheme();
  const { sections, profile } = useHomeFeed();
  const aiHome = useAIHomePicks();
  const aiHomeEnabled = useSettings((s) => s.aiHomeRecs);
  const navigate = useUI((s) => s.navigate);

  const todaySec = useMemo(() => sections.find((s) => s.id === "recommended-today"), [sections]);
  const mixesSec = useMemo(() => sections.find((s) => s.id === "your-mixes"), [sections]);
  const dustSec = useMemo(() => sections.find((s) => s.id === "dust-off"), [sections]);

  const items = useMemo<RecShelfEntry[]>(() => {
    const out: RecShelfEntry[] = [];
    const seenIds = new Set<string>();
    const seenThumbs = new Set<string>();
    const seenTitleArtist = new Set<string>();

    const trackAlreadySeen = (track: { id: string; title?: string; artist?: string; thumb?: string | null }) => {
      if (seenIds.has(track.id)) return true;
      const taKey = `${(track.title ?? "").trim().toLowerCase()}::${(track.artist ?? "").trim().toLowerCase()}`;
      if (taKey !== "::" && seenTitleArtist.has(taKey)) return true;
      const thumbKey = canonicalThumbKey(track.thumb);
      if (thumbKey && seenThumbs.has(thumbKey)) return true;
      seenIds.add(track.id);
      if (taKey !== "::") seenTitleArtist.add(taKey);
      if (thumbKey) seenThumbs.add(thumbKey);
      return false;
    };

    if (aiHomeEnabled && aiHome.picks.length > 0) {
      for (const p of aiHome.picks) {
        if (!p.track?.id || trackAlreadySeen(p.track)) continue;
        out.push({
          style: "track",
          track: p.track,
          note: p.reason,
          badge: "AI Pick",
        });
      }
    }

    const base: SectionItem[] = [
      ...(todaySec?.items ?? []),
      ...(mixesSec?.items ?? []),
      ...(dustSec?.items ?? []),
    ];
    for (const it of base) {
      if (it.style === "track" && trackAlreadySeen(it.track)) continue;
      out.push(it);
      if (out.length >= 20) break;
    }
    if (out.length > 0) return out;

    // Cold-start fallback from real YTM home feed items
    const ytFallback: RecShelfEntry[] = [];
    for (const s of sections) {
      if (s.layout === "yt-shelf" && s.shelf) {
        for (const it of s.shelf.items) {
          if (it.kind === "track" && it.track) ytFallback.push({ style: "track", track: it.track });
          else if (it.kind === "album" && it.album) ytFallback.push({ style: "album", album: it.album });
          else if (it.kind === "playlist" && it.playlist) {
            ytFallback.push({ style: "yt-playlist", id: it.playlist.id, playlist: it.playlist });
          }
          if (ytFallback.length >= 16) break;
        }
      }
      if (ytFallback.length >= 16) break;
    }
    return ytFallback;
  }, [aiHomeEnabled, aiHome.picks, todaySec, mixesSec, dustSec, sections]);

  const loading = !profile && sections.length === 0 && items.length === 0;
  if (!loading && items.length === 0) return null;

  const badgeLabel = aiProviderBadgeLabel(aiHome.provider);
  const canRefreshAi = aiHomeEnabled && hasConfiguredAiProvider();
  const title =
    aiHomeEnabled && aiHome.picks.length > 0 && aiHome.headline
      ? aiHome.headline
      : todaySec?.title ?? "Recommended for you";
  const subtitle =
    aiHomeEnabled && aiHome.picks.length > 0 && aiHome.subtitle
      ? aiHome.subtitle
      : todaySec?.subtitle ?? "Tailored to your listening taste";

  return (
    <View style={styles.section}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        rightSlot={
          canRefreshAi ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => undefined);
                void curateHomePicks(profile, { force: true });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Refresh AI recommendations"
              style={[
                styles.aiBadge,
                { backgroundColor: theme.elevated, borderColor: theme.hairlineColor },
              ]}
            >
              {aiHome.loading ? (
                <ActivityIndicator size="small" color={theme.accent} />
              ) : (
                <Sparkles size={12} color={theme.accent} />
              )}
              <Text style={[styles.aiBadgeText, { color: theme.inkHi }]} numberOfLines={1}>
                {badgeLabel ?? "AI Mix"}
              </Text>
              <RefreshCw size={11} color={theme.inkDim} />
            </Pressable>
          ) : undefined
        }
        onSeeAll={canRefreshAi ? undefined : () => navigate({ name: "explore" })}
      />
      <HorizontalShelf
        data={items}
        loading={loading}
        itemWidth={152}
        onRetry={() => reloadHomeFeed()}
        keyExtractor={(item, i) => {
          if (item.style === "track") return `rec-t-${item.track.id}-${i}`;
          if (item.style === "album") return `rec-al-${item.album.id}-${i}`;
          if (item.style === "artist") return `rec-ar-${item.artist.id}-${i}`;
          return `rec-${item.style}-${item.id}-${i}`;
        }}
        renderItem={({ item }) => {
          switch (item.style) {
            case "track":
              return (
                <SongCard
                  track={item.track}
                  note={"note" in item ? item.note : undefined}
                  badge={"badge" in item ? item.badge : undefined}
                  menu={() => homeTrackMenu(item.track)}
                />
              );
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
            case "yt-playlist":
              return <PlaylistCard playlist={item.playlist} />;
            default:
              return null;
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: SPACING.xl,
  },
  aiBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
    minHeight: 30,
  },
  aiBadgeText: {
    fontSize: 11.5,
    fontWeight: "700",
    maxWidth: 110,
  },
});
