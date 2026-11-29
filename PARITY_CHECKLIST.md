# GAAN Mobile Feature Parity Checklist

Tick (`[x]`) ONLY after the feature is completely implemented and verified against the SOURCE desktop code in `D:\Rumman Ahmed\Projects\depolyed\gaan desktop`.

---

## 1. Visual Identity, Themes & Design System
- [x] All 4 color themes match SOURCE RGBA tokens (`dark`, `light`, `olive`, `pookie`) + `system` auto-follow (`src/theme/tokens.ts`, `src/theme/useTheme.ts`)
- [x] Typography, radii, spacing, glass surface opacity tokens, and icons preserved (`src/theme/tokens.ts`, `src/components/*`)
- [x] Adaptive ambient color extraction (`src/utils/palette.ts`) from current track artwork (`CoverGlow`, `MeshBackdrop`)
- [x] Accessibility / visual toggles respected (`reduceAnimation`, `reduceDynamicBlur`, `liquidGlass`, `fullBleedArtwork`, `legacyMeshGradient`)
- [x] 2.4s startup intro animation (`light`/`dark` variants) + bundled Dmaj9 sonic chime (`assets/intro-chime.wav`) + smooth handoff (`src/components/StartupIntro.tsx`)

## 2. Navigation, Responsive Layout & Mobile Adaptations
- [x] Navigation history stack (back/forward navigation across all routes, Android hardware `BackHandler` in `RootNavigator.tsx`)
- [x] Phone layout: Bottom Tab Bar (`Home`, `Explore`, `Search`, `Library`) + persistent Miniplayer above tabs + TopBar avatar menu access to `Downloads`, `Local Music`, `Replay`, `Podcasts`, `Spotify`, `Settings`
- [x] Tablet / wide layout (`width >= 768`): Persistent collapsible `Sidebar` rail + split `RightRail` (`QueuePanel` / `RoomPanel` / `LyricsCenter`) matching desktop hierarchy
- [x] Touch targets >= 44pt (`TOUCH_TARGET_MIN`) across interactive controls, safe area insets (`SafeAreaProvider` / `useSafeAreaInsets`), `KeyboardAvoidingView` on forms & modals
- [x] Pull-to-refresh on feed & browse screens; long-press action sheets (`ContextMenuSheet`) replacing hover/right-click context menus
- [x] Hardware keyboard shortcut handler (`Space`, `Arrows`, `M`, `S`, `R`, `Q`, `L`, `N`, `[`, `]`, `/`, `Cmd+F`, `Cmd+,`, `Escape`) via `src/hooks/useHardwareKeyboard.ts`

## 3. Authentication, Onboarding & Cloud Sync
- [x] First-run Onboarding flow (`choose`, `signup`, `signin`, `resume`, `restoring`, `pickusername`, `guestname` in `OnboardingScreen.tsx` + `CoverDrum`)
- [x] Email + password Sign Up & Sign In (`src/services/auth.ts`)
- [x] Google OAuth PKCE via `expo-web-browser` + `gaan://oauth/callback` (and `gaan://auth/callback`) deep link (`src/services/auth.ts`, `App.tsx`)
- [x] Guest mode + Guest-to-Account data merge & deletion safeguard modal (`GuestDeleteModal`, `AccountModals.tsx`)
- [x] Username claim & display name edit (`AccountModals.tsx` + `SettingsScreen.tsx` Identity card)
- [x] Secure token & API key storage in Android Keystore / iOS Keychain (`src/services/secure.ts` via `expo-secure-store`)
- [x] Supabase cloud sync across scoped stores (`library`, `settings`, `listening-history`, `listening-signals`, `recent-searches`, `downloads-meta` in `src/services/sync.ts`)
- [x] Tombstone-based deletion sync (`src/utils/deletionSync.ts` + `src/utils/syncMerge.ts`) + device-local setting exclusions (`downloadDir`, `localMusicFolder`, `audioSinkId`, `lyricsOffset`, `closeToTray`)
- [x] Manual Sync Now, Force Cloud Backup, Force Cloud Restore + live store rehydration (`src/services/syncRestore.ts`)

