# PROVISIONAL: built on an unverified contract

# Mobile Account Playback Implementation Plan (`MOBILE_PLAN.md`)

Audit completed against **Gaan Mobile** (`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`) and desktop reference contract **0c8a854** (`MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `DESIGN.md`, `supabase/migrations/0006-playback-devices.sql`, `0007-playback-cleanup.sql`). Live Supabase deployment, Realtime private channel authorization, pg_cron execution, and multi-device audio have not been verified yet (`LIVE_TEST_RUNBOOK.md`: NOT RUN).

---

## 1. Existing Mobile Systems Audited

- **Auth & Sessions (`src/services/auth.ts`, `src/store/session.ts`, `src/services/secure.ts`)**:
  - Single Supabase JS v2 client (`getSupabaseClient()`) with `autoRefreshToken: true`, Keystore/Keychain session persistence (`supabase_session`), `onPlaybackAuthChanged` listener hook, and `authenticatedUserId()`.
  - *Gap found*: `profile.deviceId` is erased on `signOut()` (`writeData("profile", null)`) and `resetAllAppData()`. Playback device UUID & custom device name must persist independently (Keystore/Keychain + non-profile installation store) so restarts and re-logins preserve the installation identity cleanly without touching logout behavior.
  - *Gap found*: `getSupabaseClient()` emits `TOKEN_REFRESHED`, `SIGNED_OUT`, `SIGNED_IN`, and `USER_UPDATED`, but no Supabase Realtime auth-sync helper exists yet for long-lived private `playback:<userId>:<transportEpoch>` subscriptions (`supabase.realtime.setAuth(accessToken)`).
- **Audio Engine & Native Bridge (`src/services/audio.ts`, `src/services/audioBridge.ts`, `modules/gaan-audio/`)**:
  - Dual-deck native playback (`A` / `B`) via ExoPlayer (Android, `GaanAudioModule.kt` + `GaanPlaybackService.kt` foreground service + `MediaSessionCompat`) and `AVPlayer` + `MTAudioProcessingTap` (iOS, `GaanAudioModule.swift` + `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter` + `AVAudioSession` interruption/route observers).
  - *Gap found*: No ownership lease gate (`src/services/playbackSync/audioGate.ts`) currently restricts `loadTrack`, `playNativeDeck`, standby crossfade deck loads, retries, `armSilenceTail`, OS resume, or `useAutoplay`.
  - *Gap found*: Ordinary pause in `audio.ts` (`startPpRamp(0)` / 150ms fade) would leak brief audio when another device claims ownership. Need an immediate `silenceAudio()` path calling `stopNativeDeck("A")` & `stopNativeDeck("B")`, aborting fades/timers/retries via incremented `loadSeq` & `transitionToken`, and clearing/updating OS Now Playing appropriately.
  - *Gap found (Android)*: `GaanAudioModule.kt` enables `setAudioAttributes(attrs, true)` and `setHandleAudioBecomingNoisy(true)`, but `Player.Listener` does not forward OS-initiated focus loss or noisy-disconnect pauses (`onPlayWhenReadyChanged` reasons `AUDIO_FOCUS_LOSS`, `AUDIO_BECOMING_NOISY`) to `onRemoteAction` for state sync back to remote devices. Adding this ensures Android and iOS report interruptions identically.
- **Player Store & UI Chrome (`src/store/player.ts`, `src/components/PlayerBar.tsx`, `src/components/layout/FloatingMiniPlayer.tsx`, `src/components/NowPlayingModal.tsx`, `src/components/SeekBar.tsx`, `src/screens/SettingsScreen.tsx`)**:
  - Phone chrome renders `FloatingMiniPlayer` above `FloatingTabBar` (`AppShell.tsx`); full screen renders `NowPlayingModal.tsx` with `SeekBar` & `VolumeRow`; tablet renders 3-column `PlayerBar.tsx` + `RightRailPanel`.
  - `SeekBar` reads `position` directly from `usePlayer`; in remote mode, progress must project smoothly from authoritative `(positionMs, anchorMs, playing, playbackRate, serverClockOffset)` without triggering local audio decks or seek jumps when idle.
  - `usePlayer` actions must route through `playbackSync/intent.ts` (`installPlayerRouting()`) when signed in & connected, switching cleanly back to local/guest mode when signed out or explicitly choosing offline/guest local playback.
- **Rooms (`src/services/rooms.ts`, `src/store/room.ts`)**:
  - Must remain intact and isolated; account handover must never invoke `room_leave` on behalf of the new active player, and active Room sessions isolate local playback routing cleanly (`inRoom()` check).

---

## 2. Files to Add and Change

### New Files
- `src/services/playbackSync/types.ts` — Portable contract types from `mobile-handoff/`
- `src/services/playbackSync/math.ts` — Epoch/seq comparison & position projection from `mobile-handoff/`
- `src/services/playbackSync/validation.ts` — Strict RPC response, state, queue page & receipt validators from `mobile-handoff/`
- `src/services/playbackSync/intent.ts` — Intent router & internal-update guard from `mobile-handoff/`
- `src/services/playbackSync/service.ts` — Authoritative lease/ack/sync coordinator from `mobile-handoff/`
- `src/services/playbackSync/connectDevices.ts` — Pure Connect device list & transfer state machine from `mobile-handoff/`
- `src/services/playbackSync/useConnectDevices.ts` — React Native hook wrapper from `mobile-handoff/`
- `src/services/playbackSync/deviceIdentity.ts` — Persistent installation UUID (SecureStore + fallback), new process `instanceId`, editable device name (default OS device model), platform/app version helpers, and `crypto.randomUUID` fallback via `expo-crypto`
- `src/services/playbackSync/transport.ts` — Mobile Supabase RPC (`playback_request`), private Realtime (`playback:<userId>:<transportEpoch>`) with `setAuth()`, exponential backoff with jitter (`1..30s`), `type: "mobile"` normalization on `register`, 5s foreground heartbeat, and `AppState` foreground/background suspend & resync
- `src/services/playbackSync/audioGate.ts` — Native audio lease flag & abort gate
- `src/services/playbackSync/remoteProgress.ts` — Projected server timeline & drift-corrected timer for remote mode (`Playing on <device>`)
- `src/services/playbackSync/controller.ts` — Mobile runtime wiring `PlaybackSyncService`, `PlaybackAudioAdapter`, `usePlayer` routing (`installPlayerRouting`), `App.tsx` lifecycle (`startPlaybackSync`/`stopPlaybackSync`), `ConnectDevicesController` singleton + rename/remove/remove-others helpers
- `src/store/playback.ts` — Reactive Zustand store mirroring `PlaybackLocalState` + device identity/name state + computed `useRemoteDeviceLabel()`
- `src/components/ConnectDeviceButton.tsx` — Shared `"Connect to a device"` trigger button (full & compact variants, accent when playing remotely, online badge dot when >1 devices online)
- `src/components/DevicePickerModal.tsx` — Gesture-friendly bottom sheet ("This phone" first, live online devices, offline/stale >=20s unselectable, equalizer active state, Connecting/Applied/Timeout/Retry states, empty state, >=44pt touch targets, haptics, safe areas)
- `__tests__/playbackSync.test.ts` & `__tests__/playbackConnectUI.test.tsx` — Comprehensive offline tests (core state machine, conflict resolution, simulated transport, command execution/receipts, reconnect & foreground resync, offline-owner exclusion, remote mode UI, DevicePicker flow)
- `MOBILE_TEST_CHECKLIST.md` — Real-device & live multi-device pass/fail verification matrix

### Modified Files
- `src/types/index.ts` — Merge optional `originDeviceId?: string` into `Track`
- `src/services/auth.ts` — Expose `refreshSupabaseSession()`, `getCurrentAccessToken()`, `ensureValidSession()` helpers alongside `onPlaybackAuthChanged`
- `src/services/audio.ts` & `src/services/autoplay.ts` — Enforce `playbackAudioAllowed()` lease gate across `loadTrack`, standby blend arming, `onTrackEnded`, `handleFailure` retries, OS remote actions, immediate `silenceAudio()`, and pause `autoplay` when remote
- `modules/gaan-audio/android/src/main/java/expo/modules/gaanaudio/GaanAudioModule.kt` — Emit `onRemoteAction("pause")` when ExoPlayer pauses from audio focus loss or `AUDIO_BECOMING_NOISY`
- `App.tsx` — Bootstrap `installPlayerRouting()` and reactive `startPlaybackSync` / `stopPlaybackSync` keyed on live authenticated user session + token refresh / revocation, plus global `<DevicePickerModal />`
- `src/store/ui.ts` — Add `devicePickerOpen`, `openDevicePicker()`, `closeDevicePicker()`
- `src/components/NowPlayingModal.tsx`, `src/components/layout/FloatingMiniPlayer.tsx`, `src/components/PlayerBar.tsx`, `src/components/SeekBar.tsx` — Remote playback indicator (`"Playing on <device>"`), live interpolated progress, and `"Connect to a device"` icon triggers
- `src/screens/SettingsScreen.tsx` — Device Name editor, Playback Sync connection status indicator, `"Remove other playback devices"`, and `"Remove from playback devices"` action (explicitly distinguishing playback revocation from Supabase Auth sign-out)
- `PROGRESS.md` & `README.md` — Maintain PROVISIONAL banners and per-phase verification evidence

---

## 3. How `playbackSync` Plugs Into Mobile Player & Lifecycle

1. **Startup & Restart Safety**:
   - `App.tsx` installs `installPlayerRouting()` once and watches auth/session transitions. On authenticated startup, `usePlayer` hydrates local persisted queue as **paused** (`playing: false`); `engineBoot()` loads metadata only if guest/local or waits for `playbackSync` hydration (`playing` never auto-starts unexpectedly if lease is absent).
2. **Auth & Transport Lifecycle (`transport.ts`)**:
   - Reads installation `deviceId` (persisted independently in `SecureStore` / un-wiped installation key) and generates a fresh `instanceId` UUID per process lifetime.
   - Calls `playback_request(..., "register", ...)` normalizing `type: "mobile"`.
   - Subscribes to `state.topic` (`playback:<userId>:<transportEpoch>`) via `supabase.channel(topic, { config: { private: true } })`, syncing latest JWT via `supabase.realtime.setAuth(token)` on subscribe and every `TOKEN_REFRESHED`.
   - Foreground heartbeat runs every `5s` only while `AppState.currentState === "active"`. On background/inactive transition, stops heartbeat timer cleanly (relying on server 20s expiry unless active foreground/audio keeps lease, and **silences/releases or maintains audio lease strictly per `playbackAudioAllowed()`**). On returning to `active`, re-registers/resyncs `get`, rotates/rejoins topic if `transportEpoch` changed, and reconciles queue without replaying stale intents.
   - Exponential backoff (`1s -> 30s`, +20% jitter) on HTTP/network/channel failures + network connectivity recovery trigger (`online` / `AppState`).
3. **Active Phone vs Remote Phone (`controller.ts`)**:
   - **Active (`hasLease && isLocal(state)`)**: `applyState(..., true, desired)` pushes queue/index/position/settings into `usePlayer` (`withPlaybackInternal`) and drives `modules/gaan-audio`. Commands only `ack("applied")` once `waitForAudio()` / local reducer confirms execution, and publish measured `positionMs` every ~250ms debounce + periodic progress sync.
   - **Remote (`!isLocal(state)`)**: `silence()` immediately stops both native decks (`stopNativeDeck("A" | "B")`, `updateNativeNowPlaying(null)`), sets `playbackAudioAllowed(false)`, keeps `usePlayer` hydrated for display + `remoteProgress` projection (`Playing on <deviceName>`), and routes every UI play/pause/seek/volume/queue gesture through `service.command(...)` targeting the active device.
