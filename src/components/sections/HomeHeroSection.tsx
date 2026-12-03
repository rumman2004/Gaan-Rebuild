/**
 * HomeHeroSection — feeds real recommendation picks (tracks, new releases, crates, mixes)
 * from useHomeFeed() & library listening context into HeroSection (accordion default or carousel).
 */
import React, { useMemo } from "react";
import { reloadHomeFeed, useHomeFeed } from "../../services/recs/feed";
import { useAIHomePicks } from "../../services/aiHomeCurator";
import { useLibrary } from "../../store/library";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import type { SectionItem } from "../../services/recs/sections";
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

export function HomeHeroSection({
  variant = "accordion",
  autoplayOnSelect = false,
}: {
  variant?: "accordion" | "carousel";
  autoplayOnSelect?: boolean;
}) {
  const { sections, profile } = useHomeFeed();
  const aiPicks = useAIHomePicks((s) => s.picks);
  const aiHomeEnabled = useSettings((s) => s.aiHomeRecs);
  const liked = useLibrary((s) => s.liked);
  const history = useLibrary((s) => s.history);
  const navigate = useUI((s) => s.navigate);

  const heroItems = useMemo<HeroItem[]>(() => {
    const out: HeroItem[] = [];
    const seen = new Set<string>();
    const add = (it: HeroItem | null) => {
      if (!it || !it.thumb || seen.has(it.id)) return;
      seen.add(it.id);
      out.push(it);
    };

    if (aiHomeEnabled && aiPicks.length > 0) {
      for (const pick of aiPicks.slice(0, 2)) {
        add({
          id: `hero-track-${pick.track.id}`,
          kind: "track",
          title: pick.track.title,
          subtitle: pick.reason ? `${pick.track.artist} · ${pick.reason}` : pick.track.artist,
          badge: "AI Pick",
          thumb: pick.track.thumb,
          track: pick.track,
        });
      }
    }

    const prioritizedIds = ["recommended-today", "new-from-your-artists", "your-mixes", "heavy-rotation", "jump-back-in"];
    for (const secId of prioritizedIds) {
      const sec = sections.find((s) => s.id === secId);
      if (!sec) continue;
      for (const item of sec.items) {
        if (out.length >= 6) break;
        add(toHeroItem(item, secId === "new-from-your-artists" ? "New Release" : undefined));
      }
      if (out.length >= 6) break;
    }

    // Fallback to live YouTube Music home shelves when personal feed hasn't accumulated yet.
    for (const sec of sections) {
      if (out.length >= 6) break;
      if (sec.layout === "yt-shelf" && sec.shelf) {
        for (const it of sec.shelf.items) {
          if (out.length >= 6) break;
          if (it.kind === "track" && it.track) {
            add({
              id: `hero-yt-t-${it.track.id}`,
              kind: "track",
              title: it.track.title,
              subtitle: it.track.artist,
              badge: "Recommended",
              thumb: it.track.thumb,
              track: it.track,
            });
          } else if (it.kind === "album" && it.album) {
            add({
              id: `hero-yt-a-${it.album.id}`,
              kind: "album",
              title: it.album.title,
              subtitle: it.album.artist,
              badge: "Album",
              thumb: it.album.thumb,
              album: it.album,
            });
          } else if (it.kind === "playlist" && it.playlist) {
            add({
              id: `hero-yt-p-${it.playlist.id}`,
              kind: "playlist",
              title: it.playlist.title,
              subtitle: it.playlist.subtitle ?? "Featured playlist",
              badge: "Playlist",
              thumb: it.playlist.thumb,
              playlist: it.playlist,
            });
          }
        }
      }
    }

    // Final local fallback if user is completely offline with existing history/likes
    if (out.length < 3) {
      for (const t of [...history, ...liked]) {
        if (out.length >= 6) break;
        if (!t.thumb) continue;
        add({
          id: `hero-lib-${t.id}`,
          kind: "track",
          title: t.title,
          subtitle: t.artist,
          badge: "Your Library",
          thumb: t.thumb,
          track: t,
        });
      }
    }

    return out;
  }, [sections, aiPicks, aiHomeEnabled, liked, history]);

  const isLoading = !profile && sections.length === 0 && heroItems.length === 0;
  if (!isLoading && heroItems.length === 0) return null;

  return (
    <HeroSection
      title="Featured picks"
      subtitle="Hand-picked from what moves you"
      items={heroItems}
      variant={variant}
      autoplayOnSelect={autoplayOnSelect}
      loading={isLoading}
      onRetry={() => reloadHomeFeed()}
      onSeeAll={() => navigate({ name: "explore" })}
    />
  );
}
