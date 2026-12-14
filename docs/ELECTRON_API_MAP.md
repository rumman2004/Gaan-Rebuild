# Electron & Node.js API Map -> React Native (Android & iOS)

Every Electron/Node API, native C# helper, protocol handler, and IPC channel observed in `D:\Rumman Ahmed\Projects\depolyed\gaan desktop\electron\*` mapped to its React Native + Expo Development Build replacement in `D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`.

> **Architecture Decision Summary**: We use **Expo with Development Builds (`npx expo prebuild`)** plus a custom in-repo Swift & Kotlin Expo Native Module (`modules/gaan-audio`) so all JS/TS UI, navigation, storage, HTTP, and WebView bridges stay clean TypeScript while native audio DSP (dual-deck crossfade, 10-band EQ + limiter, lockscreen/notification media sessions, audio routes, native metadata extraction) runs natively at zero bridge overhead. (See `MIGRATION_NOTES.md` for full rationale.)

---

## 1. Electron Main / System APIs -> Mobile Replacements

| Source Usage (`electron/*.ts`) | Purpose | Android & iOS Replacement |
|---|---|---|
| `electron.app` (`getPath('userData')`, `getVersion`, `isPackaged`, `requestSingleInstanceLock`, `setAsDefaultProtocolClient('gaan')`, `open-url`, `open-file`, `second-instance`) | App paths, version, single instance, `gaan://` deep links, "Open With" audio files | `expo-file-system` (`documentDirectory`, `cacheDirectory`), `expo-application` / `expo-constants`, `expo-linking` (`gaan://`), `AndroidManifest.xml` intent filters (`VIEW` for `audio/*` & `gaan://`) + `Info.plist` `CFBundleURLTypes` & `CFBundleDocumentTypes` |
| `electron.BrowserWindow` (`window-state.ts`, main window frame/maximize/minimize/fullscreen) | Desktop chrome, resize bounds, OS fullscreen overlay | `react-native-safe-area-context`, `expo-status-bar`, `expo-navigation-bar` (Android), full-screen modal presentation for Now Playing, responsive tablet split-view via `useWindowDimensions()` |
| `electron.BrowserWindow` Picture-in-Picture (`electron/pip.ts`, `src/pip/*`) | Floating 343px always-on-top miniplayer window | In-app persistent animated **Miniplayer Bar** pinned above Tab Bar (swipe-up to Fullscreen Now Playing, swipe-down/left controls) + **Android PiP / OS Lockscreen Media Controls & iOS Dynamic Island / Lock Screen Now Playing** (`modules/gaan-audio`) |
| `electron.Menu` (`electron/mac-menu.ts`) | macOS menu bar items & accelerators | Visible top/header action buttons, Overflow Action Sheets (`ContextMenu` / bottom sheet), plus `useHardwareKeyboard` listener when iPad/Android hardware keyboard is attached |
| `electron.Tray` & Taskbar Thumbbar (`electron/close-to-tray.ts`, `electron/main.ts`) | Background keep-alive, pause on close, tray transport menu | Foreground **Android Media Notification / Service** & **iOS `UIBackgroundModes: ["audio"]`** persistent lockscreen & Control Center widget (`MediaSession` / `MPRemoteCommandCenter`); mobile equivalent setting documents OS-managed background playback |
| `electron.safeStorage` (`electron/secrets.ts`) | OS DPAPI / Keychain encryption for Supabase tokens, AI keys, `sp_dc` | `expo-secure-store` (Android Keystore EncryptedSharedPreferences / iOS Keychain) |
| `electron.dialog` (`showOpenDialog`, `showSaveDialog`, `showMessageBox`) | Folder picker, import `.json`/`.m3u8`, export backup/PNG/playlist | `expo-document-picker` (file/folder/SAF access), `expo-sharing` / native Save/Share sheet, in-app branded `ConfirmModal` dialogs |
| `electron.shell` (`openExternal`, `openPath`, `showItemInFolder`) | OAuth browser open, reveal downloaded file, open external links | `expo-web-browser` (`openAuthSessionAsync` for Google PKCE & Spotify), `expo-sharing` / `expo-media-library` (save Replay card to Photos/Gallery) |
| `electron.clipboard` (`ClipboardItem` PNG copy, text copy) | Copy Replay Story PNG & copy room/playlist links | `expo-clipboard` (`setStringAsync` for links/text, `setImageAsync` for Replay PNG card) |
| `electron.net` / HTTP Proxy (`electron/stream-proxy.ts`, `http`, `net`) | Bypass browser CORS/Origin/Referer for YTM streams + range caching + clean TLS | React Native's native OkHttp (Android) & NSURLSession (iOS) `fetch` does **not** enforce browser CORS or add browser `Origin`/`Referer` headers; combined with native `ExoPlayer`/`AVPlayer` HTTP header configuration (`User-Agent`, range headers) in `modules/gaan-audio`, no loopback proxy server is needed |
| Custom protocol `localart://` (`electron/main.ts`, `electron/artwork.ts`) | Serves cached hashed album art thumbnails securely | Cached image files written to `FileSystem.cacheDirectory + "localart/"` referenced directly via `file://` URIs in `<Image source={{ uri }} />` |
| `electron-updater` (`electron/updater.ts`) | Check GitHub Releases / auto-download Electron installers | Store/GitHub release version checker (`fetch` latest release JSON against `Constants.expoConfig.version`) opening store/APK release link on mobile (documented in `MIGRATION_NOTES.md`, no OTA binary overwrite bypassing Play/App Store policies) |
| Native C# SMTC Helper (`electron/media-helper.cs`, `electron/media-controls.ts`, `child_process`) | Windows System Media Transport Controls bridge | Direct native `MediaSessionCompat` + MediaStyle Notification (Android) & `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter` (iOS) inside `modules/gaan-audio` |
| `powerMonitor` | Pause / resume / suspend awareness | `react-native` `AppState`, native Audio Focus (`AUDIOFOCUS_GAIN`) on Android & `AVAudioSession.interruptionNotification` / `routeChangeNotification` on iOS |
| `electron/scroll-direction.ts` (`child_process` Apple natural scroll read) | Check macOS natural scrolling setting for swipe indicator | Standard native iOS/Android gesture direction via `react-native-gesture-handler` |

