/** Shared Track dependency extracted from the desktop src/types.ts. */

export interface Track {
  /** YouTube video id */
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  /** duration in seconds (0 = unknown) */
  duration: number;
  /** best available thumbnail url */
  thumb: string;
  /** catalogue explicit-content flag (YouTube Music) */
  explicit?: boolean;
  /** the artist's own photo, off the artist page (not song artwork) */
  artistImage?: string;
  /** set for local-library tracks (local origin flag; playback resolves via the id) */
  localPath?: string;
  /** Stable playback device owning a local track; no filesystem path is shared. */
  originDeviceId?: string;
  /** a podcast episode - kept out of Replay, recommendations and AutoPlay */
  episode?: boolean;
}
