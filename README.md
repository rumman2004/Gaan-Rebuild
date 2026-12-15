# GAAN Mobile (Android & iOS)

**Free, open-source music streaming and local library player for Android & iOS** — built with Expo SDK 58, React Native, TypeScript, and a custom native Kotlin + Swift DSP audio engine.

**[Website](https://gaan.website)** · **[Releases](https://github.com/rumman2004/Gaan-Rebuild/releases)** · **[CI Workflow](.github/workflows/build-mobile.yml)** · **[Desktop App](https://github.com/rumman2004/Gaan-Desktop)** · **[License](LICENSE)**

[![Latest Release](https://img.shields.io/github/v/release/rumman2004/Gaan-Rebuild?label=release&color=a8324a)](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)
[![Build Status](https://github.com/rumman2004/Gaan-Rebuild/actions/workflows/build-mobile.yml/badge.svg)](https://github.com/rumman2004/Gaan-Rebuild/actions/workflows/build-mobile.yml)
[![License: GPL-3.0](https://img.shields.io/github/license/rumman2004/Gaan-Rebuild?color=a8324a)](LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-Android%207%2B%20%C2%B7%20iOS%2016.4%2B-1f6f5c)](#installation)

---

## Highlights

- **Ad-Free Streaming & Unified Local Library** — Stream YouTube Music's public catalog without signing into Google, alongside local audio files (`MP3`, `M4A/AAC`, `FLAC`, `OGG`, `Opus`, `WAV`) in one unified queue.
- **Native Dual-Deck Audio DSP (`modules/gaan-audio/`)** — Custom Kotlin & Swift audio engine supporting dual-deck crossfade, a 10-band equalizer with auto-headroom limiting, 32-band real-time FFT spectrum analysis, pitch-preserving playback speed (`0.5x–2.0x`), skip silence, and native lockscreen/notification media controls.
- **Synchronized Lyrics & Offsets** — Real-time synced lyrics with per-track timing offset adjustments and dedicated fullscreen lyrics view.
- **Responsive Phone & Tablet Layouts** — Phone mode (`< 768px`) pairs a compact 4-tab bar and swipe-down Now Playing sheet with a lightweight queue popup; Tablet mode (`>= 768px`) opens a persistent 3-pane workspace with sidebar library navigation and collapsible right rail.
- **Cloud Sync, Rooms & Spotify Import** — Optional Supabase-backed account library/settings sync (with independent playback on each device), Listen-Together Rooms, and public Spotify playlist matching/import.
- **Offline Downloads & Replay Stats** — Save tracks for offline playback, track listening streaks and top artists/songs, and export 1080×1920 Replay story cards.
- **Custom Designer Themes** — Switch between **System**, **Dark**, **Light**, **Olive**, and **Pookie** palettes with dynamic album-cover accents.

---

## Installation

Prebuilt installers are published on **[GitHub Releases](https://github.com/rumman2004/Gaan-Rebuild/releases/latest)**:

| Platform | Artifact | Notes |
|---|---|---|
| **Android** (7.0+) | `Gaan-Android-<version>.apk` | Direct APK install (enable *Install unknown apps* if prompted) |
| **iOS** (16.4+) | `Gaan-iOS-<version>-unsigned.ipa` | Unsigned IPA for AltStore, SideStore, Sideloadly, or TrollStore |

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

[`.github/workflows/build-mobile.yml`](.github/workflows/build-mobile.yml) runs TypeScript, ESLint, and Jest checks on every push/PR to `main`, builds both Android APK and iOS IPA artifacts on `workflow_dispatch` or `v*` tags, and attaches release assets automatically on version tags (`v*`).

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