---

## 2. Node.js & Desktop Libraries -> Mobile Replacements

| Source Package / Built-in | Where Used | Mobile Replacement |
|---|---|---|
| `node:fs` / `fs` (`persist.ts`, `local-library.ts`, `downloads.ts`, `backup.ts`, `stats.ts`) | JSON stores, scanning local files, writing MP4/M4A downloads, backup export | `expo-file-system` (modern `File`/`Directory` API + SAF directory picker on Android, iOS Document Picker / Media Library on iOS) + fast key-value persistence via `react-native-mmkv` / AsyncStorage/JSON files |
| `node:path` / `node:url` | Path joins, file URI parsing | Lightweight pure-TS `path` helper (`utils/path.ts`) operating on POSIX / `file://` / `content://` URIs |
| `node:crypto` / `crypto` (`lyrics.ts`, `spotify-web.ts`, `local-library.ts`, `data-transition.ts`) | HMAC-SHA1 TOTP (`spotify-web.ts`), SHA-1 track hash, UUID generation | `expo-crypto` (`randomUUID`, `digestStringAsync`) + audited pure-TS SHA-1 / HMAC-SHA1 / MD5 utilities for synchronous hashing (`utils/crypto.ts`) |
| `node:stream` / `stream/promises` (`downloads.ts`) | Streaming download chunks + progress reporting | `FileSystem.createDownloadResumable` (progress callback + pause/resume/cancel) followed by pure-TS/Uint8Array M4A tag injection |
| `jsdom` + `bgutils-js` (`electron/po-token.ts`, `po-page.ts`, `po.html`) | Execute Google BotGuard JS in hidden DOM to mint `po_token` | Persistent off-screen / 1x1 `react-native-webview` running the same `BotGuardClient` + `WebPoMinter` bridge (`services/poToken.ts`) |
| `youtubei.js` (`electron/music-service.ts`, `electron/ytm.ts`) | YouTube Music InnerTube API client + player cipher deciphering | Direct RN-compatible InnerTube HTTP client (`services/musicService.ts` + `youtubei.js` Hermes bundle or direct InnerTube v1 JSON endpoints + pure-TS N-sig/decipher + fallback WebPO) |
| Web Audio API (`AudioContext`, 10x `BiquadFilterNode`, `DynamicsCompressorNode`, `GainNode`, `AnalyserNode`) (`src/lib/audio.ts`, `analysis.ts`) | Dual-deck crossfade, 10-band EQ, headroom limiter, volume/LUFS gain, FFT analyzer | Custom native **Expo Module `modules/gaan-audio`**: Android `ExoPlayer` (dual instances) + `DynamicsProcessing` (10-band EQ + Post-EQ Limiter) + `Visualizer`/PCM meter; iOS dual `AVPlayer`/`AVAudioEngine` + `AVAudioUnitEQ` (10 bands) + `AVAudioUnitEffect` limiter + tap spectrum |
| `electron/m4a-tags.ts` | Parse & write MP4/M4A `ilst` atoms & artwork | Copied & adapted cleanly in pure TS using `Uint8Array` / `DataView` over `expo-file-system` bytes (zero Node dependencies!) |
| HTML5 `<canvas>` (`src/lib/replayCard.ts`, `src/lib/palette.ts`, `src/pip/PipApp.tsx`) | Render 1080x1920 Replay PNG story card & extract dominant album colors | Declarative off-screen high-res `react-native-view-shot` capture of the 1080x1920 `ReplayStoryCard` React Native view (exact typography, vinyl sleeve slide, blurred background, top 5 artists/songs) + lightweight native/TS JPEG/PNG pixel sampler (`utils/palette.ts`) for cover color extraction |
| `spotify-login` hidden Electron window (`electron/spotify.ts`) | Capture Spotify `sp_dc` cookie after user sign-in | Modal `react-native-webview` pointing to `accounts.spotify.com` with `onNavigationStateChange` & injected cookie/session extraction (`react-native-cookies` or authenticated redirect detection) |

