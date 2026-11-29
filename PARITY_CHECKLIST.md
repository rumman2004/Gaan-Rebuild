# GAAN Mobile Feature Parity Checklist

Tick (`[x]`) ONLY after the feature is completely implemented and verified against the SOURCE desktop code in `D:\Rumman Ahmed\Projects\depolyed\gaan desktop`.

---

## 1. Visual Identity, Themes & Design System
- [ ] All 4 color themes match SOURCE RGBA tokens (`dark`, `light`, `olive`, `pookie`) + `system` auto-follow
- [ ] Typography, radii, spacing, glass surface opacity tokens, and icons preserved
- [ ] Adaptive ambient color extraction (`palette.ts` + `ambient.ts`) from current track artwork
- [ ] Accessibility / visual toggles respected (`reduceAnimation`, `reduceDynamicBlur`, `liquidGlass`, `fullBleedArtwork`, `legacyMeshGradient`)
- [ ] 2.4s startup intro animation (`light`/`dark` variants) + synthesized/bundled Dmaj9 sonic chime + smooth handoff (`intro-sound` & `intro`)

## 2. Navigation, Responsive Layout & Mobile Adaptations
- [ ] Navigation history stack (back/forward navigation across all routes, Android hardware back button handling)
- [ ] Phone layout: Bottom Tab Bar (Home, Explore, Library, Search) + nested stacks + persistent Miniplayer above tabs + Drawer/Header access to Downloads, Local Music, Replay, Podcasts, Settings
- [ ] Tablet / wide layout: Persistent collapsible Sidebar rail + split Now Playing / Queue rail matching desktop hierarchy
- [ ] Touch targets >= 44pt across every clickable control, safe area insets (`SafeAreaView`), `KeyboardAvoidingView` on forms & search
- [ ] Pull-to-refresh on feed & library screens; long-press action sheets replacing hover/right-click context menus
- [ ] Hardware keyboard shortcut handler (`Space`, `Arrows`, `M`, `S`, `R`, `Q`, `L`, `N`, `[`, `]`, `/`, `Cmd+F`, `Cmd+,`) when physical keyboard connected

## 3. Authentication, Onboarding & Cloud Sync
- [ ] First-run Onboarding flow (language preference, sign up/login/Google/guest, username availability check, Spotify prompt)
- [ ] Email + password Sign Up & Sign In
- [ ] Google OAuth PKCE via `expo-web-browser` + `gaan://auth/callback` deep link
- [ ] Guest mode + Guest-to-Account data merge prompt on sign-in
- [ ] Username claim & display name edit (`AccountModals` + Settings Identity card)
- [ ] Secure token & API key storage in Keystore/Keychain (`expo-secure-store`)
- [ ] Supabase cloud sync across scoped stores (`library`, `settings`, `listening-history`, `listening-signals`, `recent-searches`, `downloads-meta`)
- [ ] Tombstone-based deletion sync (`deletion-sync.ts` + `sync-merge.ts`) + device-local setting exclusions (`downloadDir`, `localMusicFolder`, `audioSinkId`, `lyricsOffset`, `closeToTray`)
- [ ] Manual Sync Now, Force Cloud Backup, Force Cloud Restore + live `sync:restored` store rehydration

## 4. Audio Engine, DSP & OS Media Controls
- [ ] Native dual-deck playback (`modules/gaan-audio`) supporting `low`/`medium`/`high`/`lossless` quality streams
- [ ] Equal-power & smart crossfade (`0–12s`) between ending and incoming tracks
- [ ] Skip silence detection & jump
- [ ] Pitch-preserving playback speed (`0.5x–2.0x`)
- [ ] Loudness normalization (`off` / `quiet` / `normal` / `loud`) + LUFS local track ReplayGain
- [ ] 10-band graphic Equalizer (`32Hz–16kHz`) + built-in presets + custom user presets (create/delete/reset) + auto headroom limiter
- [ ] Audio output route picker (Bluetooth / Speaker / AirPlay `AVRoutePickerView` / Android audio device router)
- [ ] Background audio continuity + Android MediaStyle Notification & iOS `MPNowPlayingInfoCenter` / `MPRemoteCommandCenter`
- [ ] Real-time 32-band frequency analyzer for `FsVisualizer`
- [ ] Sleep timer (15m/30m/45m/60m/End of Song/custom 1–720m, countdown badge, 10s smooth fade-out)

## 5. Music Discovery, InnerTube & Feeds
- [ ] Multi-wave Home Feed (`wave 0..3`, diversity capping at 10 sections, `Listen Again`, `Quick Picks`, `Heavy Rotation`, `Dust Off`, `Mixed for You`, `Recommended Albums`, pastel accents)
- [ ] Home engagement tracking (`homeEngagement.ts`) + local taste clustering (`sides.ts`, `taste.ts`, `profile.ts`)
- [ ] Search with live autocomplete suggestions, recent search history management, categorized results (`Songs`, `Videos`, `Albums`, `Artists`, `Community Playlists`, `Podcasts`, `Local`, `Liked`)
- [ ] Explore hub (Charts, New Releases, Mood & Genre category grid with collage covers)
- [ ] Mood / Genre detail screen & instant Mood Mix queue
- [ ] Album screen (metadata, save/unsave, track list, download album, related releases)
- [ ] Artist screen (hero banner, follow/unfollow, Top Songs, Albums, Singles, Related Artists, Artist Mix/Radio, Artist Bio sheet)
- [ ] Podcasts hub & Show detail screen (subscribe, episode list, resume timestamps, mark played)
- [ ] Infinite radio / Up-Next autoplay (`radio-filter.ts`, duration/artist diversity caps) & `dontRepeatSuggestions`
- [ ] InnerTube WebPO BotGuard minter via hidden `WebView` (`po-token`)

