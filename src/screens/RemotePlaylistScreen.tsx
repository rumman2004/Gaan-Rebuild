/**
 * Remote YouTube Music Playlist Screen — ported from SOURCE src/views/RemotePlaylistView.tsx.
 */
import React, { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Download, ListPlus, MoreHorizontal, Play, Plus, Shuffle } from "lucide-react-native";
import { PlaylistHero } from "../components/PlaylistHero";
import { Btn, ErrorState, ListSkeleton, ShelfSkeleton } from "../components/primitives";
import { TrackList } from "../components/TrackList";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { copyLink } from "../services/actions";
import { downloadAll } from "../services/downloadsOrchestrator";
import { getPlaylistPage } from "../services/musicService";
import { youtubePlaylistLink } from "../services/playlistShare";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import type { RemotePlaylistPage } from "../types";

export function RemotePlaylistScreen({ playlistId }: { playlistId: string }) {
  const [page, setPage] = useState<RemotePlaylistPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const playQueue = usePlayer((s) => s.playQueue);
  const { contentBottomPadding } = useFloatingInsets();

  useEffect(() => {
    let alive = true;
    setPage(null);
    setError(null);
    void getPlaylistPage(playlistId)
      .then((res) => {
        if (alive) setPage(res);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : "Couldn't load playlist");
      });
    return () => {
      alive = false;
    };
  }, [playlistId, nonce]);

  if (error) {
    return (
      <ErrorState
        title="Couldn't load this playlist"
        body={error}
        onRetry={() => setNonce((n) => n + 1)}
      />
    );
  }

  if (!page) {
    return (
      <ScrollView contentContainerStyle={{ paddingTop: 20 }}>
        <ShelfSkeleton />
        <ListSkeleton rows={6} />
      </ScrollView>
    );
  }

  const tracks = page.tracks ?? [];

  const saveToLibrary = () => {
    if (!tracks.length) return;
    const saved = useLibrary.getState().importPlaylist(page.title || "Imported playlist", tracks);
    useUI.getState().toast(`Saved “${saved.name}” to your library`, "success");
    useUI.getState().navigate({ name: "playlist", param: saved.id });
  };

  const openMenu = () => {
    useUI.getState().openContextMenu(0, 0, [
      { subject: { title: page.title, subtitle: page.credit || "Playlist", thumb: page.thumb } },
      {
        label: "Save to Your Library",
        icon: Plus,
        disabled: !tracks.length,
        action: saveToLibrary,
      },
      {
        label: "Add all to queue",
        icon: ListPlus,
        disabled: !tracks.length,
        action: () => {
          usePlayer.getState().addToQueue(tracks);
          useUI.getState().toast("Added playlist to queue");
        },
      },
      {
        label: "Download all",
        icon: Download,
        disabled: !tracks.length,
        action: () => downloadAll(tracks, `"${page.title}"`),
      },
      {
        label: "Copy link",
        action: () => void copyLink(youtubePlaylistLink(playlistId)),
      },
    ]);
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: contentBottomPadding }}>
      <PlaylistHero thumb={page.thumb} title={page.title} credit={page.credit} meta={page.meta}>
        <Btn variant="white" icon={Play} disabled={!tracks.length} onPress={() => playQueue(tracks, 0)}>
          Play
        </Btn>
        <Btn
          variant="glass"
          icon={Shuffle}
          disabled={!tracks.length}
          onPress={() => {
            usePlayer.setState({ shuffle: true });
            playQueue(tracks, Math.floor(Math.random() * tracks.length));
          }}
        >
          Shuffle
        </Btn>
        <Btn variant="glass" icon={Plus} disabled={!tracks.length} onPress={saveToLibrary}>
          Save
        </Btn>
        <Btn variant="glass" icon={MoreHorizontal} onPress={openMenu}>
          More
        </Btn>
      </PlaylistHero>

      <View style={{ paddingTop: 12 }}>
        <TrackList tracks={tracks} />
      </View>
    </ScrollView>
  );
}
