/** Shared domain types for GAAN Mobile — ported verbatim from SOURCE src/types.ts + electron modules. */

export interface Track {
  /** YouTube video id (or "local:<hash>" / "opened:<hash>" for local tracks) */
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  /** duration in seconds (0 = unknown) */
  duration: number;
  /** best available thumbnail url or file:// URI */
  thumb: string;
  /** catalogue explicit-content flag (YouTube Music) */
  explicit?: boolean;
  /** the artist's own photo, off the artist page (≠ song artwork) */
  artistImage?: string;
  /** set for local-library tracks (local origin flag; playback resolves via the id) */
  localPath?: string;
  originDeviceId?: string;
  /** a podcast episode — kept out of Replay, recommendations and AutoPlay */
  episode?: boolean;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  year?: string;
  thumb: string;
  /** "Album" / "Single" / "EP", off the release page header. */
  releaseType?: string;
  /** YouTube's editorial blurb — the "About the album" section. */
  description?: string | null;
  /** The release's artist page, when the header linked one. */
  artistId?: string;
}

export interface Artist {
  id: string;
  name: string;
  thumb: string;
  subtitle?: string;
}

export interface PlaylistCard {
  id: string;
  title: string;
  thumb: string;
  count?: number;
  subtitle?: string;
}

export type SearchFilter = "all" | "songs" | "videos" | "albums" | "artists" | "playlists" | "podcasts";

export interface SearchResults {
  songs: Track[];
  videos: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: PlaylistCard[];
  top?: TopResult | null;
  related?: Track[];
}

export type BrowseType = "album" | "artist" | "playlist" | "podcast" | "other";

export interface BrowseItem {
  browseId: string;
  title: string;
  subtitle: string;
  thumb: string;
  type: BrowseType;
}

export type SearchRow =
  | { kind: "top"; song: Track }
  | { kind: "track"; song: Track }
  | { kind: "browse"; item: BrowseItem; top?: boolean };

export interface SearchPageResult {
  rows: SearchRow[];
  continuation: string | null;
}

export interface RadioTrack extends Track {
  videoType: "song" | "video" | "upload" | "episode";
}

export interface RadioPage {
  tracks: RadioTrack[];
  next: string | null;
  seed: { artist: string; artistId?: string } | null;
}

export interface TopResult {
  kind: "track" | "album" | "artist";
  track?: Track;
  album?: Album;
  artist?: Artist;
}

export interface SearchSuggestion {
  text: string;
  thumb?: string;
  subtitle?: string;
  id?: string;
  kind?: "song" | "video" | "episode" | Exclude<BrowseType, "other">;
  track?: Track;
  browse?: BrowseItem;
}

export type HomeItemKind = "track" | "album" | "artist" | "playlist";

export interface HomeItem {
  kind: HomeItemKind;
  track?: Track;
  album?: Album;
  artist?: Artist;
  playlist?: PlaylistCard;
}

export interface HomeShelf {
  title: string;
  items: HomeItem[];
}

export interface MoodPage {
  title: string;
  shelves: HomeShelf[];
}

export interface ArtistPageData {
  artist: Artist;
  description?: string | null;
  subscriberCount?: string | null;
  monthlyListeners?: string | null;
  songs: Track[];
  shelves: HomeShelf[];
}

export interface RemotePlaylistPage {
  title: string;
  credit: string;
  meta: string;
  thumb: string;
  tracks: Track[];
}

export interface ImportSong {
  title: string;
  artist: string;
  album?: string;
  duration: number;
  thumb?: string;
  explicit?: boolean;
  spotifyId?: string;
}

export interface ImportedPlaylist {
  name: string;
  owner?: string;
  thumb?: string;
  songs: ImportSong[];
  total: number;
}

export interface SpotifyPlaylistInfo {
  id: string;
  name: string;
  owner?: string;
  thumb?: string;
}

export interface SpotifyStatus {
  connected: boolean;
  name?: string;
  problem?: string;
  refreshing?: boolean;
}