## 6. AI Smart Shuffle & AI Recommendations
- [ ] Support all 5 provider modes (`auto`, `gemini`, `groq`, `cohere`, `openai` w/ custom base URL & model)
- [ ] AI Smart Shuffle on Queue (`+AI Recs` & Smart Shuffle toggle)
- [ ] Playlist footer AI Recommended Songs (`Refresh`, `Add`, `Add & Replace`)

## 7. Player UI, Lyrics, Canvas & Listen-Together Rooms
- [ ] Persistent Miniplayer bar + seekbar + play/pause + like + quick actions (mobile equivalent of PlayerBar + PiP)
- [ ] Fullscreen Now Playing view (`Art`, `Art+Lyrics`, `Lyrics Only`), idle chrome fade, Cover Drum/Stack visuals, 32-bar visualizer, Apple animated Canvas video (`canvas.ts`)
- [ ] Queue & Recently Played panel/sheet (virtualized reorder, clear queue, autoplay toggle, Start Here default card, Track Details + Credits + Audio Analysis)
- [ ] Multi-source Lyrics (`YTM` + `LRCLIB` + `Genius` pure-TS extractor), fallback matching & `hanFold`
- [ ] Word-level karaoke synced lyrics (`SyncedLyrics`), depth blur on unfocused lines, instrumental pulse dots, backing vocal alignment
- [ ] Pure-TS romanization (`romanize.ts` — Hangul, Kana, Cyrillic, 9 Indic scripts)
- [ ] Per-song & global lyrics timing offset nudge (`+/- 0.25s`, reset)
- [ ] Listen-Together Rooms (`gaan://room/CODE`, create/join 6-char code, Realtime sync, 600ms anchor, 5s drift check <=1200ms, host-only lock, handoff, kick, queue stash/unstash)

## 8. Library, Playlists, Downloads, Local Music & Backups
- [ ] Library view with draggable/pinned item ordering (`libraryOrder.ts`)
- [ ] Liked Songs screen with filter chips (`All`, `Downloaded`, `Local`), inline search, and all 9 sort modes
- [ ] Custom Playlists: create, edit cover/title/description, reorder tracks, move up/down/top/bottom, multi-playlist Picker, Folders (create/rename/delete/nest)
- [ ] Downloads manager: queued streaming M4A download w/ progress & cancel, `m4a-tags.ts` atom metadata & cover embedding, quality selection, optional export copy to shared Music folder, missing-file reconciliation
- [ ] Local Music scanner: pick/manage music folders, scan playable audio formats (`mp3`, `m4a`, `aac`, `flac`, `ogg`, `oga`, `opus`, `wav`, `webm`), report unsupported files (`wma`, `aiff`, `aif`, `aifc`, `alac`), non-music speech filter (`filterNonMusicAudio`), extract embedded tags & hashed `localart` cover cache, Open With / document import (`files:opened`)
- [ ] Playlist sharing & import: Export/Import `.m3u8` and JSON playlists
- [ ] Spotify Integration: `sp_dc` WebView connect or public playlist URL import -> 4-concurrent YTM matcher (`MatchedPlaylistView`) + track rematching
- [ ] Full GAAN v1 JSON backup Export & Import (exact desktop schema compatibility)

## 9. GAAN Replay & Listening Statistics
- [ ] Replay period switch (`week`, `month`, `lastMonth`, `year`, `all`)
- [ ] Active streak counter (`FireMark`), Hero minutes, Peak hour & `LinerNotes`
- [ ] Steffen monotone cubic hourly `DayCurve` SVG chart
- [ ] Top Songs, Top Artists, Top Albums lists + `Pattern` 12-month heatmap & month navigator
- [ ] 1080x1920 Replay Story PNG export, copy image to clipboard, and native OS Share / Save to Gallery

## 10. Settings, Updates, Build & Tests
- [ ] All 9 Settings categories (`account`, `playback`, `ai`, `sound`, `lyrics`, `display`, `library`, `data`, `about`) with live search filter & parity controls
- [ ] Release version checker (`updates.ts`) for Android/iOS build awareness
- [ ] App icons (standard + Android adaptive + iOS assets), dark splash screen, bundle ID (`com.gaan.music`), deep-link (`gaan://`), permissions (`AndroidManifest.xml`, `Info.plist`)
- [ ] TypeScript (`tsc --noEmit`) & ESLint clean pass
- [ ] Ported Jest unit & RNTL component test suite passing
- [ ] Successful native Android build (`npx expo prebuild` + `./gradlew assembleDebug`) + iOS native module & Podspec/plist verification
