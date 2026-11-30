/**
 * Mood / Genre Category Screen — ported from SOURCE src/views/MoodView.tsx.
 * Features GAAN category mix turntable hero, top tracks list, Playlist Crate, and Albums grid.
 */
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Play, Shuffle } from "lucide-react-native";
import { AlbumCard, ArtistCard } from "../components/Cards";
import { Crate } from "../components/Crate";
import { Artwork, Btn, ListSkeleton, Shelf, ShelfScroller } from "../components/primitives";
import { TrackList } from "../components/TrackList";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { getMoodPage, getPlaylistPage } from "../services/musicService";
import { usePlayer } from "../store/player";
import { RADII, useTheme } from "../theme";
import type { Album, Artist, MoodPage, PlaylistCard, Track } from "../types";
import { buildMix } from "../utils/moodMix";
import { MOOD_BROWSE_ID, moodByParams } from "./ExploreScreen";

const MIX_SOURCES = 3;
const UP_FIRST = 10;

export function MoodScreen({ params }: { params: string }) {
  const theme = useTheme();
  const playQueue = usePlayer((s) => s.playQueue);
  const { contentBottomPadding } = useFloatingInsets();
  const meta = moodByParams(params);

  const [page, setPage] = useState<MoodPage | null>(null);
  const [mix, setMix] = useState<Track[]>([]);
  const [mixing, setMixing] = useState(true);
  const [showAllSongs, setShowAllSongs] = useState(false);

  useEffect(() => {
    let alive = true;
    setPage(null);
    setMix([]);
    setMixing(true);
    setShowAllSongs(false);

    void getMoodPage(MOOD_BROWSE_ID, params)
      .then(async (p) => {
        if (!alive) return;
        setPage(p);
        const songs: Track[] = [];
        const playlists: PlaylistCard[] = [];
        for (const s of p.shelves) {
          for (const it of s.items) {
            if (it.kind === "track" && it.track) songs.push(it.track);
            else if (it.kind === "playlist" && it.playlist) playlists.push(it.playlist);
          }
        }
        const lists = await Promise.all(
          playlists.slice(0, MIX_SOURCES).map((pl) =>
            getPlaylistPage(pl.id)
              .then((r) => r.tracks ?? [])
              .catch(() => [] as Track[])
          )
        );
        if (!alive) return;
        setMix(buildMix(songs.length ? [songs, ...lists] : lists));
        setMixing(false);
      })
      .catch(() => {
        if (alive) setMixing(false);
      });

    return () => {
      alive = false;
    };
  }, [params]);

  const { playlists, albums, artists } = useMemo(() => {
    const p: PlaylistCard[] = [];
    const al: Album[] = [];
    const ar: Artist[] = [];
    for (const s of page?.shelves ?? []) {
      for (const it of s.items) {
        if (it.kind === "playlist" && it.playlist) p.push(it.playlist);
        else if (it.kind === "album" && it.album) al.push(it.album);
        else if (it.kind === "artist" && it.artist) ar.push(it.artist);
      }
    }
    return { playlists: p, albums: al, artists: ar };
  }, [page]);

  const title = page?.title || meta?.title || "Moods & genres";
  const color = meta?.color ?? "#5b4bd6";
  const shownMix = showAllSongs ? mix : mix.slice(0, UP_FIRST);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      {/* Category Header */}
      <View style={[styles.hero, { backgroundColor: color }]}>
        <View style={[StyleSheet.absoluteFill, styles.heroScrim]} />
        <View style={styles.heroInner}>
          {!!meta?.section && <Text style={styles.eyebrow}>{meta.section.toUpperCase()}</Text>}
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.metaLine}>
            {mix.length > 0
              ? `GAAN mix from its top playlists · ${mix.length} songs`
              : mixing
              ? "Mixing its top playlists…"
              : "Browse playlists & releases"}
          </Text>
          {mix.length > 0 && (
            <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
              <Btn variant="white" icon={Play} onPress={() => playQueue(mix, 0)}>
                Play mix
              </Btn>
              <Btn
                variant="glass"
                icon={Shuffle}
                onPress={() => {
                  usePlayer.setState({ shuffle: true });
                  playQueue(mix, Math.floor(Math.random() * mix.length));
                }}
              >
                Shuffle
              </Btn>
            </View>
          )}
        </View>
        {mix[0]?.thumb && (
          <View style={styles.heroArt}>
            <Artwork src={mix[0].thumb} size={96} radius={14} />
          </View>
        )}
      </View>

      {!page ? (
        <View style={{ paddingTop: 20 }}>
          <ListSkeleton rows={6} />
        </View>
      ) : (
        <View style={{ paddingTop: 18 }}>
          {mix.length > 0 && (
            <View style={{ marginBottom: 24 }}>
              <Shelf
                title="Mix tracks"
                action={
                  mix.length > UP_FIRST ? (
                    <Btn variant="ghost" size="sm" onPress={() => setShowAllSongs((v) => !v)}>
                      {showAllSongs ? "Show less" : `Show all (${mix.length})`}
                    </Btn>
                  ) : undefined
                }
              >
                <TrackList tracks={shownMix} onPlay={(i) => playQueue(mix, i)} />
              </Shelf>
            </View>
          )}

          {playlists.length > 0 && <Crate title="Playlists" playlists={playlists} />}

          {albums.length > 0 && (
            <Shelf title="Albums & Releases">
              <ShelfScroller>
                {albums.map((a, i) => (
                  <AlbumCard key={`${a.id}-${i}`} album={a} />
                ))}
              </ShelfScroller>
            </Shelf>
          )}

          {artists.length > 0 && (
            <Shelf title="Featured Artists">
              <ShelfScroller>
                {artists.map((ar, i) => (
                  <ArtistCard key={`${ar.id}-${i}`} artist={ar} />
                ))}
              </ShelfScroller>
            </Shelf>
          )}

          {!mix.length && !playlists.length && !albums.length && (
            <Text style={{ textAlign: "center", color: theme.inkDim, padding: 28 }}>
              Nothing found in this category right now.
            </Text>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  hero: {
    minHeight: 210,
    paddingHorizontal: 18,
    paddingTop: 24,
    paddingBottom: 22,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    position: "relative",
    overflow: "hidden",
  },
  heroScrim: {
    backgroundColor: "rgba(0,0,0,0.32)",
  },
  heroInner: {
    flex: 1,
    zIndex: 2,
  },
  eyebrow: {
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 1.4,
    color: "rgba(255,255,255,0.78)",
  },
  title: {
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -0.9,
    color: "#ffffff",
    marginTop: 4,
  },
  metaLine: {
    fontSize: 13.5,
    color: "rgba(255,255,255,0.82)",
    marginTop: 4,
  },
  heroArt: {
    zIndex: 2,
    borderRadius: RADII.md,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
});