export interface RoomState {
  id: string;
  code: string;
  hostId: string;
  hostOnly: boolean;
  track: Track | null;
  positionMs: number;
  anchorMs: number;
  playing: boolean;
  queue: Track[];
  activity: { atMs: number; text: string }[];
  members: { userId: string; name: string; lastSeenMs: number; avatarPath?: string | null; avatarUpdatedAt?: number | null }[];
  seq: number;
}

export interface RoomView {
  state: RoomState | null;
  me: string | null;
  offsetMs: number;
  problem?: string;
}

export interface RoomChange {
  baseSeq: number;
  track: Track | null;
  positionMs: number;
  playing: boolean;
  queue: Track[];
  lead: boolean;
  note: string;
}

export interface DownloadProgress {
  id: string;
  downloaded: number;
  total: number;
}

export interface SyncedLyricWord {
  start: number;
  end: number;
  text: string;
}

export interface SyncedLyricLine {
  time: number;
  text: string;
  words?: SyncedLyricWord[];
  end?: number;
  gap?: boolean;
  bg?: { text: string; words?: SyncedLyricWord[] };
  roman?: string;
}

export interface PodcastEpisode extends Track {
  episode: true;
  published?: string;
  description?: string;
}

export interface PodcastPage {
  id: string;
  title: string;
  author: string;
  thumb: string;
  description: string | null;
  episodes: PodcastEpisode[];
}

export interface PodcastShow {
  id: string;
  title: string;
  author: string;
  thumb: string;
}

export interface PodcastShelf {
  title: string;
  shows: PodcastShow[];
  episodes: PodcastEpisode[];
}

export interface LyricsResult {
  synced: SyncedLyricLine[] | null;
  plain: string | null;
  source?: string;
  wordSynced?: boolean;
}

export interface LocalTrack {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  genre?: string;
  duration: number;
  size: number;
  mtime: number;
  art?: string;
  codec?: string;
  gainDb?: number;
}

export interface LocalFolderEntry {
  path: string;
  name: string;
  displayName?: string;
  addedAt: number;
}

export interface LocalLibrary {
  folders: LocalFolderEntry[];
  scannedAt: number;
  tracks: LocalTrack[];
  unplayable?: { format: string; count: number }[];
}

export interface AddFoldersResult {
  lib: LocalLibrary;
  added: LocalFolderEntry[];
  skipped: string[];
}

export interface FolderStatus {
  path: string;
  exists: boolean;
}

export interface TrackEntry {
  title: string;
  artist: string;
  thumb: string;
  ms: number;
  plays: number;
  lastAt: number;
}

export interface NameEntry {
  name: string;
  artist?: string;
  thumb?: string;
  ms: number;
  plays: number;
}

export interface MonthBucket {
  month: string;
  tracks: Record<string, TrackEntry>;
  artists: Record<string, NameEntry>;
  albums: Record<string, NameEntry>;
  hours: number[];
  days: Record<string, number>;
}

export type StatsPeriod = "month" | "lastMonth" | "year" | "all";

export interface ReplaySummary {
  totalMs: number;
  plays: number;
  tracks: (TrackEntry & { id: string })[];
  artists: NameEntry[];
  albums: NameEntry[];
  hours: number[];
  days: { date: string; ms: number }[];
  period: StatsPeriod;
  months: string[];
  counts: { tracks: number; artists: number; albums: number };
}

export type AuthMode = "guest" | "account";

export interface SessionInfo {
  mode: AuthMode | null;
  userId: string | null;
  username: string | null;
  displayName?: string | null;
  avatarPath?: string | null;
  avatarUpdatedAt?: string | null;
  suggestedDisplayName?: string;
  freshInstall: boolean;
  needsUsername?: boolean;
  isNewAccount?: boolean;
}

export interface SyncStatusInfo {
  signedIn: boolean;
  syncing: boolean;
  lastSyncAt: number | null;
  pendingCount: number;
  lastError: string | null;
}

export type UpdateStatus = "idle" | "checking" | "current" | "available" | "downloading" | "ready" | "error";

export interface UpdateState {
  status: UpdateStatus;
  current: string;
  version?: string;
  publishedAt?: string;
  percent?: number;
  error?: string;
  installs: boolean;
}
