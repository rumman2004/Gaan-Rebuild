/**
 * HomeHeroSection — recommendation-focused hero gallery feeding diverse AI picks,
 * personalized taste mixes, new releases, and YTM recommendations into HeroSection
 * with strict cover-art & artist deduplication so panels never duplicate or flicker.
 */
import React, { useMemo } from "react";
import { aiProviderBadgeLabel, useAIHomePicks } from "../../services/aiHomeCurator";
import { reloadHomeFeed, useHomeFeed } from "../../services/recs/feed";
import type { SectionItem } from "../../services/recs/sections";
import { useLibrary } from "../../store/library";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { resolveArtworkUri } from "../../utils/artwork";
import { HeroSection, type HeroItem } from "../hero";

function toHeroItem(item: SectionItem, badge?: string): HeroItem | null {
  if (item.style === "track") {
    return {
      id: `hero-track-${item.track.id}`,
      kind: "track",
      title: item.track.title,
      subtitle: item.track.artist,
      badge: badge ?? "For You",
      thumb: item.track.thumb,
      track: item.track,
    };
  }
  if (item.style === "album") {
    return {
      id: `hero-album-${item.album.id}`,
      kind: "album",
      title: item.album.title,
      subtitle: item.album.artist,
      badge: badge ?? item.album.releaseType ?? "Album",
      thumb: item.album.thumb,
      album: item.album,
    };
  }
  if (item.style === "mix") {
    return {
      id: `hero-mix-${item.id}`,
      kind: "mix",
      title: item.name,
      subtitle: item.caption,
      badge: badge ?? "Mix",
      thumb: item.thumb ?? "",
      source: item.source,
    };
  }
  return null;
}

function primaryArtistKey(text: string): string {
  return text.split(/,|&|\bfeat\.|\bft\.|\bwith\b/i)[0]?.trim().toLowerCase() ?? "";
}

export function HomeHeroSection({
  variant = "accordion",
  autoplayOnSelect = false,
}: {
  variant?: "accordion" | "carousel";
  autoplayOnSelect?: boolean;
}) {
  const { sections, profile } = useHomeFeed();
  const aiHome = useAIHomePicks();
  const aiHomeEnabled = useSettings((s) => s.aiHomeRecs);
  const liked = useLibrary((s) => s.liked);
  const history = useLibrary((s) => s.history);
  const navigate = useUI((s) => s.navigate);

  const heroItems = useMemo<HeroItem[]>(() => {
    const out: HeroItem[] = [];
    const seenIds = new Set<string>();
    const seenThumbs = new Set<string>();
    const seenTitleArtist = new Set<string>();
    const seenArtists = new Set<string>();

    const tryAdd = (it: HeroItem | null, enforceUniqueArtist: boolean): boolean => {
      if (!it || !it.thumb) return false;
      const resolvedThumb = resolveArtworkUri(it.thumb, 600) ?? it.thumb;
      const entityId = it.track?.id ?? it.album?.id ?? it.playlist?.id ?? it.id;
      const artistKey = primaryArtistKey(it.track?.artist ?? it.album?.artist ?? it.subtitle);
      const titleArtistKey = `${it.title.trim().toLowerCase()}::${artistKey}`;

      if (seenIds.has(entityId) || seenThumbs.has(resolvedThumb) || seenTitleArtist.has(titleArtistKey)) {
        return false;
      }
      if (enforceUniqueArtist && artistKey && seenArtists.has(artistKey)) {
        return false;
      }

      seenIds.add(entityId);
      seenThumbs.add(resolvedThumb);
      seenTitleArtist.add(titleArtistKey);
      if (artistKey) seenArtists.add(artistKey);
      out.push(it);
      return true;
    };

    const candidates: HeroItem[] = [];

    // 1. AI-curated tracks first
    if (aiHomeEnabled && aiHome.picks.length > 0) {
      for (const pick of aiHome.picks) {
        candidates.push({
          id: `hero-ai-${pick.track.id}`,
          kind: "track",
          title: pick.track.title,
          subtitle: pick.reason ? `${pick.track.artist} · ${pick.reason}` : pick.track.artist,
          badge: "AI Pick",
          thumb: pick.track.thumb,
          track: pick.track,
        });
      }
    }

    // 2. Recommendation & discovery sections (excluding recently-played jump-back-in so Hero stays fresh)
    const prioritizedIds = ["recommended-today", "new-from-your-artists", "your-mixes", "dust-off"];
    for (const secId of prioritizedIds) {
      const sec = sections.find((s) => s.id === secId);
      if (!sec) continue;
      for (const item of sec.items) {
        const mapped = toHeroItem(
          item,
          secId === "new-from-your-artists"
            ? "New Release"
            : secId === "recommended-today"
            ? "Recommended"
            : undefined
        );
        if (mapped) candidates.push(mapped);
      }
    }

    // 3. YTM recommendation shelves
    for (const sec of sections) {
      if (sec.layout === "yt-shelf" && sec.shelf) {
        for (const it of sec.shelf.items) {
          if (it.kind === "track" && it.track) {
            candidates.push({
              id: `hero-yt-t-${it.track.id}`,
              kind: "track",
              title: it.track.title,
              subtitle: it.track.artist,
              badge: "Recommended",
              thumb: it.track.thumb,
              track: it.track,
            });
          } else if (it.kind === "album" && it.album) {
            candidates.push({
              id: `hero-yt-a-${it.album.id}`,
              kind: "album",
              title: it.album.title,
              subtitle: it.album.artist,
              badge: "New Album",
              thumb: it.album.thumb,
              album: it.album,
            });
          } else if (it.kind === "playlist" && it.playlist) {
            candidates.push({
              id: `hero-yt-p-${it.playlist.id}`,
              kind: "playlist",
              title: it.playlist.title,
              subtitle: it.playlist.subtitle ?? "Curated mix",
              badge: "Mix",
              thumb: it.playlist.thumb,
              playlist: it.playlist,
            });
          }
        }
      }
    }

    // First pass: maximize artist diversity with unique covers
    for (const cand of candidates) {
      if (out.length >= 6) break;
      tryAdd(cand, true);
    }

    // Second pass: fill remaining slots only if < 4 items, still requiring unique cover & title
    if (out.length < 4) {
      for (const cand of candidates) {
        if (out.length >= 6) break;
        tryAdd(cand, false);
      }
    }

    // Offline fallback from likes/history with unique covers
    if (out.length < 3) {
      for (const t of [...liked, ...history]) {
        if (out.length >= 6) break;
        tryAdd(
          {
            id: `hero-lib-${t.id}`,
            kind: "track",
            title: t.title,
            subtitle: t.artist,
            badge: "Your Library",
            thumb: t.thumb,
            track: t,
          },
          false
        );
      }
    }

    return out;
  }, [sections, aiHome.picks, aiHomeEnabled, liked, history]);

  const isLoading = !profile && sections.length === 0 && heroItems.length === 0;
  if (!isLoading && heroItems.length === 0) return null;

  const badgeLabel = aiProviderBadgeLabel(aiHome.provider);
  const subtitle =
    aiHomeEnabled && badgeLabel && aiHome.picks.length > 0
      ? `Curated with ${badgeLabel} · Fresh picks for your taste`
      : "Fresh recommendations tailored to your listening taste";

  return (
    <HeroSection
      title="Recommended picks"
      subtitle={subtitle}
      items={heroItems}
      variant={variant}
      autoplayOnSelect={autoplayOnSelect}
      loading={isLoading}
      onRetry={() => reloadHomeFeed()}
      onSeeAll={() => navigate({ name: "explore" })}
    />
  );
}
