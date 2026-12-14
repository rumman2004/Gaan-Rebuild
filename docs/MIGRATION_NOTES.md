# GAAN Mobile Migration Notes

Architecture decisions, platform differences between Electron desktop (`D:\Rumman Ahmed\Projects\depolyed\gaan desktop`) and React Native mobile (`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`), and deviations / adaptations recorded per spec.

---

## 1. Framework Decision: Expo with Development Builds (`npx expo prebuild`)

We selected **Expo (SDK 58) with Development Builds (`expo-dev-client` + `npx expo prebuild`)** rather than Expo Go or raw bare React Native without Expo modules:

- **Why not Expo Go?**
  - GAAN requires true dual-deck crossfade (`0–12s` smart/linear fade), a real-time 10-band graphic EQ (`32Hz–16kHz`) with post-EQ auto-headroom limiting, skip-silence monitoring, LUFS ReplayGain scaling, real-time 32-band FFT spectrum visualization, native lockscreen / Notification Center / Dynamic Island controls (`MediaSessionCompat` on Android, `MPRemoteCommandCenter` + `MPNowPlayingInfoCenter` on iOS), audio output route switching, and native audio tag/artwork extraction across 9 codecs (`mp3`, `m4a`, `aac`, `flac`, `ogg`, `oga`, `opus`, `wav`, `webm`). Standard Expo Go has neither an arbitrary 10-band native EQ nor dual-deck crossfade DSP.
- **Why Expo Prebuild + Local Native Expo Module (`modules/gaan-audio`)?**
  - `expo-modules-core` provides clean Kotlin (`ExoPlayer` / `Media3` + Android `DynamicsProcessing` + `Visualizer`) and Swift (`AVPlayer` / `AVAudioEngine` + `AVAudioUnitEQ` + peak limiter + tap FFT) bridges with automatic autolinking during `npx expo prebuild`.
  - Meanwhile, file storage (`expo-file-system`), secure Keystore/Keychain secrets (`expo-secure-store`), PKCE OAuth (`expo-web-browser`), deep links (`expo-linking`), document import (`expo-document-picker`), sharing & media gallery export (`expo-sharing`, `expo-media-library`), and clipboard PNG copy (`expo-clipboard`) work identically on Android and iOS through maintained first-party Expo modules.

---

## 2. Bundle Identifiers, Deep Links & Assets

- **App Display Name**: `Gaan`
- **Bundle Identifier (iOS & Android Package)**: `com.gaan.music` (inherited from desktop `build.appId`)
- **URL Scheme / Deep Links**: `gaan://` (matching desktop `gaan://auth/callback`, `gaan://room/<CODE>`, plus `bytune://` legacy invite fallback)
- **Icons & Splash**: Copied & adapted from SOURCE `src/assets/brand/` and `public/brand/` (`1254x1254` square logo + adaptive foreground + dark `#000000` splash background)

---

## 3. Desktop Features Adapted for Mobile (No Features Dropped)

1. **Stream CORS Proxy (`electron/stream-proxy.ts`)**
   - **Desktop reason**: Chromium renderer enforces CORS and attaches `Origin` / `Referer` headers that GoogleVideo CDNs reject.
   - **Mobile solution**: React Native's OkHttp (Android) and `NSURLSession` (iOS) HTTP stacks + ExoPlayer/AVPlayer custom request headers (`User-Agent`, `Range`) do not attach browser `Origin`/`Referer` headers and are not subject to CORS. Therefore an in-app HTTP localhost proxy server is unnecessary; `modules/gaan-audio` and `services/music.ts` stream directly with native range support and custom headers.

2. **Custom `localart://` Scheme (`electron/main.ts`, `electron/artwork.ts`)**
   - **Desktop reason**: Electron blocked direct `file://` image loads from dev HTTP server, requiring a privileged custom protocol.
   - **Mobile solution**: React Native natively renders `file://` URIs stored inside `FileSystem.cacheDirectory + "localart/"` cleanly in `Image` / `expo-image` with zero protocol boilerplate.

3. **BotGuard WebPO Minter (`electron/po-token.ts` + `jsdom`)**
   - **Desktop reason**: Headless Node `jsdom` + hidden `BrowserWindow` executed Google BotGuard challenge scripts to mint `po_token`.
   - **Mobile solution**: Hidden 1x1 `react-native-webview` host (`PoTokenHost`) mounted inside root `App.tsx` executes the exact same `BotGuardClient` + `WebPoMinter` JS bridge (`services/poToken.ts`), communicating asynchronously over `postMessage`.

4. **Floating Miniplayer Window (`electron/pip.ts`, `src/pip/*`)**
   - **Mobile equivalent**: Pinned collapsible **Miniplayer Bar** floating above the bottom tab bar (with adaptive dominant cover glow, quick Play/Pause, Like confetti burst, Next, and swipe-up/tap to open Fullscreen Now Playing) paired with **native OS Lock Screen / Control Center / Notification Shade controls** (and Media Notification widget on Android). True third-party floating overlays across other apps require special `SYSTEM_ALERT_WINDOW` permission on Android and are restricted on iOS without Video-PiP; OS lockscreen controls + persistent in-app Miniplayer deliver idiomatic mobile parity.

