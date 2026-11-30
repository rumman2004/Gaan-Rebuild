/**
 * Compatibility facade — re-exports modular cards while keeping legacy TrackCard/HomeShelfView exports.
 */
import React from "react";
import type { HomeItem, HomeShelf, PlaylistCard as RemotePlaylistCard } from "../types";
import { AlbumCard, ArtistCard, PlaylistCard, SongCard } from "./cards/index";
import { Shelf, ShelfScroller } from "./primitives";

export { AlbumCard, ArtistCard, SongCard as TrackCard };
export { PlaylistCard, SongCard, SongRow, GenreCard } from "./cards/index";

export function PlaylistCardView({ playlist, size = 152 }: { playlist: RemotePlaylistCard; size?: number }) {
  return <PlaylistCard playlist={playlist} size={size} />;
}

export function HomeShelfView({ shelf }: { shelf: HomeShelf }) {
  return (
    <Shelf title={shelf.title}>
      <ShelfScroller>
        {shelf.items.map((item: HomeItem, i: number) => {
          if (item.kind === "track" && item.track) return <SongCard key={`${item.track.id}-${i}`} track={item.track} />;
          if (item.kind === "album" && item.album) return <AlbumCard key={`${item.album.id}-${i}`} album={item.album} />;
          if (item.kind === "artist" && item.artist) return <ArtistCard key={`${item.artist.id}-${i}`} artist={item.artist} />;
          if (item.kind === "playlist" && item.playlist) {
            return <PlaylistCard key={`${item.playlist.id}-${i}`} playlist={item.playlist} />;
          }
          return null;
        })}
      </ShelfScroller>
    </Shelf>
  );
}
