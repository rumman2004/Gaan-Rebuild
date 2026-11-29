/**
 * Playlist Cover Stack Wrapper — ported from SOURCE src/components/PlaylistStack.tsx.
 */
import React from "react";
import { Pin, PinOff } from "lucide-react-native";
import { playlistOwnItems } from "../services/actions";
import { useLibrary, type Playlist } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { plural } from "../utils/format";
import { CoverStack } from "./CoverStack";

export const coversOf = (p: Playlist): Array<string | undefined> => [
  p.artistThumb,
  ...p.tracks.map((t) => t.thumb),
];

export function PlaylistStack({ playlist, size }: { playlist: Playlist; size?: number }) {
  const navigate = useUI((s) => s.navigate);
  const pinned = !!playlist.pinned && !playlist.folderId;

  const openMenu = () =>
    useUI.getState().openContextMenu(0, 0, [
      ...(playlist.folderId
        ? []
        : [
            {
              label: pinned ? "Unpin playlist" : "Pin playlist",
              icon: pinned ? PinOff : Pin,
              action: () => useLibrary.getState().togglePinPlaylist(playlist.id),
            },
          ]),
      ...playlistOwnItems(playlist),
    ]);

  return (
    <CoverStack
      covers={coversOf(playlist)}
      title={playlist.name}
      subtitle={`${pinned ? "Pinned · " : ""}${plural(playlist.tracks.length, "song", "songs")}`}
      onOpen={() =>
        navigate(playlist.artistId ? { name: "artist", param: playlist.artistId } : { name: "playlist", param: playlist.id })
      }
      onPlay={playlist.tracks.length ? () => usePlayer.getState().playQueue(playlist.tracks, 0, playlist.id) : undefined}
      onMenu={openMenu}
      size={size}
    />
  );
}
