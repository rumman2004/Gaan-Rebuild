# GAAN Feature Inventory

Complete audit of every screen, component, user flow, setting, keyboard shortcut, menu/tray item, background task, and external integration in the SOURCE desktop application (`D:\Rumman Ahmed\Projects\depolyed\gaan desktop`).
*(Shelved `future/music-videos` and `future/account-deletion` modules are unshipped in SOURCE and excluded per spec.)*

---

## 1. Screens & Views (`src/views/*` + `src/App.tsx` Navigation Routes)

1. **Onboarding & Greeting (`src/views/OnboardingView.tsx`, `src/lib/onboardingIntent.ts`)**
   - First-run language/taste seed selector (`matchLanguage`), mode selection (`Sign up`, `Log in`, `Continue with Google`, `Continue as guest`), username check/claim, and Spotify quick-connect prompt.
2. **Startup Intro & Sonic Logo (`index.html`, `src/intro.ts`, `src/intro.css`, `public/intro.js`, `public/intro-light.js`, `public/intro-sound.js`)**
   - 2.4s startup light/comet animation with Web Audio Dmaj9 sonic logo chime (`intro-sound.js`), light-theme variant, and smooth emblem glide into the top bar / home brand mark.
3. **Home (`src/views/HomeView.tsx`, `src/lib/recs/feed.ts`, `src/lib/recs/sections.ts`, `src/stores/homeEngagement.ts`)**
   - Multi-wave personalized Home feed (`wave 0` instant cache/picks -> `wave 1` innerTube & listening signals -> `wave 2` radio/album shelves -> `wave 3` taste-ranked diversity pass, capped at 10 sections).
   - "Listen Again", "Quick Picks", "Recommended Albums", "Forgotten Favorites / Dust Off", "Heavy Rotation", "Mixed for You", "Discovery", and Mood/Chart cards with pastel accents (`CARD_PASTELS`).
   - Horizontal scrollable shelves with left/right chevron edge buttons (`useEdgeFades.ts`), Hero banner lead (`useHomeLead`), pull/reload refresh (`reloadHomeFeed`), and engagement telemetry (`homeEngagement.ts`).
4. **Explore (`src/views/ExploreView.tsx`, `src/lib/exploreCovers.ts`, `electron/moods.ts`)**
   - Browse top Charts, New Releases, and curated Mood & Genre category cards (rendered via layered cover collages).
5. **Mood & Genre Page (`src/views/MoodView.tsx`, `src/lib/moodMix.ts`)**
   - Mood/category header, filtered shelves of mood playlists, albums, and playable mood mix station.
6. **Search (`src/views/SearchView.tsx`, `src/lib/searchOnce.ts`, `src/stores/recents.ts`, `src/stores/recentItems.ts`)**
   - Top-bar global search field (`#global-search`) with live autocomplete suggestions (tracks, artists, playlists, recent searches with clear/remove).
   - Categorized search results: Top Result card, Songs, Videos, Albums, Artists, Community Playlists, Podcasts/Episodes, plus Local Library & Liked matches.
7. **Library (`src/views/LibraryView.tsx`, `src/lib/libraryOrder.ts`, `src/lib/libraryCovers.ts`)**
   - Unified library overview: Liked Songs, Downloads, Local Music, Folders, Custom Playlists, Saved Albums, Followed Artists, Saved Remote/YouTube Playlists, Spotify Library playlists, Podcast subscriptions, and draggable/pinned order (`libraryOrder.ts`).
8. **Liked Songs (`src/views/LikedView.tsx`, `src/components/CollectionHero.tsx`, `src/components/PlaylistFilterBar.tsx`)**
   - Collection hero (artwork mosaic, stats, Play/Shuffle buttons), filter bar (`All` / `Downloaded` / `Local` chips + inline text filter + 9 sort modes), Play/Add-to-Queue/Playlist context actions, and swipe/drag reorder.
