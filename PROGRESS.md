# PROVISIONAL: built on an unverified contract

Live verification against Supabase (`LIVE_TEST_RUNBOOK.md`) has **NOT RUN** yet (`Global Auth logout` is `BLOCKED` by current playback-only revocation semantics). Do not treat this mobile port as release-ready until the live multi-device scenarios in `MOBILE_TEST_CHECKLIST.md` pass with real credentials.

## Native fencing verification boundary

The five fencing fixes have offline regression coverage, but real-device verification is still required. Android `compileDebugKotlin` passed and Expo iOS autolinking resolves the local `gaan-audio` pod. Swift cannot be compiled on this Windows machine, so these iOS pieces remain untested until an iOS/macOS build: lease-required AVPlayer load/play rejection, older-epoch rejection, monotonic lease watchdog expiry and silence, `resumeRequested` interruption gating after takeover, and async dual-deck stop/timeout behavior.

### Required real-device fencing scenarios (all currently NOT RUN)

| Scenario | Fixes exercised | Expected result |
| --- | --- | --- |
| Take over during background playback | Silence barrier, native lease, watchdog | Old device stops both native decks before `stop_ack`; the new owner is the only audible device. |
| JS suspended while playing | Native lease, native watchdog | Let JS suspend with the phone playing, then withhold renewal; native audio stops at the monotonic deadline and emits expiry. |
| Call interruption after takeover | iOS interruption resume, stale owner UI | Interrupt the old device after another device takes over; it must not resume and must show no active-owner accent/label. |
| Rapid transfer back and forth | Silence barrier, stale owner UI, lease epochs | Transfer A -> B -> A repeatedly; each loser silences before acknowledgement, and only the newest owner is labelled/accented. |
| Killed app while playing | Native watchdog, stale owner UI | Kill the active app without JS cleanup; audio stops on deadline, and the device becomes stale/offline with no `Playing on` label. |
| Slow audio stop during takeover | Silence barrier and timeout fallback | Delay native stop beyond 1500 ms; no `stop_ack` is sent, ownership is not retained, and both decks are paused/muted as the last resort. |

## Items Depending on Live Verification
- Live `playback_request` RPC calls against deployed migrations `0006` and `0007` and scheduled `pg_cron` (`gaan-playback-presence`, `gaan-playback-retention`) execution.
- Private Realtime Broadcast delivery & RLS predicate `playback_topic_ok` denial across accounts (Account A vs Account B).
- Real Android/iOS ↔ Electron desktop handoff, lock-screen controls, interruption handling, background/killed expiry (>20s), JWT refresh continuity, and `remove` / `remove_others` token fencing.

---

## Multi-Device Playback Implementation Progress

- [x] **Step 0 — Preflight Gate**
  - Verified desktop git repo clean at `0c8a85451b020938bf89f096c16e2e3ed9357da9` and read `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `DESIGN.md`, `LIVE_TEST_RUNBOOK.md`, and `PROGRESS.md`.
  - Copied `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, and `mobile-handoff/` into this project; confirmed all 7 portable `playbackSync` files match desktop byte-for-byte via SHA-256 and pass `tsc --noEmit`.
  - Verified `0006-playback-devices.sql` and `0007-playback-cleanup.sql` contracts (`playback_request`, `PlaybackCommandReceipt` without payload, `playback_topic_ok`, `authenticated` grants).
  - Entered **PROVISIONAL MODE** because `LIVE_TEST_RUNBOOK.md` status is `NOT RUN`.

- [x] **Phase 1 — Audit & Architecture Plan**
  - Audited mobile auth (`src/services/auth.ts`, `src/store/session.ts`), storage (`src/services/storage.ts`), native audio (`src/services/audio.ts`, `src/services/audioBridge.ts`, `modules/gaan-audio`), player store (`src/store/player.ts`), UI chrome (`AppShell`, `FloatingMiniPlayer`, `NowPlayingModal`, `SeekBar`, `SettingsScreen`), and `modules/gaan-audio` background/interruption native code.
  - Documented findings and complete file/adapter architecture in [MOBILE_PLAN.md](MOBILE_PLAN.md).

- [x] **Phase 2 — Playback Sync Service & Transport**
  - Implemented stable UUID device identity & editable printable name (`1-64` chars, independent of `gaan:profile`) in [identity.ts](src/services/playbackSync/identity.ts).
  - Implemented `SupabasePlaybackTransport` (`playback_request` RPC, private Realtime Broadcast `topic` subscription, JWT `reauthenticate`, `type: "mobile"` normalization) in [transport.ts](src/services/playbackSync/transport.ts).
  - Implemented `MobilePlaybackCoordinator` (`5s` foreground heartbeat, background suspend/disconnect unless actively holding lease & playing locally, exponential backoff `1s..30s`, `NetInfo` + `AppState` + `onPlaybackAuthChanged`, `TOKEN_REFRESHED` re-auth, `renameDevice`, `removeFromPlaybackDevices`) in [lifecycle.ts](src/services/playbackSync/lifecycle.ts).
  - Verified with offline suites (`playbackIdentity`, `playbackSync`, `playbackLifecycle`, `playbackTransport`).

