/**
 * Music & Recommendation Shelf Cards — ported from SOURCE src/components/Cards.tsx.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { trackMenuItems } from "../services/actions";
import { playAlbum } from "../services/actions";
import { playPlaylist } from "../services/actions";
import { usePlayer } from "../store/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../store/ui";
import { useTheme } from "../theme";
import type { Album, Artist, HomeItem, HomeShelf, PlaylistCard, Track } from "../types";
import { shortTitle } from "../utils/format";
import { FitText } from "./FitText";
import { Artwork, PlayOverlay, Shelf, ShelfScroller } from "./primitives";

export function TrackCard({
  track,
  menu = () => trackMenuItems(track),
  size = 152,
}: {
  track: Track;
  menu?: () => MenuItem[];
  size?: number;
}) {
  const theme = useTheme();
  const playTrack = usePlayer((s) => s.playTrack);
  const tint = tintHoverHandlers(track.thumb);

  return (
    <Pressable
      onPress={() => playTrack(track)}
      onLongPress={() => useUI.getState().openContextMenu(0, 0, menu())}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={track.thumb} size={size} radius={12} iconSize={28} />
        <View style={styles.playPin}>
          <PlayOverlay onPress={() => playTrack(track)} title={`Play ${track.title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={shortTitle(track.title)} full={track.title} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {track.artist}
        </Text>
      </View>
    </Pressable>
  );
}

export function AlbumCard({ album, size = 152 }: { album: Album; size?: number }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const tint = tintHoverHandlers(album.thumb);

  return (
    <Pressable
      onPress={() => navigate({ name: "album", param: album.id })}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open album ${album.title}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={album.thumb} size={size} radius={12} iconSize={28} />
        <View style={styles.playPin}>
          <PlayOverlay onPress={() => void playAlbum(album.id)} title={`Play ${album.title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={shortTitle(album.title)} full={album.title} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {album.artist}
          {album.year ? ` · ${album.year}` : ""}
        </Text>
      </View>
    </Pressable>
  );
}

export function ArtistCard({ artist, size = 148 }: { artist: Artist; size?: number }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const tint = tintHoverHandlers(artist.thumb);

  return (
    <Pressable
      onPress={() => navigate({ name: "artist", param: artist.id })}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open artist ${artist.name}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <Artwork src={artist.thumb} size={size} radius={size / 2} iconSize={30} />
      <View style={[styles.meta, { alignItems: "center" }]}>
        <FitText lines={2} text={artist.name} style={[styles.title, { color: theme.inkHi, textAlign: "center" }]} />
        <Text style={[styles.sub, { color: theme.inkDim, textAlign: "center" }]} numberOfLines={1}>
          {artist.subtitle ?? "Artist"}
        </Text>
      </View>
    </Pressable>
  );
}

export function PlaylistCardView({ playlist, size = 152 }: { playlist: PlaylistCard; size?: number }) {
  const theme = useTheme();
  const navigate = useUI((s) => s.navigate);
  const tint = tintHoverHandlers(playlist.thumb);

  return (
    <Pressable
      onPress={() => navigate({ name: "ytplaylist", param: playlist.id })}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Open playlist ${playlist.title}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={playlist.thumb} size={size} radius={12} iconSize={28} />
        <View style={styles.playPin}>
          <PlayOverlay onPress={() => void playPlaylist(playlist.id)} title={`Play ${playlist.title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={playlist.title} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {playlist.subtitle || "Playlist"}
        </Text>
      </View>
    </Pressable>
  );
}

export function HomeShelfView({ shelf }: { shelf: HomeShelf }) {
  return (
    <Shelf title={shelf.title}>
      <ShelfScroller>
        {shelf.items.map((item: HomeItem, i: number) => {
          if (item.kind === "track" && item.track) return <TrackCard key={`${item.track.id}-${i}`} track={item.track} />;
          if (item.kind === "album" && item.album) return <AlbumCard key={`${item.album.id}-${i}`} album={item.album} />;
          if (item.kind === "artist" && item.artist) return <ArtistCard key={`${item.artist.id}-${i}`} artist={item.artist} />;
          if (item.kind === "playlist" && item.playlist) {
            return <PlaylistCardView key={`${item.playlist.id}-${i}`} playlist={item.playlist} />;
          }
          return null;
        })}
      </ShelfScroller>
    </Shelf>
  );
}

const styles = StyleSheet.create({
  card: {
    flexShrink: 0,
  },
  artWrap: {
    position: "relative",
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
  sub: {
    fontSize: 12.5,
  },
});
