<div align="center">

<img src="assets/icon.png" alt="GAAN Mobile Logo" width="96" />

# GAAN Mobile (Android & iOS)

**Free, open-source music streaming and local library player for Android & iOS** — built with Expo SDK 58, React Native, TypeScript, and a custom native Kotlin + Swift DSP audio engine.

[Website](https://gaan.website) · [Latest Releases](https://github.com/rumman2004/Gaan-Rebuild/releases/latest) · [Android Install](#android-installation) · [iOS Sideload Guide](#ios-installation) · [Desktop App](https://github.com/rumman2004/Gaan-Desktop) · [License](LICENSE)

[![Latest Release](https://img.shields.io/github/v/release/rumman2004/Gaan-Rebuild?label=release&color=a8324a)](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)
[![Build Status](https://github.com/rumman2004/Gaan-Rebuild/actions/workflows/build-mobile.yml/badge.svg)](https://github.com/rumman2004/Gaan-Rebuild/actions/workflows/build-mobile.yml)
[![License: GPL-3.0](https://img.shields.io/github/license/rumman2004/Gaan-Rebuild?color=a8324a)](LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-Android%207%2B%20%C2%B7%20iOS%2016.4%2B-1f6f5c)](#installation)

</div>

---

## Screenshots

### Core Experience

<table>
  <tr>
    <td align="center"><strong>Home &amp; AI Picks</strong><br /><img src="screenshots/rebuild-home.jpeg" alt="Home screen with AI Recommended picks" width="210" /></td>
    <td align="center"><strong>Explore &amp; Moods</strong><br /><img src="screenshots/rebuild-explore.jpeg" alt="Explore moods, genres, and podcasts" width="210" /></td>
    <td align="center"><strong>Instant Search</strong><br /><img src="screenshots/rebuid-search.jpeg" alt="Search suggestions and song results" width="210" /></td>
    <td align="center"><strong>Your Library</strong><br /><img src="screenshots/rebuild-your-library.jpeg" alt="Library hub with playlists and collections" width="210" /></td>
  </tr>
</table>

### Playback, Lyrics & Audio Routing

<table>
  <tr>
    <td align="center"><strong>Now Playing &amp; Spectrum</strong><br /><img src="screenshots/rebuild-nowplaying.jpeg" alt="Now Playing full-screen player with live spectrum bars" width="210" /></td>
    <td align="center"><strong>Synced Lyrics &amp; Timing</strong><br /><img src="screenshots/rebuild-nowplaying-lyrics.jpeg" alt="Synchronized lyrics with timing offset controls" width="210" /></td>
    <td align="center"><strong>Queue &amp; AI Suggestions</strong><br /><img src="screenshots/rebuild-nowplaying-song%20queue.jpeg" alt="Up Next queue with Smart Shuffle and AI Recs" width="210" /></td>
    <td align="center"><strong>Audio Output Picker</strong><br /><img src="screenshots/rebuild-nowplaying-output%20device.jpeg" alt="Audio output device routing sheet" width="210" /></td>
  </tr>
</table>

### Collections, Offline Downloads & Replay

<table>
  <tr>
    <td align="center"><strong>Liked Songs</strong><br /><img src="screenshots/rebuild-liked-paylist.jpeg" alt="Liked Songs collection view" width="210" /></td>
    <td align="center"><strong>Offline Downloads</strong><br /><img src="screenshots/rebuild-library-downloads.jpeg" alt="Offline downloads queue and progress" width="210" /></td>
    <td align="center"><strong>Spotify Matching</strong><br /><img src="screenshots/rebuild-spotify-playlists.jpeg" alt="Matched Spotify playlists library" width="210" /></td>
    <td align="center"><strong>Replay Insights</strong><br /><img src="screenshots/rebuild-replay.jpeg" alt="Replay listening stats and story cards" width="210" /></td>
  </tr>
</table>

### Signature Themes

<table>
  <tr>
    <td align="center"><strong>Dark</strong><br /><img src="screenshots/rebuild-setting-appearance-dark.jpeg" alt="Dark theme" width="210" /></td>
    <td align="center"><strong>Light</strong><br /><img src="screenshots/rebuild-setting-appearance-light.jpeg" alt="Light theme" width="210" /></td>
    <td align="center"><strong>Olive &amp; Cream</strong><br /><img src="screenshots/rebuild-setting-appearance-olive.jpeg" alt="Olive and Cream theme" width="210" /></td>
    <td align="center"><strong>Rose Velvet</strong><br /><img src="screenshots/rebuild-setting-appearance-Rose.jpeg" alt="Rose Velvet theme" width="210" /></td>
  </tr>
</table>

<details>
<summary><strong>More Settings Screenshots</strong> (Account, Playback, Sound &amp; EQ, AI Suggestions, Library, Data &amp; About)</summary>

<br />

<table>
  <tr>
    <td align="center"><strong>Account &amp; Profile Photo</strong><br /><img src="screenshots/rebuild-setting-account.jpeg" alt="Account and profile picture settings" width="210" /></td>
    <td align="center"><strong>Playback &amp; Automix</strong><br /><img src="screenshots/rebuild-setting-playback.jpeg" alt="Crossfade, Automix, Skip Silence, and Speed settings" width="210" /></td>
    <td align="center"><strong>Sound &amp; 10-Band EQ</strong><br /><img src="screenshots/rebuild-setting-sound.jpeg" alt="Streaming quality, loudness leveling, and 10-band EQ" width="210" /></td>
    <td align="center"><strong>AI &amp; Suggestions</strong><br /><img src="screenshots/rebuild-setting-ai-suggestions.jpeg" alt="AI Home Recommendations and Smart Shuffle settings" width="210" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Library &amp; Folders</strong><br /><img src="screenshots/rebuild-setting-library.jpeg" alt="Local music folders and download quality settings" width="210" /></td>
    <td align="center"><strong>Your Data &amp; Backups</strong><br /><img src="screenshots/rebuild-setting-yourdata.jpeg" alt="Backup export, import, and reset controls" width="210" /></td>
    <td align="center"><strong>About &amp; Updater</strong><br /><img src="screenshots/rebuild-setting-appearance-about.jpeg" alt="About GAAN version and in-app updater" width="210" /></td>
    <td align="center"><strong>System Adaptive Theme</strong><br /><img src="screenshots/rebuild-setting-appearance-system.jpeg" alt="System theme mode" width="210" /></td>
  </tr>
</table>

</details>

---

## Highlights

- **Ad-Free Streaming & Unified Local Library** — Stream YouTube Music's public catalog without signing into Google, alongside local audio files (`MP3`, `M4A/AAC`, `FLAC`, `OGG`, `Opus`, `WAV`) in one unified queue.
- **Native Dual-Deck Audio DSP (`modules/gaan-audio/`)** — Custom Kotlin & Swift audio engine supporting dual-deck crossfade, Automix beat-matching, a 10-band equalizer with auto-headroom limiting, 32-band real-time FFT spectrum analysis, pitch-preserving playback speed (`0.5x–2.0x`), skip silence, audio output routing, and native lockscreen/notification controls.
- **Synchronized Lyrics & Offsets** — Real-time synced lyrics with per-track timing offset adjustments (`-/+`) and a dedicated lyrics view.
- **Floating Glass Chrome & Home Widgets** — Translucent glass mini-player and floating navigation bar (native iOS 26 Liquid Glass with blur fallbacks), plus Home Screen Turntable, Record, and Compact widgets for Android and iOS.
- **Cloud Sync, Rooms & Spotify Import** — Optional Supabase-backed account library, avatar, and settings sync (with independent playback per device), Listen-Together Rooms, and public Spotify playlist matching.
- **Offline Downloads & Replay Stats** — Resumable offline M4A downloads with embedded tags and cover art, listening streaks, top artists/songs, and 1080x1920 Replay story card exports.
- **Designer Themes & Dynamic Cover Accents** — **System**, **Dark**, **Light**, **Olive & Cream**, and **Rose Velvet** palettes with optional album-art dynamic tinting.

---

## Installation

Prebuilt installers and SHA-256 checksums are published on **[GitHub Releases](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)**:

| Platform | Release Asset | Notes |
|---|---|---|
| **Android** (7.0+, most modern phones) | `Gaan-Android-<version>-arm64-v8a.apk` | Smaller 64-bit APK — recommended for modern Android devices |
| **Android** (7.0+, universal) | `Gaan-Android-<version>.apk` | Includes both `arm64-v8a` and 32-bit `armeabi-v7a` ABIs |
| **iOS** (16.4+) | `Gaan-IOS-<version>.ipa` | **Unsigned IPA** — must be sideloaded with an Apple ID / signing tool |
| **Verification** | `SHA256SUMS.txt` | Combined SHA-256 checksums for all release installers |

---

### Android Installation

1. Open **[GitHub Releases](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)** on your Android phone.
2. Under **Assets**, download **`Gaan-Android-<version>-arm64-v8a.apk`** (recommended for modern 64-bit phones — use **`Gaan-Android-<version>.apk`** for older 32-bit devices).
3. Tap the downloaded `.apk` file in your browser downloads or **Files** app.
4. If Android blocks the install, tap **Settings**, enable **Allow from this source** (*Install unknown apps*), go back, and tap **Install**.
5. Open **Gaan**. Future updates can notify you and install directly inside **Settings → About**.

*(Optional via USB / ADB from a computer)*:
```bash
adb install -r Gaan-Android-<version>-arm64-v8a.apk
```

---

### iOS Installation

> [!IMPORTANT]
> **Why tapping the `.ipa` on an iPhone does not install it:**
> Unlike Android `.apk` files, iOS blocks direct `.ipa` installations from Safari or the **Files** app. Because GAAN is open-source and CI builds **`Gaan-IOS-<version>.ipa`** unsigned (`CODE_SIGNING_ALLOWED=NO`), you must sign and install it using **Sideloadly**, **SideStore / AltStore**, **TrollStore**, or **Xcode**.

#### How to install it on your friend's iPhone right now (Free, no \$99 Apple account needed)

##### Fastest method: From your Windows PC or Mac via USB (**Sideloadly**)
You only need the `.ipa` on **your computer**, not on your friend's phone:

1. Download **`Gaan-IOS-<version>.ipa`** (e.g. `Gaan-IOS-1.32.ipa`) from **[GitHub Releases](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)** onto your **PC or Mac**.
2. Install **[Sideloadly](https://sideloadly.io/)** on your PC/Mac.
   - *(On Windows, if Sideloadly asks, install Apple's web installers for **iTunes** and **iCloud**, not the Microsoft Store versions.)*
3. Plug your friend's iPhone into your PC/Mac with a USB cable → unlock the phone → tap **Trust This Computer**.
4. Open **Sideloadly**:
   - Select your friend's iPhone under **iDevice**.
   - Enter an Apple ID email (your friend's Apple ID, or a spare free Apple ID).
   - Drag **`Gaan-IOS-<version>.ipa`** into Sideloadly.
   - Click **Advanced Options** and enable **Remove App Extensions** (important on free Apple IDs because GAAN has 3 Home Screen widgets, and free Apple IDs hit an App ID limit otherwise).
   - Click **Start** (sign in with the Apple ID + 2FA code when asked).
5. On your friend's iPhone (once Sideloadly says **Done**):
   - Go to **Settings → General → VPN & Device Management** → tap the Apple ID → tap **Trust**.
   - Go to **Settings → Privacy & Security → Developer Mode** → turn **ON** → restart the iPhone when prompted (after reboot, confirm **Turn On**).
   - Open **Gaan**.

*(Free Apple ID note: it stays active for **7 days**; after 7 days, reconnect to Sideloadly on USB/Wi-Fi and click **Start** again without uninstalling to refresh it without losing songs/data.)*

##### Alternative if your friend wants updates directly on their phone (**SideStore** / **AltStore**)
If your friend installs **[SideStore](https://sidestore.io/)** (one-time PC setup) or **[AltStore](https://altstore.io/)** on their iPhone:

1. Download **`Gaan-IOS-<version>.ipa`** in Safari on their iPhone.
2. Open the **Files** app → tap Share on the `.ipa` → **Open in SideStore / AltStore**.
3. When prompted **"Keep or Remove App Extensions?"**, tap **Remove App Extensions**.
   - *Why:* GAAN includes 3 `expo-widgets` extensions, so keeping extensions registers **4 App IDs** instead of **1**, which can hit Apple's free limit of 3 active apps / 10 App IDs per week. Removing extensions installs the full app cleanly (only Home Screen widgets are omitted).
4. Enable **Trust** (**Settings → General → VPN & Device Management**) and **Developer Mode** (**Settings → Privacy & Security → Developer Mode**) if prompted.
5. SideStore/AltStore signs and installs **Gaan** directly on the phone and can auto-refresh the 7-day timer.

##### TrollStore (Permanent install on iOS 14.0 – 16.6.1 / 17.0)
If the iPhone runs a supported version with **[TrollStore](https://github.com/opa334/TrollStore)** installed:
1. Download `Gaan-IOS-<version>.ipa` in Safari on the iPhone.
2. Share it directly to **TrollStore** and tap **Install** (no Apple ID, no 7-day expiry, full widget support).

##### Want your friend to install with a direct link (no computer at all)?
Because Apple enforces code signing at the OS level, the only ways a friend can tap a link on their phone with zero computer setup are:
- **TestFlight (Recommended if distributing to friends):** Requires a paid **\$99/year Apple Developer** account. Upload the build once to App Store Connect and send your friend a TestFlight invite link — no sideloading tools, no Developer Mode, no 7-day limit (lasts 90 days per build).
- **Ad-Hoc Signed CI + OTA Link / Xcode:** With a paid Apple Developer account, register your friend's iPhone UDID in an Ad-Hoc provisioning profile (or deploy via `npx expo run:ios --device` from Xcode on macOS) to install signed builds lasting up to 1 year with full Home Screen widgets.
- **AltStore / SideStore Source Feed:** For friends already using SideStore/AltStore, an `altstore-source.json` feed in a repository enables 1-tap installs and updates from a single source URL whenever a release is published.

#### Common iOS Install Errors & Fixes

| Symptom | Cause | Fix |
|---|---|---|
| Files app does nothing or opens ZIP/binary when tapping `.ipa` | iOS never installs raw unsigned `.ipa` files directly | Install via **Sideloadly**, **AltStore/SideStore**, **TrollStore**, or **Xcode** |
| *"Untrusted Developer"* popup when opening Gaan | Free Apple ID certificate isn't trusted yet | Go to **Settings → General → VPN & Device Management → Trust** |
| *"Developer Mode Required"* popup on launch | iOS 16+ blocks sideloaded apps until Developer Mode is on | Go to **Settings → Privacy & Security → Developer Mode → ON** and reboot |
| *"Maximum number of apps for free developer profile"* / *"App ID limit"* | Apple allows max 3 active sideloaded apps & 10 App IDs/week on free accounts | Remove unused sideloaded apps and choose **Remove App Extensions** when prompted |
| *"App could not be verified"* / crashes immediately on open after 7 days | 7-day free certificate expired | Re-sign over the existing app in Sideloadly / AltStore / SideStore (do not uninstall first, so your data stays intact) |

---

## Documentation

Project plans, component references, platform parity, backend notes, and design documents are organized in the [documentation index](docs/README.md).

## Architecture

- **Framework**: Expo SDK 58 (`expo-dev-client` + `expo prebuild`), React Native `0.88`, TypeScript (`strict: true`)
- **State & Storage**: Zustand 5 stores (`src/store/`) backed by `expo-file-system`, `AsyncStorage`, and `expo-secure-store` (Android Keystore / iOS Keychain)
- **Native Module (`modules/gaan-audio/`)**:
  - **Android (Kotlin)**: Dual Media3 `ExoPlayer` decks, `DynamicsProcessing` 10-band EQ + post-EQ limiter, `Visualizer` 32-band FFT, `GaanPlaybackService` foreground media notification (`MediaSessionCompat`), audio output routing, `MediaMetadataRetriever` metadata/artwork extraction, and `CookieManager` bridge.
  - **iOS (Swift)**: Dual `AVPlayer` decks with `MTAudioProcessingTap` DSP (`AVAudioUnitEQ`, soft limiter, `vDSP` 32-band FFT), `MPNowPlayingInfoCenter` / `MPRemoteCommandCenter` controls, `AVRoutePickerView` AirPlay sheet, `AVAsset` tag extraction, and `WKWebsiteDataStore` bridge.

> For migration and feature parity details, see [COMPONENTS.md](docs/COMPONENTS.md), [MIGRATION_NOTES.md](docs/MIGRATION_NOTES.md), [PARITY_CHECKLIST.md](docs/PARITY_CHECKLIST.md), and [PROGRESS.md](docs/PROGRESS.md).

---

## CI / Automated Builds (GitHub Actions)

[`.github/workflows/build-mobile.yml`](.github/workflows/build-mobile.yml) runs TypeScript, ESLint, Expo config, and Jest checks on every push/PR to `main`, builds both Android APKs (`universal` + `arm64-v8a`) and unsigned iOS IPA on `workflow_dispatch` or `v*` tags, and attaches release assets with SHA-256 checksums automatically on version tags (`v*`).

### Required GitHub Repository Secrets

Configure under **Settings -> Secrets and variables -> Actions**:

| Secret | Required | Description |
|---|---|---|
| `ENV_FILE` | Alternative to individual keys | Full `.env` contents using the variable names listed below |
| `GAAN_SUPABASE_URL` | Yes (if not using `ENV_FILE`) | Supabase project URL for auth, sync, and Rooms |
| `GAAN_SUPABASE_KEY` | Yes (if not using `ENV_FILE`) | Supabase publishable/anon key |
| `GAAN_YOUTUBE_API_KEY` | Optional | Optional build-time PO-token key |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Required for tagged releases | Release keystore signing for Android. Encode the binary `.keystore`/`.jks` directly (`[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore"))` in PowerShell without `>` UTF-16 redirection, or `base64 -w0 release.keystore` on Linux / `base64 -i release.keystore \| tr -d '\n'` on macOS). |

---

## Local Development

### Prerequisites
- **Node.js** >= 20 (`22` used in CI) and **npm**
- **Android**: Android Studio / SDK (`compileSdk 37`, `targetSdk 36`, `minSdk 24`, `NDK 27`), JDK 17+
- **iOS**: macOS with Xcode 16+, CocoaPods, iOS deployment target `>= 16.4`

### Setup
```bash
npm install
```
Create a local `.env` containing `GAAN_SUPABASE_URL` and `GAAN_SUPABASE_KEY`; add `GAAN_YOUTUBE_API_KEY` only if you use that optional feature. The app refuses to start when either Supabase value is missing or targets another project. Never commit `.env`.

The desktop and mobile apps share the same Supabase project and contract. The canonical backend map and contract-check instructions are in the [desktop BACKEND.md](https://github.com/rumman2004/Gaan-Desktop/blob/main/BACKEND.md).

### Prebuild & Run
Because `modules/gaan-audio` is a custom Kotlin + Swift Expo module, generate the native folders before native builds:
```bash
npx expo prebuild --clean
```

**Android**
```bash
npx expo run:android
# Or standalone debug/release APK via Gradle:
cd android
./gradlew assembleDebug
./gradlew assembleRelease
```

**iOS (macOS)**
```bash
npx expo prebuild --platform ios --no-install
cd ios && pod install && cd ..
npx expo run:ios
```

**Metro Dev Server Only**
```bash
npm start
```

---

## Verification

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm test            # Jest + React Native Testing Library
```

---

## License

Licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE) for full terms.