9. **Custom Playlist (`src/views/PlaylistView.tsx`, `src/components/PlaylistHero.tsx`, `src/lib/playlist.ts`, `src/lib/aiRecs.ts`)**
   - Editable artwork, title, description, collaborative/share actions (`Share playlist` JSON / `.m3u8` export), track list with drag-to-reorder & move to top/bottom/up/down, inline search/filter, and "Recommended Songs" expandable footer (`PlaylistRecommendations` powered by YTM suggestions or configured AI provider with Refresh / Add & Replace).
10. **Playlist Folder (`src/views/FolderView.tsx`)**
    - Folder view listing contained playlists, nested actions (Rename, Delete folder, Create playlist inside folder, drag playlists into/out of folders).
11. **Remote / YouTube Playlist (`src/views/RemotePlaylistView.tsx`)**
    - Displays public YTM/YT playlists (`music:playlist`, paginated continuation `music:playlistPage`), Save to Library / Unsave, Play All, Shuffle, Download All, Copy link.
12. **Matched Imported Playlist (`src/views/MatchedPlaylistView.tsx`, `src/lib/useSongMatches.ts`, `src/lib/importSongs.ts`, `electron/track-match.ts`)**
    - Displays playlists imported from Spotify URL / `.m3u8` / JSON with background 4-concurrent matching progress (`useSongMatches`), per-track match confidence / re-match swap, Play All, Save as GAAN Playlist, Download All.
13. **Spotify Library & Connect (`src/views/SpotifyView.tsx`, `src/lib/spotify.ts`, `electron/spotify.ts`, `electron/spotify-web.ts`)**
    - Lists user's Spotify playlists & Liked Songs (`sp_dc` session or public URL paste), opens into `MatchedPlaylistView`, triggers re-sync, connect/disconnect controls.
14. **Album (`src/views/AlbumView.tsx`, `src/lib/album.ts`)**
    - Full album header (cover, artist link, year, track count, total duration), Save/Unsave album, Play, Shuffle, Download Album, Other versions / More by Artist shelves.
15. **Artist (`src/views/ArtistView.tsx`, `src/lib/artistAbout.ts`, `src/lib/artistImage.ts`, `src/stores/artistMeta.ts`)**
    - Full-bleed artist banner, Follow/Following toggle, Top Songs, Albums, Singles & EPs, Featured On / Fans Also Like, Artist Radio / Mix playback, Bio modal (`AboutArtistCard`).
16. **Podcasts Hub & Show (`src/views/PodcastsView.tsx`, `src/views/PodcastView.tsx`)**
    - Subscribed podcasts hub + Show page with episode list, resume timestamps, mark played, play/queue episode, subscribe toggle.
17. **Downloads (`src/views/DownloadsView.tsx`, `src/lib/downloads.ts`, `src/lib/download-reconcile.ts`, `electron/downloads.ts`)**
    - Active download progress queue (cancel/retry), completed offline tracks (quality badge, file size, storage folder, Export copy / Delete download / Play offline).
18. **Local Music (`src/views/LocalMusicView.tsx`, `src/lib/localTrack.ts`, `src/lib/openedFiles.ts`, `electron/local-library.ts`)**
    - Folder manager (Add/Rename/Remove local music folders, scan progress, unplayable-file warning banner with format list), Open Single Files / Drag-and-drop audio (`FileDropOverlay`), search/filter/sort local tracks, LUFS ReplayGain badge (`local:gainDb`), play/queue/add to playlist.
19. **GAAN Replay (`src/views/ReplayView.tsx`, `src/lib/replayFormat.ts`, `src/lib/replayCard.ts`, `src/components/Streak.tsx`)**
    - Period switcher (`This Week`, `This Month`, `Last Month`, `This Year`, `All Time`).
    - Hero summary (`Total minutes`, `Daily peak`, `Active streak` + `FireMark`), `LinerNotes`, `DayCurve` (Steffen monotone cubic SVG curve of hourly listening), `TopSongs`, `TopArtists`, `TopAlbums`, `Pattern` (month navigator & 12-month GitHub-style calendar heatmap), and `ShareSheet` generating 1080x1920 PNG Story Card (save to disk / share / copy image).
