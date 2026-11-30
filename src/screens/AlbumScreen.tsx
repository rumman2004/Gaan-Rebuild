/**
 * Album Detail Screen — ported from SOURCE src/views/AlbumView.tsx.
 */
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Disc3, Download, ListPlus, MoreHorizontal, Play, Shuffle, User } from "lucide-react-native";
import { Btn, ErrorState, ListSkeleton, ShelfSkeleton } from "../components/primitives";
import { TrackList } from "../components/TrackList";
import { copyLink, queueAlbum } from "../services/actions";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { downloadAll } from "../services/downloadsOrchestrator";
import { getAlbum } from "../services/musicService";
import { youtubeAlbumLink } from "../services/playlistShare";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { useTheme } from "../theme";
import type { Album, Track } from "../types";
import { upgradeArtwork } from "../utils/artwork";
import { PAGE_TITLE_FONT_SIZES, shortTitle, titleSource, titleStep } from "../utils/format";
import { tripletToRgb, useArtworkPalette } from "../utils/palette";

export function AlbumScreen({ albumId }: { albumId: string }) {
  const theme = useTheme();
  const [data, setData] = useState<{ album: Album; tracks: Track[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [aboutExpanded, setAboutExpanded] = useState(false);

  const playQueue = usePlayer((s) => s.playQueue);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();
  const palette = useArtworkPalette(data?.album.thumb ?? null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setAboutExpanded(false);
    void getAlbum(albumId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [albumId, nonce]);

  if (error) {
    return (
      <ErrorState
        title="Couldn't load this album"
        body="Check your connection and try again."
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

  const { album, tracks } = data;
  const displayTitle = shortTitle(album.title);
  const sourceNote = titleSource(album.title);
  const meta = [
    album.releaseType ?? "Album",
    album.year,
    tracks.length ? `${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}` : "",
  ]
    .filter(Boolean)
    .join(" · ")
    .toUpperCase();

  const play = (shuffle: boolean) => {
    if (!tracks.length) return;
    if (shuffle) {
      usePlayer.setState({ shuffle: true });
      playQueue(tracks, Math.floor(Math.random() * tracks.length));
    } else {
      playQueue(tracks, 0);
    }
  };

  const openMenu = () => {
    useUI.getState().openContextMenu(0, 0, [
      { subject: { title: displayTitle, subtitle: album.artist, thumb: album.thumb } },
      {
        label: "Go to artist",
        icon: User,
        disabled: !album.artistId,
        action: () => album.artistId && navigate({ name: "artist", param: album.artistId }),
      },
      {
        label: "Add all to queue",
        icon: ListPlus,
        disabled: !tracks.length,
        action: () => void queueAlbum(albumId, false),
      },
      {
        label: "Download all",
        icon: Download,
        disabled: !tracks.length,
        action: () => downloadAll(tracks, `"${album.title}"`),
      },
      {
        label: "Copy link",
        action: () => void copyLink(youtubeAlbumLink(albumId)),
      },
    ]);
  };

  const coverUri = upgradeArtwork(album.thumb, 1088);
  const bg = tripletToRgb(palette.background);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { backgroundColor: bg, paddingBottom: contentBottomPadding }]}>
      <View style={styles.hero}>
        {coverUri ? (
          <Image source={{ uri: coverUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallback, { backgroundColor: theme.elevated }]}>
            <Disc3 size={52} color={theme.inkGhost} />
          </View>
        )}
        <LinearGradient
          colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0.55)", bg]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.heroBody}>
          <Text style={[styles.title, { fontSize: PAGE_TITLE_FONT_SIZES[titleStep(displayTitle)] }]} numberOfLines={3}>
            {displayTitle}
          </Text>
          {!!sourceNote && <Text style={styles.sourceTag}>From {sourceNote}</Text>}
          {album.artistId ? (
            <Pressable onPress={() => navigate({ name: "artist", param: album.artistId })} hitSlop={8}>
              <Text style={[styles.artistLink, { color: tripletToRgb(palette.accent) }]}>{album.artist}</Text>
            </Pressable>
          ) : (
            <Text style={[styles.artistLink, { color: tripletToRgb(palette.accent) }]}>{album.artist}</Text>
          )}
          <Text style={styles.metaText}>{meta}</Text>

          <View style={styles.actions}>
            <Btn variant="white" icon={Play} disabled={!tracks.length} onPress={() => play(false)}>
              Play
            </Btn>
            <Btn variant="glass" icon={Shuffle} disabled={!tracks.length} onPress={() => play(true)}>
              Shuffle
            </Btn>
            <Btn variant="glass" icon={MoreHorizontal} onPress={openMenu}>
              More
            </Btn>
          </View>
        </View>
      </View>

      {!!album.description && (
        <View style={styles.aboutSection}>
          <Text style={styles.aboutHeading}>About the album</Text>
          <Pressable onPress={() => setAboutExpanded((v) => !v)}>
            <Text style={styles.aboutBody} numberOfLines={aboutExpanded ? undefined : 3}>
              {album.description}
            </Text>
            <Text style={styles.readMore}>{aboutExpanded ? "Show less" : "Read more"}</Text>
          </Pressable>
        </View>
      )}

      <View style={{ paddingTop: 10 }}>
        <TrackList tracks={tracks} showAlbum={false} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
    minHeight: "100%",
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
    paddingHorizontal: 20,
    paddingTop: 168,
    paddingBottom: 18,
    alignItems: "center",
  },
  title: {
    color: "#ffffff",
    fontWeight: "900",
    letterSpacing: -0.8,
    textAlign: "center",
  },
  sourceTag: {
    marginTop: 4,
    fontSize: 12.5,
    color: "rgba(255,255,255,0.68)",
  },
  artistLink: {
    marginTop: 6,
    fontSize: 15.5,
    fontWeight: "700",
  },
  metaText: {
    marginTop: 4,
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: "rgba(255,255,255,0.72)",
  },
  actions: {
    marginTop: 16,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
  },
  aboutSection: {
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  aboutHeading: {
    fontSize: 16,
    fontWeight: "800",
    color: "#ffffff",
    marginBottom: 6,
  },
  aboutBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: "rgba(255,255,255,0.74)",
  },
  readMore: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: "700",
    color: "#ffffff",
  },
});