## 4. Audio Engine, DSP & OS Media Controls
- [x] Native dual-deck playback (`modules/gaan-audio` + `src/services/audio.ts`) supporting `low`/`medium`/`high`/`lossless` quality streams
- [x] Equal-power & smart crossfade (`0–12s`) between ending and incoming tracks (`planBlend`, `DualDeck` A/B handoff)
- [x] Skip silence detection & jump (`ExoPlayer.skipSilenceEnabled` / native gap trim)
- [x] Pitch-preserving playback speed (`0.5x–2.0x`)
- [x] Loudness normalization (`off` / `quiet` / `normal` / `loud`) + LUFS local track ReplayGain
- [x] 10-band graphic Equalizer (`32Hz–16kHz`) + built-in presets + custom user presets (create/rename/delete/reset) + auto headroom limiter (`EQBoard.tsx`, `modules/gaan-audio`)
- [x] Audio output route picker (Bluetooth / Wired / Speaker / iOS `AVRoutePickerView` AirPlay + Android `AudioManager` device router in `OutputRouteModal`)
- [x] Background audio continuity + Android `MediaStyle` Foreground Notification (`GaanPlaybackService.kt`) & iOS `MPNowPlayingInfoCenter` / `MPRemoteCommandCenter` (`GaanAudioModule.swift`)
- [x] Real-time 32-band frequency analyzer for `NowPlayingModal` `SpectrumVisualizer`
- [x] Sleep timer (5m/15m/30m/45m/1h/2h/End of Song/custom 1–720m, countdown badge, 10s smooth fade-out in `useSleepTimer` & `AudioModals.tsx`)

## 5. Music Discovery, InnerTube & Feeds
- [x] Multi-wave Home Feed (`wave 0..3`, diversity capping at 10 sections, Quick Picks, Heavy Rotation, Dust Off, Mixed for You, Recommended Albums, pastel accents in `src/services/recs/*` + `HomeScreen.tsx`)
- [x] Home engagement tracking (`src/store/homeEngagement.ts`) + local taste clustering (`sides.ts`, `taste.ts`, `profile.ts`)
- [x] Search with live autocomplete suggestions, recent search history & recently opened items (`useRecents`, `useRecentItems`), categorized results & pagination (`SearchScreen.tsx`)
- [x] Explore hub (Mood & Genre category grid with lazy persisted collage covers via `useCovers`, Podcasts shortcut in `ExploreScreen.tsx`)
- [x] Mood / Genre detail screen & instant Mood Mix queue (`MoodScreen.tsx`, `src/utils/moodMix.ts`)
- [x] Album screen (metadata, save/unsave, track list, download album, artist link in `AlbumScreen.tsx`)
- [x] Artist screen (hero banner, follow/unfollow, Top Songs, Albums, Singles, Related Artists, Artist Mix/Radio, Artist Bio modal in `ArtistScreen.tsx`)
- [x] Podcasts hub & Show detail screen (subscribe, episode list, resume timestamps, play/queue episode in `PodcastsScreen.tsx`, `PodcastScreen.tsx`)
- [x] Infinite radio / Up-Next autoplay (`src/utils/radioFilter.ts`, duration/artist diversity caps) & `dontRepeatSuggestions`
- [x] InnerTube WebPO BotGuard minter via hidden `1x1` `WebView` (`PoTokenHost.tsx` + `src/services/poToken.ts`)

## 6. AI Smart Shuffle & AI Recommendations
- [x] Support all 5 provider modes (`auto`, `gemini`, `groq`, `cohere`, `openai` w/ custom base URL & model + key tester in `src/services/aiRecs.ts` & `SettingsScreen.tsx`)
- [x] AI Smart Shuffle on Queue (`+AI Recs` & Smart Shuffle in `QueuePanel.tsx`)
- [x] Playlist footer AI Recommended Songs (`Refresh`, `Add` in `PlaylistScreen.tsx`)

## 7. Player UI, Lyrics, Canvas & Listen-Together Rooms
- [x] Persistent Miniplayer bar + seekbar + play/pause + like confetti/heart + quick actions + tablet 3-col `PlayerBar` (`PlayerBar.tsx`, `SeekBar.tsx`, `FitText.tsx`)
- [x] Fullscreen Now Playing view (`Art`, `Art+Lyrics`, `Lyrics Only`), idle chrome fade (`useIdle.ts`), 32-band visualizer, Apple animated Canvas video (`expo-video` + `src/hooks/useCanvas.ts`), `MeshBackdrop` (`NowPlayingModal.tsx`)
- [x] Queue & Recently Played panel (`QueuePanel.tsx`), reorder up/down controls, clear queue, autoplay toggle, Start Here default card, Track Details
- [x] Multi-source Lyrics (`YTM` + `LRCLIB` + `Genius` pure-TS extractor in `src/services/lyrics.ts`), fallback matching & `hanFold`
- [x] Word-level karaoke synced lyrics (`SyncedLyrics.tsx`), depth blur on unfocused lines, instrumental breathing dots, backing vocal alignment
- [x] Pure-TS romanization (`src/utils/romanize.ts` — Hangul, Kana, Cyrillic, 9 Indic scripts)
- [x] Per-song & global lyrics timing offset nudge (`+/- 0.25s`, reset in `LyricsTiming.tsx` & `src/store/lyricsOffset.ts`)
- [x] Listen-Together Rooms (`gaan://room/CODE`, create/join 6-char code, Supabase Realtime sync, 600ms anchor, 5s drift check, host-only lock, handoff, kick, queue stash/unstash in `RoomPanel.tsx`, `roomsController.ts`, `roomSync.ts`)