20. **Settings (`src/views/SettingsView.tsx`, `src/stores/settings.ts`)**
    - 9-category preference UI with live keyword search filtering across all groups & controls:
      1. `account` ("Account") — Identity card (avatar, display name edit, `@username`, Guest vs Account badge), Sign in / Sign up / Google sign-in / Sign out, Sync Now, Backup / Restore Cloud Sync status, Connected Services (Spotify connect/disconnect).
      2. `playback` ("Playback") — Autoplay, Crossfade (`0–12s` slider), Smart Fade toggle, Skip Silence toggle, Playback Speed (`0.5x–2.0x`), Don't Repeat Suggestions, Close to tray (desktop-specific toggle adapted for mobile background playback notice), Preferred Language (`matchLanguage`).
      3. `ai` ("AI & Suggestions") — AI Provider selector (`auto` / `gemini` / `groq` / `cohere` / `openai`), API keys for Gemini, Groq, Cohere, OpenAI, Custom OpenAI Base URL & Model name, AI Smart Shuffle toggle.
      4. `sound` ("Sound") — Streaming quality (`low` / `medium` / `high` / `lossless`), Loudness normalization (`off` / `quiet` / `normal` / `loud`), Audio Output Device picker, 10-band Graphic Equalizer (`32Hz` to `16kHz`, presets + Save Custom Preset / Delete Custom Preset / Reset), Auto Headroom Limiter (`eqAutoHeadroom`).
      5. `lyrics` ("Lyrics") — Synced Lyrics toggle, Blur Unfocused Lyrics toggle, Romanize Lyrics toggle, Global Lyrics Timing Offset slider/reset.
      6. `display` ("Appearance") — Theme selector (`system` / `dark` / `light` / `olive` / `pookie`), Liquid Glass toggle, Full-Bleed Artwork toggle, Animated Canvas toggle, Legacy Mesh Gradient toggle, Reduce Dynamic Blur toggle, Reduce Animation toggle, Hide Volume Bar toggle.
      7. `library` ("Library") — Filter Non-Music Audio toggle, Local Music Folders management, Default Download Quality (`standard` / `high` / `lossless`), Download Location picker, Export Downloads to Music Folder toggle.
      8. `data` ("Your data") — Listening History stats summary, Clear Recent Searches / Clear Listening History, Export GAAN JSON Backup (`.json`), Import GAAN JSON Backup, Import Playlist (`.m3u8` / `.json`), Reset App Data.
      9. `about` ("About") — App version, build channel, storage paths, Auto-Updater status (`Check for updates` / `Install` / `Restart`), Open Logs / Reveal Data Folder, Notices & attributions.

---

## 2. Core Components & Overlays (`src/components/*` & `src/pip/*`)

- **Shell & Chrome (`src/App.tsx`, `src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/components/SwipeArrow.tsx`)**:
  - Persistent sidebar navigation (Home, Explore, Library, Podcasts, Replay, Downloads, Local Music, Settings, pinned/reordered Playlists & Folders, Create Menu `+`).
  - Top bar with back/forward history stack (`goBack` / `goForward`), `#global-search` bar, Streak chip (`FireMark`), Listen-Together Room button (`RoomPanel`), Profile/Account pill, Updates indicator badge.
- **Persistent Player Bar (`src/components/PlayerBar.tsx`, `src/components/Controls.tsx`, `src/components/FitText.tsx`)**:
  - Current cover artwork (click to open Fullscreen Now Playing), scrolling marquee (`FitText`) title & clickable artist links, Like button, Add-to-Playlist picker button, Sleep Timer button (`SleepTimerButton` — preset 15m/30m/45m/60m/End of Song/custom 1–720m slider + 10s fade-out `sleepFadeLevel`), Miniplayer trigger, Volume bar + mute (`VolumeControl`), Queue/Details/Lyrics toggles, Previous/Play-Pause/Next, Shuffle & Repeat (`off` / `all` / `one`), SeekBar with preview tooltip.