---

## 3. Exact IPC Channel Inventory (`electron/preload.ts` -> `src/services/*`)

All 72 IPC invoke/send/event channels map to typed service functions in `src/services/`:

- **`src/services/storage.ts` & `src/services/backup.ts`**:
  - `data:scope`, `data:read`, `data:write`, `app:resetData`, `app:defaultDownloadDir`, `app:pickFolder`, `app:revealPath`, `app:openPath`, `backup:export`, `backup:import`
- **`src/services/music.ts`**:
  - `music:search`, `music:searchPage`, `music:searchMore`, `music:suggestions`, `music:album`, `music:artist`, `music:playlist`, `music:playlistPage`, `music:home`, `music:radio`, `music:charts`, `music:moods`, `music:moodCovers`, `music:moodPage`, `music:podcast`, `music:podcasts`, `music:lyrics`, `music:enrich`, `music:stream`, `market:current`, `canvas:get`, `art:remoteBytes`, `match:song`
- **`src/services/stats.ts` & `src/services/localLibrary.ts`**:
  - `playback:event`, `stats:summary`, `local:gainDb`, `library:get`, `library:scan`, `library:setFolders`, `library:addFolders`, `library:renameFolder`, `library:removeFolder`, `library:folderStatuses`, `library:trackurl`, `library:artbytes`, `library:opened`, `library:forgetOpened`, `files:take`, `files:dropped`, `files:opened`
- **`src/services/downloads.ts` & `src/services/playlistShare.ts`**:
  - `download:start`, `download:cancel`, `download:queue`, `download:event`, `download:progress`, `replay:saveImage`, `replay:copyImage`, `playlist:export`, `playlist:import`
- **`src/services/auth.ts`, `src/services/sync.ts`, `src/services/rooms.ts`, `src/services/spotify.ts`**:
  - `auth:getSession`, `auth:signUp`, `auth:signIn`, `auth:signInGoogle`, `auth:continueGuest`, `auth:clearGuestProfile`, `auth:usernameAvailable`, `auth:setUsername`, `auth:skipUsername`, `auth:setDisplayName`, `auth:signOut`, `auth:changed`
  - `sync:status`, `sync:now`, `sync:backupNow`, `sync:restoreNow`, `sync:restored`
  - `room:current`, `room:create`, `room:join`, `room:leave`, `room:update`, `room:hostOnly`, `room:makeHost`, `room:remove`, `room:stash`, `room:unstash`, `room:takeInvite`, `room:state`, `room:invite`
  - `spotify:publicPlaylist`, `spotify:status`, `spotify:connect`, `spotify:disconnect`, `spotify:playlists`, `spotify:playlist`
- **`src/services/updates.ts` & `src/services/audio.ts` & `src/services/platform.ts`**:
  - `updates:{state,check,install,restart,changed}`, `media:{metadata,position,action}`, `window/*`, `input:naturalScrolling`, `pip/*`, `menu/*`
