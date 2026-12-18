/**
 * Connected Spotify Account Screen — ported from SOURCE src/views/SpotifyView.tsx.
 */
import React, { useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ExternalLink, ListMusic, RefreshCw, Unplug } from "lucide-react-native";
import { SpotifyIcon } from "../components/BrandMark";
import { CollectionHero } from "../components/CollectionHero";
import { CoverStack } from "../components/CoverStack";
import { Btn } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { connectSpotifyFlow, spotifyUrl, useSpotify } from "../store/spotify";
import { useUI } from "../store/ui";
import { useTheme } from "../theme";
import { plural } from "../utils/format";
import { SPOTIFY_LIKED_COVER } from "../utils/libraryCovers";

export function SpotifyScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { contentBottomPadding } = useFloatingInsets();
  const status = useSpotify((s) => s.status);
  const playlists = useSpotify((s) => s.playlists);
  const connecting = useSpotify((s) => s.connecting);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = () => {
    setRefreshing(true);
    void useSpotify
      .getState()
      .refresh()
      .finally(() => setRefreshing(false));
  };

  useEffect(() => {
    if (useSpotify.getState().status.connected) refresh();
  }, []);

  const askDisconnect = () => {
    useUI.getState().openDialog({
      title: "Disconnect Spotify?",
      body: "Your Spotify session on this device will be removed. Already imported GAAN playlists won't be affected.",
      confirmLabel: "Disconnect",
      danger: true,
      onConfirm: () => {
        void useSpotify.getState().disconnect();
        useUI.getState().toast("Disconnected Spotify");
      },
    });
  };

  const cardSize = width >= 768 ? 168 : Math.floor((width - 44) / 2);

  if (!status.connected || status.problem) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: contentBottomPadding }}>
        <CollectionHero
          mark={<SpotifyIcon size={24} />}
          light="#1ed760"
          kind={status.connected ? "Needs reconnecting" : "Not connected"}
          title="Spotify"
          covers={[]}
          facts={
            <Text style={styles.factsText}>
              {status.problem ??
                "Sign in to Spotify to view your playlists and Liked Songs matched against YouTube Music."}
            </Text>
          }
        >
          <Btn variant="white" loading={connecting} onPress={() => void connectSpotifyFlow()}>
            {status.connected ? "Reconnect Spotify" : "Connect Spotify"}
          </Btn>
          {status.connected && (
            <Btn variant="danger" icon={Unplug} onPress={askDisconnect}>
              Disconnect
            </Btn>
          )}
        </CollectionHero>

        <Text style={[styles.note, { color: theme.inkFaint }]}>
          Songs play from YouTube Music, matched automatically by title, artist, and duration. Session credentials stay encrypted on device.
        </Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: contentBottomPadding }}>
      <CollectionHero
        mark={<SpotifyIcon size={24} />}
        light="#1ed760"
        kind={status.name ? `Connected as ${status.name}` : "Connected"}
        title="Spotify"
        covers={playlists.filter((p) => p.id !== "liked").map((p) => p.thumb)}
        facts={
          <Text style={styles.factsText}>
            {plural(playlists.length, "playlist", "playlists")} matched to YouTube Music
          </Text>
        }
      >
        <Btn variant="white" icon={RefreshCw} loading={refreshing} onPress={refresh}>
          Refresh
        </Btn>
        <Btn variant="glass" icon={Unplug} onPress={askDisconnect}>
          Disconnect
        </Btn>
      </CollectionHero>

      <View style={styles.gridWrap}>
        <View style={styles.grid}>
          {playlists.map((p) => {
            const isLiked = p.id === "liked";
            return (
              <CoverStack
                key={p.id}
                size={cardSize}
                covers={[isLiked ? SPOTIFY_LIKED_COVER : p.thumb]}
                title={p.name}
                subtitle={isLiked ? "Liked on Spotify" : p.owner ? `By ${p.owner}` : "Playlist"}
                fallback={ListMusic}
                onOpen={() => useUI.getState().navigate({ name: "spotify", param: p.id })}
                onMenu={() =>
                  useUI.getState().openContextMenu(0, 0, [
                    {
                      label: "Open in Spotify app / web",
                      icon: ExternalLink,
                      action: () => void Linking.openURL(spotifyUrl(p.id)),
                    },
                  ])
                }
              />
            );
          })}
        </View>

        <Text style={[styles.note, { color: theme.inkFaint, paddingHorizontal: 0 }]}>
          Tap any playlist to match tracks against YouTube Music and save or stream it in GAAN.
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  factsText: {
    marginTop: 6,
    fontSize: 13.5,
    color: "rgba(255,255,255,0.84)",
  },
  gridWrap: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  note: {
    paddingHorizontal: 16,
    paddingTop: 24,
    fontSize: 12.5,
    lineHeight: 19,
  },
});