- **Right Rail (`src/components/RightRail.tsx`)**:
  - Tabbed side drawer (convertible to sheet/tab/drawer on mobile) containing:
    - **Queue Panel**: Now Playing row (`QueueCurrentRow`), virtualized upcoming queue (`ROW_PX=50`, `OVERSCAN=10`) with drag-to-reorder, Smart Shuffle toggle, `+AI Recs` button, Clear Queue button, Autoplay switch, and **Recently Played** sub-tab.
    - **Details / Start Here**: Track info, Song Credits, Audio Format/Bitrate/Source badge, Audio Analysis spectrum/BPM/key/LUFS metrics (`analysis.ts`), "More Like This" & `AboutArtistCard`; `StartHere` empty-state starter card (defaults to "Billie Jean").
- **Lyrics Center & Synced Lyrics (`src/components/LyricsCenter.tsx`, `src/components/SyncedLyrics.tsx`, `src/components/LyricsTiming.tsx`)**:
  - Multi-source lyrics display (YTM timed/plain, LRCLIB synced, Genius scraped), word-level karaoke sweep (`WordLine`), depth blur & scale on unfocused lines, instrumental 3-dot pulse indicator, inline romanization (`romanize.ts` for Hangul/Kana/Cyrillic/9 Indic scripts), backing vocal alignment, per-song timing offset nudge (`+/- 0.25s`, reset).
- **Fullscreen Now Playing (`src/components/NowPlaying.tsx`, `src/components/MeshBackdrop.tsx`, `src/components/CoverGlow.tsx`, `src/components/CoverDrum.tsx`)**:
  - Dynamic adaptive backdrop (`FsBackdrop` from sampled album palette `palette.ts` + Apple animated Canvas MP4/HLS fragmented video `canvas.ts` + Legacy Mesh Gradient fallback), 32-band WebAudio/native FFT visualizer (`FsVisualizer`), Mode switcher (`Art` / `Art + Lyrics` / `Lyrics Only`), Cover-aligned synced lyrics (`FsLyrics`), 3D/tilted cover stacks (`CoverDrum`, `CoverStack`, `PlaylistStack`, `Crate`), 3s idle chrome auto-fade (`useIdle.ts`).
- **Miniplayer Picture-in-Picture (`src/pip/PipApp.tsx`, `src/pip/pipSync.ts`, `src/pip/types.ts`)**:
  - Compact standalone player overlay (desktop 343px square / 320x110 compact mode) with adaptive dominant color, play/pause/skip/like confetti burst, volume, seek, and expand back to main window.
- **Modals, Pickers & Action Sheets**:
  - `AccountModals.tsx` (Sign In, Sign Up, Google OAuth, Forgot Password/Session expired, Set Username, Guest Profile merge prompt, Account Profile).
  - `RoomPanel.tsx` (Create Room, Join by 6-char code `^[A-HJKMNP-Z2-9]{6}$`, Share `gaan://room/CODE`, Participant list, Transfer Host, Host-Only control lock toggle, Kick participant, Leave/Close room).
  - `ContextMenu.tsx` (Dynamic hierarchical menus with submenus, icons, destructive flags, driven by `src/lib/trackActions.ts`).
  - `PlaylistPicker.tsx` (Quick multi-select playlist & folder assignment dialog with inline Create New Playlist).
  - `CreateMenu.tsx` (Create Playlist, Create Folder, Import Playlist `.m3u8`/`.json`, Import from Spotify URL).
  - `FileDropOverlay.tsx` & `Toasts.tsx` (Countdown beacon toasts for Undo/Delete, Download completion, Update available, Room join invites, Errors) & `ErrorBoundary.tsx` & `RowLight.tsx` & `PanelScrollbar.tsx` & `Cards.tsx` & `recCards.tsx` & `primitives.tsx` & `ModeIcons.tsx` & `SpotifyIcon.tsx` & `SpotifyIcons.tsx`.

