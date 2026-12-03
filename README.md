# PROVISIONAL: built on an unverified contract

Live Supabase deployment, Realtime authorization, Cron, and real-device playback
have not been verified. This implementation is not release-ready; see
[MOBILE_HANDOFF.md](./MOBILE_HANDOFF.md), [MOBILE_PLAN.md](./MOBILE_PLAN.md),
and [MOBILE_TEST_CHECKLIST.md](./MOBILE_TEST_CHECKLIST.md) for the current
boundary and remaining live verification.

# GAAN Mobile (Android & iOS)

React Native + Expo Development Build port of the **GAAN** desktop music streaming & local library app (`D:\Rumman Ahmed\Projects\depolyed\gaan desktop`), with full feature parity across playback DSP, discovery, lyrics, offline M4A downloads, Listen-Together rooms, Spotify import/matching, AI Smart Shuffle, and GAAN Replay.

---

## Project Architecture

- **Framework**: Expo SDK 58 Development Build (`expo-dev-client` + `npx expo prebuild`) with TypeScript (`strict: true`)
- **State**: Zustand 5 persisted stores (`src/store/`) backed by `expo-file-system` JSON files, `@react-native-async-storage/async-storage`, and `expo-secure-store` (Keystore / Keychain)
- **Navigation & Responsive Chrome**: Custom history-stack shell (`src/navigation/RootNavigator.tsx`) adapting cleanly between:
  - **Phone (`width < 768`)**: TopBar, 4-tab Bottom Bar (`Home`, `Explore`, `Search`, `Library`), overflow/avatar shortcuts (`Downloads`, `Local Music`, `Replay`, `Podcasts`, `Spotify`, `Settings`), sticky expandable Miniplayer, Android hardware `BackHandler`
  - **Tablet (`width >= 768`)**: Persistent 3-pane desktop layout (`Sidebar` library rail | main view | collapsible `RightRail` for Queue, Details, Lyrics, or Room)
- **Native Audio & Media Engine (`modules/gaan-audio/`)**:
  - **Android (Kotlin)**: Dual Media3 `ExoPlayer` decks (`deckA`/`deckB`), smooth crossfade gain ramping, Android `DynamicsProcessing` 10-band graphic EQ + post-EQ auto-headroom limiter, `Visualizer` 32-band FFT spectrum analyzer, pitch-preserving playback speed (`0.5x–2.0x`), skip silence, `MediaSessionCompat` + `GaanPlaybackService` (`foregroundServiceType="mediaPlayback"` MediaStyle notification), audio route switching, native `MediaMetadataRetriever` tag/artwork extraction, and `CookieManager` HttpOnly cookie bridge.
  - **iOS (Swift)**: Dual `AVPlayer` decks with `MTAudioProcessingTap` DSP (`AVAudioUnitEQ` 10-band peaking EQ + dynamic limiter + `vDSP` 32-band FFT), `MPNowPlayingInfoCenter` & `MPRemoteCommandCenter` lockscreen controls, `AVRoutePickerView` AirPlay route sheet, `AVAsset` tag/artwork extraction, and `WKWebsiteDataStore` HttpOnly cookie bridge.

---

## Setup

### Prerequisites
- **Node.js** >= 20 and **npm**
- **Android**: Android Studio / Android SDK (`compileSdk 37`, `targetSdk 36`, `minSdk 24`, `NDK 27`), JDK 17+ (JDK 21/24 recommended)
- **iOS**: macOS with Xcode 16+, CocoaPods (`pod install`), iOS deployment target >= 16.4
- *(Optional)* EAS CLI (`npm i -g eas-cli`) for cloud builds & Play Store / App Store submission

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env
```
Fill `.env` with your Supabase configuration (leave blank to run offline / guest-only with local music, search & YouTube Music streaming):
- `EXPO_PUBLIC_SUPABASE_URL` & `EXPO_PUBLIC_SUPABASE_ANON_KEY`: Cloud accounts, Google OAuth, encrypted sync, and Listen-Together Rooms

Provider credentials are no longer accepted in mobile builds or Settings. Any
provider key previously saved in Settings must be revoked at its provider.

---

## Running in Development

### Prebuild Native Projects (`android/` & `ios/`)
Because `modules/gaan-audio` is a custom Kotlin + Swift Expo module, run prebuild to generate/sync the native projects before building:
```bash
npx expo prebuild --clean
```

### Android (Emulator or USB Device)
```bash
# Build & install native debug dev client + launch Metro
npx expo run:android

# Or build the standalone debug APK directly via Gradle:
cd android
./gradlew assembleDebug
```
*(On Windows PowerShell use `.\gradlew assembleDebug`; output APK is placed under `android/app/build/outputs/apk/debug/app-debug.apk`.)*

### iOS (macOS Xcode Simulator or Device)
```bash
# Install native Pods and run on iOS Simulator:
npx expo prebuild --platform ios
cd ios && pod install && cd ..
npx expo run:ios

# Or build directly with xcodebuild on macOS:
xcodebuild -workspace ios/Gaan.xcworkspace -scheme Gaan -configuration Debug -sdk iphonesimulator -derivedDataPath ios/build
```

### Start Metro Dev Server Only
```bash
npm start
```

---

## Verification & Testing

```bash
# TypeScript strict check
npm run typecheck

# ESLint check
npm run lint

# Jest unit + React Native Testing Library component tests
npm test
```

---

## Release Builds

### Android Signed Release APK / AAB
1. Generate a release keystore (`keytool -genkeypair ... -keystore my-release-key.jks`) and configure signing in `android/gradle.properties` or via EAS credentials.
2. Build an Android App Bundle (`.aab`) or release APK:
   ```bash
   cd android
   ./gradlew bundleRelease   # Play Store AAB
   ./gradlew assembleRelease # Direct sideload APK
   ```

### iOS App Store IPA (macOS / EAS Build)
- Using Xcode: open `ios/Gaan.xcworkspace`, select your Apple Team under **Signing & Capabilities**, then **Product > Archive**.
- Or build reproducibly in the cloud on any OS via EAS:
  ```bash
  eas build --platform android --profile production
  eas build --platform ios --profile production
  ```