- [x] **Phase 3 — Phone as Active Player & Native Audio Gating**
  - Added [audioGate.ts](src/services/playbackSync/audioGate.ts) and [playback.ts](src/store/playback.ts) to fence local native audio and track active/remote device ownership.
  - Added `silenceAudio()`, `syncPlaybackAudio()`, `getMeasuredPositionSec()`, and `playbackAudioAllowed()` guards across [audio.ts](src/services/audio.ts) and [autoplay.ts](src/services/autoplay.ts) so revoked/remote states immediately stop native ExoPlayer/AVPlayer playback, skip Radio AutoPlay, and restart silently without auto-playing.
  - Emitted OS `"pause"` remote action on Android audio focus loss / becoming noisy in [GaanAudioModule.kt](modules/gaan-audio/android/src/main/java/expo/modules/gaanaudio/GaanAudioModule.kt).
  - Implemented [controller.ts](src/services/playbackSync/controller.ts) (`wireTrack` stripping local paths and preserving `originDeviceId`, `snapshot`, `applyState`, `waitForAudio`, `installPlayerRouting`, 250ms `publish` debounce, coordinator lifecycle) and hooked it into [App.tsx](App.tsx).
- [x] **Phase 4 — Phone as Remote Control UI**
  - Implemented interpolated server-clock timeline projection (`projectedRemotePositionSec`, `useDisplayedPlaybackPosition`) in [remoteProgress.ts](src/services/playbackSync/remoteProgress.ts) without invoking native audio.
  - Updated [FloatingMiniPlayer.tsx](src/components/layout/FloatingMiniPlayer.tsx), [NowPlayingModal.tsx](src/components/NowPlayingModal.tsx), [PlayerBar.tsx](src/components/PlayerBar.tsx), and [SeekBar.tsx](src/components/SeekBar.tsx) to show `"Playing on <device name>"`, live remote seek progress, remote volume control, and disabled/retry UI when disconnected or revoked.
- [x] **Phase 5 — Quick Device Switch & Settings**
  - Added `devicePickerOpen`, `openDevicePicker`, and `closeDevicePicker` to [ui.ts](src/store/ui.ts).
  - Created [ConnectDeviceButton.tsx](src/components/ConnectDeviceButton.tsx) and mounted it in [FloatingMiniPlayer.tsx](src/components/layout/FloatingMiniPlayer.tsx), [NowPlayingModal.tsx](src/components/NowPlayingModal.tsx), and [PlayerBar.tsx](src/components/PlayerBar.tsx).
  - Created [DevicePickerModal.tsx](src/components/DevicePickerModal.tsx) using `ConnectDevicesController` & `useConnectDevices`, mounted globally in [App.tsx](App.tsx), supporting `"This phone"` first ordering, phone/desktop/web icons, active indicator, stale/offline exclusion, empty/retry states, `Connecting` / `Switched` / `Error` / `Timeout` feedback, `>=44pt` touch targets, and haptics.
  - Added Playback Devices section (editable device name, connection status/retry, remove other devices, and remove this device without logging out) in [SettingsScreen.tsx](src/screens/SettingsScreen.tsx).
- [x] **Phase 6 — Offline Verification, Tests & Checklist**
  - Added offline integration & RNTL test suites [playbackAudioAndRemote.test.ts](__tests__/playbackAudioAndRemote.test.ts) and [devicePickerUI.test.tsx](__tests__/devicePickerUI.test.tsx).
  - Documented all live multi-device scenarios (`NOT RUN`) and `Global Auth logout` (`BLOCKED`) in [MOBILE_TEST_CHECKLIST.md](MOBILE_TEST_CHECKLIST.md).
  - Verified cleanly offline: `tsc --noEmit` (0 errors), `eslint .` (0 errors), `jest` (**16 suites, 82/82 tests passed**), Android `:gaan-audio:compileDebugKotlin` + `@react-native-community/netinfo` Gradle compilation (`BUILD SUCCESSFUL`), and iOS `expo-modules-autolinking` resolution.
  - Desktop project (`D:\Rumman Ahmed\Projects\depolyed\gaan desktop`) remained strictly unmodified (`git status` clean).