---

## 3. Desktop Keyboard Shortcuts, OS Menus & System Integrations

### Keyboard Shortcuts (`src/App.tsx`, `src/pip/PipApp.tsx`, `electron/main.ts`, `electron/mac-menu.ts`)
- `Space`: Play / Pause (text-input aware)
- `ArrowRight`: Seek +5s forward | `Shift + ArrowRight`: Next track | `Alt + ArrowRight`: Navigate forward
- `ArrowLeft`: Seek -5s back | `Shift + ArrowLeft`: Previous track | `Alt + ArrowLeft`: Navigate back
- `ArrowUp` / `ArrowDown`: Volume +/- 5%
- `M`: Mute / Unmute
- `S`: Toggle Shuffle
- `R`: Cycle Repeat (`off` -> `all` -> `one`)
- `Q`: Toggle Queue rail
- `L`: Toggle Lyrics view
- `N`: Toggle Fullscreen Now Playing
- `[` / `]`: Nudge current track lyrics timing by `-0.25s` / `+0.25s` (when lyrics visible)
- `/` or `Cmd/Ctrl + F`: Focus & select global search (`#global-search`)
- `Cmd+,`: Settings (macOS app menu)
- `Cmd+O` / `Cmd+S`: Import / Export GAAN JSON Backup (macOS app menu)
- `F11` / Toggle Fullscreen; `F12` DevTools (dev only)
- Hardware Media Keys (Play, Pause, Next, Previous, Stop, SeekTo) via Windows SMTC (`media-helper.cs`) & macOS `MPRemoteCommandCenter` (`mediaControls`).

### OS Menus & Tray (`electron/mac-menu.ts`, `electron/close-to-tray.ts`, `electron/main.ts`)
- macOS Menu Bar (`GAAN`, `File`, `Edit`, `View`, `Playback` incl. Sleep Timer sub-items & Show Queue/Lyrics/Now Playing, `Window` incl. GAAN Miniplayer).
- Windows System Tray (`Open GAAN`, `Play`/`Pause`, `Next`, `Previous`, `Quit GAAN`) + Taskbar Thumbnail Toolbar (`prev`, `play/pause`, `next`).

---

## 4. Background Tasks, Services & External Integrations

- **Dual-Deck Audio Engine (`src/lib/audio.ts`, `src/lib/analysis.ts`, `src/lib/eqScale.ts`)**:
  - Dual decks (`deckA`, `deckB`) supporting equal-power & smart crossfade, skip silence detection, playback rate `0.5x–2.0x`, loudness normalization (`off`/`quiet`/`normal`/`loud`), 10-band peaking EQ (`32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz`) + auto-headroom limiter + real-time FFT analyzer bins (`analysis.ts`).
- **InnerTube / YouTube Music Engine (`electron/music-service.ts`, `electron/ytm.ts`, `electron/po-token.ts`, `electron/po-page.ts`, `electron/market.ts`, `electron/stream-proxy.ts`)**:
  - Search, Search Suggestions, Home/Browse/Charts/Moods/Podcasts, Album/Artist/Playlist hydration, Radio/Up-Next mixes, Cipher signature decipher + BotGuard WebPO minter (`bgutils-js`), direct range-seeking stream proxy + quality selector (`audio-format.ts`).
- **Multi-Source Lyrics & Romanization (`electron/lyrics.ts`, `src/lib/lyricsLines.ts`, `src/lib/lyricsPhrases.ts`, `src/lib/lyricsOffset.ts`, `src/lib/romanize.ts`)**:
  - Queries YTMusic timed/plain lyrics, LRCLIB synced/plain LRC (`parseLrc`, token matching, duration sanity, `hanFold.ts`), and Genius web scraping + preloaded state JSON; per-track & global offset persistence; pure-TS Hangul/Kana/Cyrillic/9-Indic romanizer.