5. **Windows System Tray & "Close to Tray" (`electron/close-to-tray.ts`) / macOS Menu Bar (`electron/mac-menu.ts`)**
   - **Desktop reason**: Keeping process alive when closing desktop window; macOS global menu bar shortcuts.
   - **Mobile equivalent**: Mobile OS lifecycle manages background audio natively via Android Media Foreground Service & iOS `UIBackgroundModes: ["audio"]`. Settings > Playback preserves the `Background Playback` documentation toggle (`closeToTray` state preserved in synced settings JSON schema so desktop & mobile sync seamlessly), while OS menu actions live in header overflow menus and action sheets, and hardware keyboard shortcuts remain active via native key event forwarding (`useHardwareKeyboard`) for iPad/Android keyboards.

6. **Right-Click Context Menus & Drag-and-Drop Reordering (`src/components/ContextMenu.tsx`, `useSortable.ts`)**
   - **Mobile equivalent**: Long-press (`onLongPress`) + `...` overflow icon trigger bottom/anchored `ContextMenuSheet` (with >= 44pt touch rows & nested submenu navigation). Playlist/Queue reordering uses `react-native-gesture-handler` + `Reanimated` drag handles plus explicit `Move Up / Down / Top / Bottom` menu actions. Dragging external audio files onto the window maps to OS "Open With Gaan" audio intent filters (`AndroidManifest.xml` / `Info.plist`) and in-app "Import Audio Files / Folders" pickers.

7. **Desktop Folder Paths (`localMusicFolder`, `downloadDir`) & Cloud Sync**
   - Consistent with desktop (`electron/sync-merge.ts`), `downloadDir`, `localMusicFolder`, `audioSinkId`, `lyricsOffset`, and `closeToTray` remain **device-local** and are excluded from Supabase cloud push/pull so Windows/macOS paths never overwrite Android/iOS Storage Access Framework (`content://`) or iOS Document sandbox paths.
   - Because iOS sandboxes arbitrary directory enumeration outside the app container, Local Music on iOS supports picking a folder via UIDocumentPicker (`pickFolder` with security-scoped bookmark copying/indexing) plus picking multiple audio files via `expo-document-picker` / "Open in Gaan", while Android supports full SAF directory tree scanning via `FileSystem.StorageAccessFramework` / `expo-file-system`.

8. **HTML5 Canvas Replay Card (`src/lib/replayCard.ts`)**
   - **Mobile equivalent**: Rendered as an off-screen/sharable 1080x1920 `ReplayStoryCard` React Native view (exact blurred album background, vinyl peeking out of sleeve, serif/mono typographic grid, Top 5 Songs & Artists) captured cleanly to PNG via `react-native-view-shot`, then shared via `expo-sharing`, saved to Photos/Gallery via `expo-media-library`, or copied via `expo-clipboard`.

9. **Electron Auto-Updater (`electron/updater.ts`)**
   - **Mobile equivalent**: Checks GitHub Releases API (`rumman2004/Gaan-Desktop` or mobile release feed) against installed version (`expo-application` / `Constants`) in Settings > About and opens release download/store URL externally (App Store & Play Store policies prohibit self-modifying native binaries outside the store).

10. **Hardware Keyboard Shortcuts (`src/App.tsx` global `keydown`)**
    - **Mobile equivalent**: Full desktop shortcut table (`Space`, `ArrowLeft/Right` ±5s / `Shift+Arrows` skip track / `Alt+Arrows` history nav, `ArrowUp/Down` volume, `M`, `S`, `R`, `Q`, `L`, `N`, `[` / `]` lyrics offset ±0.25s, `/` & `Ctrl/Cmd+F` search, `Ctrl/Cmd+,` settings, `Escape`) ported to `src/hooks/useHardwareKeyboard.ts` listening on `DeviceEventEmitter("GaanHardwareKeyPress")` (with unit tests verifying modal/typing suppression guards).

11. **Excluded Unshipped Branches**
    - Per SOURCE `future/music-videos/README.md` and `future/account-deletion/README.md`, those two features are shelved and unshipped in SOURCE and are intentionally excluded.

---

## 4. Build Environment Notes
- Target OS build host here is Windows (`node v22.17.1`, Android SDK 36/37, JDK 24/25).
- Android APK compilation (`./gradlew assembleDebug`) is directly executable and verified on this Windows machine.
- Full `xcodebuild` iOS binary compilation requires macOS Xcode; all iOS native Swift module code (`modules/gaan-audio/ios/`), Podspec, and `Info.plist` / `npx expo prebuild --platform ios` outputs are authored, prebuilt/verified where supported, and documented in `../README.md`.
