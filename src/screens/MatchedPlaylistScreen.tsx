/**
 * Spotify / Text / File Matched Import Screen — ported from SOURCE src/views/MatchedPlaylistView.tsx.
 * Matches songs 4-concurrently against YouTube Music (useSongMatches) and lets user Play, Shuffle,
 * Retry Failed, Download All, or Save as a GAAN Library Playlist.
 */
import React, { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Download, ExternalLink, Heart, ListMusic, ListPlus, MoreHorizontal, Play, Plus, RotateCw, Shuffle } from "lucide-react-native";
import { SpotifyIcon } from "../components/BrandMark";
import { CollectionHero } from "../components/CollectionHero";
import { DownloadBadge } from "../components/TrackList";
import { Artwork, Btn, EqBars, ErrorState, ExplicitBadge, ListSkeleton } from "../components/primitives";
import { useSongMatches, type MatchState } from "../hooks/useSongMatches";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { trackMenuItems } from "../services/actions";
import { downloadAll } from "../services/downloadsOrchestrator";
import { pendingImport } from "../services/importSongs";
import { spotifyPlaylist } from "../services/spotify";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { errorMessage, spotifyUrl, useSpotify } from "../store/spotify";
import { useUI } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { ImportedPlaylist, ImportSong, Track } from "../types";
import { plural, shortTitle } from "../utils/format";