- **Animated Apple Canvas (`electron/canvas.ts`, `src/lib/canvas.ts`)**:
  - Fetches looping vertical artwork video (`hls` / `mp4`) for track/album views.
- **Offline Downloads & M4A Tagging (`electron/downloads.ts`, `electron/downloaded-files.ts`, `electron/m4a-tags.ts`, `src/lib/downloads.ts`, `src/lib/download-reconcile.ts`)**:
  - Queued streaming audio download with live byte/percent progress, cancellation, M4A atom tagging (`©nam`, `©ART`, `©alb`, `trkn`, `covr` artwork embedding), optional export copy to user Music folder, reconcile missing/moved files.
- **Local Music Library & Artwork (`electron/local-library.ts`, `electron/artwork.ts`, `electron/remote-art.ts`, `electron/audio-types.ts`)**:
  - Folder watcher/scanner for playable formats (`mp3`, `m4a`, `aac`, `flac`, `ogg`, `oga`, `opus`, `wav`, `webm`) + detection of unsupported (`wma`, `aiff`, `aif`, `aifc`, `alac`), ID3/Vorbis/FLAC/MP4 metadata & cover extraction, `localart://` hash disk cache, LUFS loudness scan, OS "Open With Audio File" (`files:opened` / `files:take`).
- **Supabase Auth & Cloud Sync Engine (`electron/supabase.ts`, `electron/sync.ts`, `electron/sync-merge.ts`, `electron/cloud-payload.ts`, `electron/backup.ts`, `electron/backup-transfer.ts`)**:
  - Email/Password + Google PKCE OAuth (`gaan://auth/callback`) + Guest mode + encrypted token storage (`secrets.ts`).
  - Bidirectional table `user_data` sync (`library`, `settings`, `listening-history`, `listening-signals`, `recent-searches`, `downloads-meta`) with tombstone-based conflict resolution (`deletion-sync.ts`, `sync-merge.ts`), automatic debounced cloud push & periodic sync, and full v1 JSON backup export/import.
- **Listen-Together Rooms (`electron/rooms.ts`, `src/lib/rooms.ts`, `src/lib/roomSync.ts`, `src/stores/room.ts`)**:
  - Supabase Realtime broadcast + room persistence (`gaan://room/CODE`), 600ms clock-lead anchor alignment, 1.2s drift tolerance checks every 5s, stash/unstash personal queue (`roomStash`/`roomUnstash`), host-only guard & host handoff.
- **Listening Journal, Stats & AI Recommendations (`electron/stats.ts`, `src/stores/journal.ts`, `src/stores/listening.ts`, `src/lib/playEvents.ts`, `src/lib/aiRecs.ts`, `src/lib/recs/*`)**:
  - Continuous play session logging (`playEvents`), streak/peak-hour/monthly heatmap aggregation (`stats.ts`), local taste clustering (`sides.ts`, `taste.ts`, `profile.ts`), and multi-provider LLM prompts (Gemini / Groq / Cohere / OpenAI-compatible) for Smart Shuffle, Queue Recs, and Playlist Recs.
- **Spotify Integration (`electron/spotify.ts`, `electron/spotify-web.ts`, `src/lib/spotify.ts`)**:
  - Web session cookie (`sp_dc`) + bearer token + TOTP secret exchange (`node:crypto` HMAC-SHA1) + public playlist scraper (`embed`/`oembed`/`tracklist` HTML) -> matched via YTM 4-concurrent search (`track-match.ts`).
- **Auto-Updater (`electron/updater.ts`, `src/lib/updates.ts`)**:
  - Background release checking, download progress, toast banner & Settings > About prompt.