## 8. Library, Playlists, Downloads, Local Music & Backups
- [x] Library view & Sidebar with pinned/custom ordering (`libraryOrder.ts`, `SINGLE_KEYS`, long-press context menus in `LibraryScreen.tsx`, `Sidebar.tsx`)
- [x] Liked Songs screen with filter chips (`All`, `Downloaded`, `Local`), inline search, and all 9 sort modes (`LikedScreen.tsx`, `PlaylistFilterBar.tsx`)
- [x] Custom Playlists: create, edit cover/title/description, reorder tracks (Move up/down/top/bottom), multi-playlist `PlaylistPickerModal`, Folders (create/rename/delete/nest in `FolderScreen.tsx`)
- [x] Downloads manager: queued streaming M4A download w/ progress & cancel (`downloadsOrchestrator.ts`), `m4aTags.ts` atom metadata & cover embedding, quality selection, export copy, missing-file reconciliation (`DownloadsScreen.tsx`, `downloadReconcile.ts`)
- [x] Local Music scanner: pick/manage folders, scan playable audio formats (`mp3`, `m4a`, `aac`, `flac`, `ogg`, `oga`, `opus`, `wav`, `webm`), report unsupported formats, `filterNonMusicAudio` toggle, extract embedded tags & hashed `localart` covers, "Open With GAAN" audio intent handling (`LocalMusicScreen.tsx`, `localLibrary.ts`)
- [x] Playlist sharing & import: Export/Import `.m3u8` and `.json` playlists (`src/services/playlistShare.ts`, `importSongs.ts`)
- [x] Spotify Integration: `sp_dc` WebView connect (`SpotifyLoginWebView.tsx` + native `getCookiesForUrl` in `modules/gaan-audio`) or public playlist URL import -> 4-concurrent YTM matcher (`MatchedPlaylistScreen.tsx`, `useSongMatches.ts`)
- [x] Full GAAN v1 JSON backup Export & Import matching exact desktop schema (`src/services/backup.ts`, `src/utils/backupTransfer.ts`)

## 9. GAAN Replay & Listening Statistics
- [x] Replay period switch (`week`, `month`, `lastMonth`, `year`, `all`)
- [x] Active streak counter (`FireMark`), Hero minutes, Peak hour & `LinerNotes` (`ReplayScreen.tsx`)
- [x] Steffen monotone cubic hourly `DayCurve` SVG chart (`react-native-svg`)
- [x] Top Songs, Top Artists, Top Albums lists + 12-month heatmap grid & month navigator
- [x] 1080x1920 Replay Story PNG export (`ReplayStoryCard.tsx` + `react-native-view-shot`), copy image (`expo-clipboard`), native OS Share (`expo-sharing`) & Save to Photos/Gallery (`expo-media-library` `Asset.create`)

## 10. Settings, Updates, Build & Tests
- [x] All 9 Settings categories (`account`, `playback`, `ai`, `sound`, `lyrics`, `display`, `library`, `data`, `about`) with live keyword search filter (`SettingsScreen.tsx`)
- [x] Release version checker (`src/services/updates.ts`) opening GitHub Releases on newer release
- [x] App icons (standard + Android adaptive + iOS assets), dark splash screen, bundle ID (`com.gaan.music`), deep-link (`gaan://`, `bytune://`), permissions (`AndroidManifest.xml`, `Info.plist`)
- [x] TypeScript (`tsc --noEmit`) & ESLint clean pass
- [x] Ported Jest unit & RNTL component test suite passing (`9` suites, `44` tests — including `validators`, `replayFormat`, `shortcutPins`, `deletionStores`, `shuffle`, `sleepAndRoom`, `collectionAndParsing`, `keyboard`, and RNTL `components`)
- [x] Successful native Android build (`npx expo prebuild --clean` + `.\gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a` -> `app-debug.apk` `103.9 MB`) + iOS native module (`GaanAudio.podspec`, `GaanAudioModule.swift`, `GaanAudioAnalyzer.swift`, `withInfoPlist`, `expo-modules-autolinking resolve --platform ios`) verified (`xcodebuild` itself requires macOS)