export function MatchedPlaylistScreen({
  spotifyId,
  importId = "",
}: {
  spotifyId: string | null;
  importId?: string;
}) {
  const theme = useTheme();
  const prefer = useSettings((s) => s.matchLanguage);
  const known = useSpotify((s) => (spotifyId === null ? undefined : s.playlists.find((p) => p.id === spotifyId)));
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  const playing = usePlayer((s) => s.playing);
  const liked = useLibrary((s) => s.liked);
  const { contentBottomPadding } = useFloatingInsets();

  const [playlist, setPlaylist] = useState<(ImportedPlaylist & { fromSpotify: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    if (spotifyId === null) {
      setPlaylist(pendingImport(importId));
      return;
    }
    setPlaylist(null);
    void spotifyPlaylist(spotifyId).then(
      (p) => live && setPlaylist({ ...p, fromSpotify: true }),
      (err: unknown) => live && setError(errorMessage(err, "Couldn't load this playlist."))
    );
    return () => {
      live = false;
    };
  }, [spotifyId, importId, reload]);

  const states = useSongMatches(playlist?.songs ?? null, prefer, attempt);

  if (error) {
    return <ErrorState title="Couldn't load this playlist" body={error} onRetry={() => setReload((n) => n + 1)} />;
  }

  if (spotifyId === null && !playlist) {
    return (
      <ErrorState
        title="Nothing to import"
        body="Use Create in Your Library to import a Spotify playlist link, CSV, or song list."
      />
    );
  }

  const loading = !playlist;
  const fromSpotify = playlist ? playlist.fromSpotify : true;
  const songs: ImportSong[] = playlist?.songs ?? [];
  const name = playlist?.name ?? known?.name ?? (spotifyId === "liked" ? "Liked Songs" : "Spotify playlist");

  const matched: Track[] = [];
  const matchedIdxForSong: number[] = [];
  let finding = 0;
  let missing = 0;
  let failed = 0;

  songs.forEach((_, i) => {
    const s = states[i];
    if (s?.state === "matched") {
      matchedIdxForSong[i] = matched.length;
      matched.push(s.track);
    } else if (!s || s.state === "matching") finding++;
    else if (s.state === "missing") missing++;
    else failed++;
  });

  const play = (shuffle: boolean) => {
    if (!matched.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    usePlayer
      .getState()
      .playQueue(matched, shuffle ? Math.floor(Math.random() * matched.length) : 0);
  };

  const save = () => {
    if (!playlist) return;
    const p = useLibrary.getState().importPlaylist(playlist.name, matched);
    useUI.getState().toast(`Saved “${p.name}” to your library`, "success");
    useUI.getState().navigate({ name: "playlist", param: p.id });
  };

  const openMenu = () => {
    useUI.getState().openContextMenu(0, 0, [
      {
        label: "Add all to queue",
        icon: ListPlus,
        disabled: !matched.length,
        action: () => {
          usePlayer.getState().addToQueue(matched);
          useUI.getState().toast("Added matched tracks to queue");
        },
      },
      {
        label: "Download all",
        icon: Download,
        disabled: !matched.length,
        action: () => downloadAll(matched, `"${name}"`),
      },
      ...(spotifyId
        ? [
            {
              label: "Open in Spotify",
              icon: ExternalLink,
              separatorBefore: true,
              action: () => void Linking.openURL(spotifyUrl(spotifyId)),
            },
          ]
        : []),
    ]);
  };

  const factsText = loading
    ? "Reading songs from Spotify…"
    : `${plural(songs.length, "song", "songs")} · ${matched.length} matched${finding > 0 ? ` · matching ${finding}…` : ""}${
        missing > 0 ? ` · ${missing} not on YTM` : ""
      }`;

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: contentBottomPadding }}>
      <CollectionHero
        mark={fromSpotify ? <SpotifyIcon size={22} /> : undefined}
        icon={fromSpotify ? undefined : ListMusic}
        light={fromSpotify ? "#1ed760" : undefined}
        kind={!fromSpotify ? "Imported list" : spotifyId === "liked" ? "Liked on Spotify" : "Spotify playlist"}
        title={name}
        covers={songs.map((s, i) => s.thumb || (states[i]?.state === "matched" ? states[i].track.thumb : undefined))}
        facts={<Text style={styles.factsText}>{factsText}</Text>}
      >
        <Btn variant="white" icon={Play} disabled={!matched.length} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!matched.length} onPress={() => play(true)}>
          Shuffle
        </Btn>
        <Btn variant="glass" icon={Plus} disabled={!matched.length} onPress={save}>
          Save
        </Btn>
        {failed > 0 && finding === 0 && (
          <Btn variant="glass" icon={RotateCw} onPress={() => setAttempt((a) => a + 1)}>
            Retry ({failed})
          </Btn>
        )}
        <Btn variant="glass" icon={MoreHorizontal} onPress={openMenu}>
          More
        </Btn>
      </CollectionHero>

      <View style={{ paddingTop: 12 }}>
        {loading ? (
          <ListSkeleton rows={7} />
        ) : (
          songs.map((song, i) => {
            const st: MatchState | undefined = states[i];
            const track = st?.state === "matched" ? st.track : null;
            const current = !!track && currentId === track.id;
            const isLiked = !!track && liked.some((l) => l.id === track.id);
            const dim = st?.state === "missing" || st?.state === "failed";
            const statusText =
              !st || st.state === "matching"
                ? "Finding…"
                : st.state === "missing"
                ? "Unavailable"
                : st.state === "failed"
                ? "Failed"
                : null;

            return (
              <Pressable
                key={i}
                disabled={!track}
                onPress={() => track && usePlayer.getState().playQueue(matched, matchedIdxForSong[i] ?? 0)}
                onLongPress={() => track && useUI.getState().openContextMenu(0, 0, trackMenuItems(track))}
                style={[
                  styles.row,
                  {
                    backgroundColor: current ? theme.selectedTint : "transparent",
                    opacity: dim ? 0.45 : 1,
                  },
                ]}
              >
                <View style={styles.idxCol}>
                  {current && playing ? (
                    <EqBars size={14} />
                  ) : (
                    <Text style={{ fontSize: 12.5, color: current ? theme.accent : theme.inkFaint }}>{i + 1}</Text>
                  )}
                </View>

                <Artwork src={song.thumb || track?.thumb} size={46} radius={8} iconSize={16} />

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                    {song.explicit && <ExplicitBadge />}
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: current ? theme.accent : theme.inkHi, flexShrink: 1 }} numberOfLines={1}>
                      {shortTitle(song.title)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, color: theme.inkDim, marginTop: 1 }} numberOfLines={1}>
                    {song.artist || "Unknown artist"}
                  </Text>
                </View>

                {track ? (
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <DownloadBadge id={track.id} />
                    <Pressable
                      onPress={() => useLibrary.getState().toggleLike(track)}
                      hitSlop={6}
                      style={styles.iconBtn}
                    >
                      <Heart
                        size={16}
                        color={isLiked ? theme.accent : theme.inkFaint}
                        fill={isLiked ? theme.accent : "transparent"}
                      />
                    </Pressable>
                    <Pressable
                      onPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(track))}
                      hitSlop={6}
                      style={styles.iconBtn}
                    >
                      <MoreHorizontal size={17} color={theme.inkFaint} />
                    </Pressable>
                  </View>
                ) : (
                  <Text style={{ fontSize: 12, color: theme.inkFaint, paddingRight: 6 }}>{statusText}</Text>
                )}
              </Pressable>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  factsText: {
    marginTop: 6,
    fontSize: 13.5,
    color: "rgba(255,255,255,0.82)",
  },
  row: {
    minHeight: 58,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  idxCol: {
    width: 24,
    alignItems: "center",
  },
  iconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
