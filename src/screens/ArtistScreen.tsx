/**
 * Artist Profile Screen — ported from SOURCE src/views/ArtistView.tsx.
 */
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Check, Heart, ListPlus, MoreHorizontal, Play, Shuffle, User } from "lucide-react-native";
import { AlbumCard, ArtistCard, PlaylistCardView, TrackCard } from "../components/Cards";
import { Btn, ErrorState, ListSkeleton, Shelf, ShelfScroller, ShelfSkeleton } from "../components/primitives";
import { TrackList } from "../components/TrackList";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { getArtistPage } from "../services/musicService";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, useTheme } from "../theme";
import type { ArtistPageData } from "../types";
import { upgradeArtwork } from "../utils/artwork";
import { PAGE_TITLE_FONT_SIZES, titleStep } from "../utils/format";

const MAX_ARTIST_SONGS = 20;

export function ArtistScreen({ artistId }: { artistId: string }) {
  const theme = useTheme();
  const [data, setData] = useState<ArtistPageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [showAllTop, setShowAllTop] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const playQueue = usePlayer((s) => s.playQueue);
  const { contentBottomPadding } = useFloatingInsets();
  const followed = useLibrary((s) => s.followedArtists.some((a) => a.id === artistId));

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setShowAllTop(false);
    setAboutExpanded(false);
    void getArtistPage(artistId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [artistId, nonce]);

  if (error) {
    return (
      <ErrorState
        title="Couldn't load this artist"
        body="This is usually a connection hiccup. Give it another try."
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  }

  if (!data) {
    return (
      <ScrollView contentContainerStyle={{ paddingTop: 20 }}>
        <ShelfSkeleton />
        <ListSkeleton rows={6} />
      </ScrollView>
    );
  }

  const { artist, description, subscriberCount, monthlyListeners, songs, shelves } = data;
  const top = songs.slice(0, MAX_ARTIST_SONGS);
  const shownSongs = showAllTop ? top : top.slice(0, 5);
  const photoUri = upgradeArtwork(artist.thumb, 1088);

  const toggleFollow = () => {
    const lib = useLibrary.getState();
    if (followed) {
      lib.unfollowArtist(artist.id);
      useUI.getState().toast("Unfollowed artist", "info");
    } else {
      lib.followArtist({ id: artist.id, name: artist.name, thumb: artist.thumb });
      useUI.getState().toast("Added to your library", "success");
    }
  };

  const openMenu = () => {
    useUI.getState().openContextMenu(0, 0, [
      { subject: { title: artist.name, subtitle: "Artist", thumb: artist.thumb, round: true } },
      {
        label: "Add top songs to queue",
        icon: ListPlus,
        disabled: !top.length,
        action: () => {
          usePlayer.getState().addToQueue(top);
          useUI.getState().toast(`Added ${top.length} songs to queue`);
        },
      },
      {
        label: followed ? "Unfollow artist" : "Follow artist",
        icon: Heart,
        separatorBefore: true,
        action: toggleFollow,
      },
    ]);
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      {/* Full-bleed Photo Hero */}
      <View style={[styles.hero, { backgroundColor: theme.elevated }]}>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={220} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallback]}>
            <User size={56} color={theme.inkGhost} />
          </View>
        )}
        <LinearGradient
          colors={["rgba(13,13,15,0.16)", "rgba(13,13,15,0.52)", theme.surface]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.heroBody}>
          <Text style={[styles.name, { fontSize: PAGE_TITLE_FONT_SIZES[titleStep(artist.name)] + 4 }]}>
            {artist.name}
          </Text>

          {(subscriberCount || monthlyListeners) && (
            <View style={styles.statChips}>
              {!!monthlyListeners && (
                <View style={styles.statChip}>
                  <Text style={styles.statChipText}>{monthlyListeners}</Text>
                </View>
              )}
              {!!subscriberCount && (
                <View style={styles.statChip}>
                  <Text style={styles.statChipText}>{subscriberCount}</Text>
                </View>
              )}
            </View>
          )}

          <View style={styles.actions}>
            <Btn variant="white" icon={Play} disabled={!top.length} onPress={() => playQueue(top, 0, artistId)}>
              Play
            </Btn>
            <Btn
              variant="glass"
              icon={Shuffle}
              disabled={!top.length}
              onPress={() => {
                usePlayer.setState({ shuffle: true });
                playQueue(top, Math.floor(Math.random() * top.length), artistId);
              }}
            >
              Shuffle
            </Btn>
            <Btn variant="glass" icon={followed ? Check : Heart} onPress={toggleFollow}>
              {followed ? "Following" : "Follow"}
            </Btn>
            <Btn variant="glass" icon={MoreHorizontal} onPress={openMenu}>
              More
            </Btn>
          </View>
        </View>
      </View>

      {!!description && (
        <View style={styles.aboutBox}>
          <Text style={[styles.sectionHead, { color: theme.inkHi }]}>About {artist.name}</Text>
          <Pressable onPress={() => setAboutExpanded((v) => !v)}>
            <Text style={[styles.aboutText, { color: theme.inkDim }]} numberOfLines={aboutExpanded ? undefined : 3}>
              {description}
            </Text>
            <Text style={{ marginTop: 4, fontSize: 13, fontWeight: "700", color: theme.accent }}>
              {aboutExpanded ? "Show less" : "Read more"}
            </Text>
          </Pressable>
        </View>
      )}

      {top.length > 0 && (
        <View style={{ marginBottom: 22 }}>
          <Shelf
            title="Top songs"
            action={
              top.length > 5 ? (
                <Btn variant="ghost" size="sm" onPress={() => setShowAllTop((v) => !v)}>
                  {showAllTop ? "Show less" : `Show all (${top.length})`}
                </Btn>
              ) : undefined
            }
          >
            <TrackList tracks={shownSongs} onPlay={(i) => playQueue(top, i, artistId)} from={artistId} />
          </Shelf>
        </View>
      )}

      {shelves.map((shelf, sIdx) => (
        <Shelf key={`${shelf.title}-${sIdx}`} title={shelf.title}>
          <ShelfScroller>
            {shelf.items.map((it, idx) => {
              if (it.kind === "album" && it.album) return <AlbumCard key={`${it.album.id}-${idx}`} album={it.album} />;
              if (it.kind === "artist" && it.artist) return <ArtistCard key={`${it.artist.id}-${idx}`} artist={it.artist} />;
              if (it.kind === "playlist" && it.playlist) {
                return <PlaylistCardView key={`${it.playlist.id}-${idx}`} playlist={it.playlist} />;
              }
              if (it.kind === "track" && it.track) return <TrackCard key={`${it.track.id}-${idx}`} track={it.track} />;
              return null;
            })}
          </ShelfScroller>
        </Shelf>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  hero: {
    minHeight: 330,
    justifyContent: "flex-end",
    position: "relative",
    overflow: "hidden",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  heroBody: {
    paddingHorizontal: 18,
    paddingTop: 150,
    paddingBottom: 20,
    gap: 8,
  },
  name: {
    color: "#ffffff",
    fontWeight: "900",
    letterSpacing: -1,
  },
  statChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  statChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  statChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "rgba(255,255,255,0.88)",
  },
  actions: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  aboutBox: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6,
  },
  sectionHead: {
    fontSize: 17,
    fontWeight: "800",
  },
  aboutText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
});
