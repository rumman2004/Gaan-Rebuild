# Mobile multi-device playback plan

**PROVISIONAL: built on an unverified contract.** Live Supabase deployment,
Realtime authorization, Cron, and real-device acceptance have not been verified.
This plan is not a release approval.

## Audit findings

- App startup is in [App.tsx](./App.tsx): storage and Auth initialize before
  `engineBoot`, then AutoPlay and the local-file launch handler run. The player
  store persists the queue but deliberately does not persist `playing`; startup
  loads its current track paused. Playback sync must start after Auth is restored
  and before any account-mode audio can emit; remote hydration must not auto-play.
- Auth lives in [src/services/auth.ts](./src/services/auth.ts), using one
  `getSupabaseClient()` client, persisted Supabase access/refresh tokens through
  [src/services/secure.ts](./src/services/secure.ts), and the existing password /
  Google PKCE flows. `authenticatedUserId()` additionally checks the local
  account profile. The existing profile's `deviceId` is an app-profile identity
  and should not be reused for playback registration. Auth currently exposes
  neither the live session ID nor a token-refresh listener to playback code.
- [src/store/player.ts](./src/store/player.ts) persists queue/index/position and
  queue modes, with direct actions for play, queue edits, skip, seek, volume,
  shuffle and repeat. Calls also originate in screens, AutoPlay, Rooms, media
  buttons and native remote actions; a UI-only adapter would be bypassable.
- [src/services/audio.ts](./src/services/audio.ts) owns two-deck playback,
  stream resolution, retry, crossfade, silence trimming, progress, listening
  history and media actions. It subscribes to the player store and calls native
  play/load from many async paths. An account-owner gate must therefore be
  enforced in the native module for both decks and paired with JS generation
  checks; hydration needs a no-intent guard to avoid feedback loops.
- [src/services/audioBridge.ts](./src/services/audioBridge.ts) wraps
  `modules/gaan-audio`. The Android ExoPlayer decks are controlled by the Expo
  module while `GaanPlaybackService` publishes the media notification; the
  service does not own the deck/coordinator lifecycle. iOS exposes AVPlayer,
  Now Playing, remote commands and interruption/route events. Neither platform
  currently has account/epoch/lease fencing. iOS currently resolves several
  async bridge calls before its queued main-thread operation completes; this is
  insufficient evidence for an applied command receipt or a silence barrier.
- The existing Rooms service has an independent Supabase private-channel/RPC
  lifecycle and must not be repurposed as playback transport. Rooms updates also
  mutate the same player store, so ownership-aware routing must explicitly
  preserve its existing host/guest behavior.
- Phone mini-player is [src/components/layout/FloatingMiniPlayer.tsx](./src/components/layout/FloatingMiniPlayer.tsx);
  the tablet player bar is [src/components/PlayerBar.tsx](./src/components/PlayerBar.tsx);
  full-screen controls are [src/components/NowPlayingModal.tsx](./src/components/NowPlayingModal.tsx).
  The global overlays are mounted by App. A new device sheet belongs in this
  shared shell, with one controller/source, safe-area-aware native modal layout,
  and controls that do not change the phone's system volume when controlling a
  remote owner.
- [src/screens/SettingsScreen.tsx](./src/screens/SettingsScreen.tsx) has an
  Account pane suitable for playback-device name, connection state and the
  explicitly playback-only removal action. It must not call that action “Log
  out” or imply that it revokes Supabase Auth.
- Existing Supabase calls are in Auth/Rooms/sync services; the portable handoff
  supplies the RPC contract, runtime validators, service, ConnectDevices
  controller and hook. The handoff assets were copied into this project and all
  seven source files match the desktop bundle byte-for-byte. The bundle
  typechecks under the mobile TypeScript configuration. Its desktop `type` value
  must be normalized only at the mobile transport boundary.

## Planned files and boundaries

### Add

- `src/services/playbackSync/`: the seven verbatim portable files plus a mobile
  Supabase RPC/private-Realtime adapter, stable installation identity, lifecycle
  coordinator, state store and audio adapter. Keep platform APIs out of the
  portable files; use authenticated `playback_request` only and never a service
  role key.
- `src/components/ConnectDeviceSheet.tsx`: accessible device list/sheet and
  connecting/error/empty states; source/controller remain in the service layer.
- `__tests__/playbackSync.test.ts`, transport/lifecycle/native-gate tests and
  device-picker/remote-mode component tests using simulated RPC/Realtime only.
- `MOBILE_TEST_CHECKLIST.md`: offline status plus a live pass/fail table whose
  real-device rows remain NOT RUN until credentials and explicit authorization
  exist.

### Change

- `src/types/index.ts`: add the handoff's `originDeviceId` Track field without
  changing local paths or unrelated Track consumers; wire serialization uses a
  whitelist and never sends a path or resolved stream URL.
- `src/services/auth.ts` and `src/services/secure.ts`: expose safe Auth state /
  refresh notifications from the existing client and coordinate teardown before
  sign-out, without introducing a second client or changing sign-in flows.
- `src/services/storage.ts`: keep the playback UUID and editable device name in
  a dedicated installation record that survives profile logout; use the
  installed secure UUID implementation and create one process instance UUID.
- `App.tsx`: start/stop the coordinator from restored authenticated account
  state; observe AppState and account transitions. Foreground re-entry performs
  re-register/subscribe/resync. Startup and restart are silent; guest/local
  behavior remains unchanged.
- `src/store/player.ts`, `src/services/audio.ts`, and
  `src/services/audioBridge.ts`: create a shared intent/hydration boundary,
  serialize snapshots/commands, fence stale asynchronous work, route native
  media controls through that boundary, and reconcile actual engine completion.
  Remote hydration remains metadata-only and emits no local history/room events.
- `modules/gaan-audio/index.ts`, Android Kotlin module/service and iOS Swift
  module: add an atomic account/instance/epoch lease gate for both decks, a
  conservative monotonic native cutoff and a completion-aware silence barrier;
  keep existing focus, route, notification and lock-screen integration.
- `src/components/PlayerBar.tsx`, `src/components/layout/FloatingMiniPlayer.tsx`,
  `src/components/NowPlayingModal.tsx`, and `App.tsx`: add shared device controls,
  remote metadata/progress/control presentation, and the device sheet with
  accessible touch targets, safe-area handling and haptics.
- `src/screens/SettingsScreen.tsx`: add rename, connection status and playback
  registration removal with explicit playback-only semantics.
- `README.md` and `PROGRESS.md`: retain the provisional banner until live
  verification passes; record phase evidence and blockers.

## Integration sequence

1. Preserve the current auth client and use its signed-in user JWT for the exact
   RPC envelope. Register one persisted installation UUID, new instance UUID,
   mobile type/platform and app version. Subscribe to the server-returned private
   topic, then fetch authoritative state/queue; reconnect and foreground recovery
   repeat registration and reconciliation without replay or auto-claim.
2. A lifecycle adapter owns the 5-second foreground heartbeat, token refresh and
   channel re-authentication, jittered reconnect, AppState/network wake and
   account-generation cancellation. Background timers are not promised: the
   native owner gate cuts off audio conservatively before lease expiry. OS-killed
   state expires server-side and relaunch is paused.
3. Transfer/state/commands reconcile by `ownerEpoch` and `seq`; queue pages are
   revision-checked. Only the current native owner with a valid lease may execute
   audio. The existing audio service owns source resolution/DSP/crossfade; native
   completion and both-deck silence must be real before acknowledgements.
4. Route user intents through one adapter. An internal apply guard prevents
   server hydration from creating another command. All 18 desktop command types
   share the existing SQL reducer and payload-free receipt. Room-originated
   changes and guest/local playback remain separate and covered by regressions.
5. A shared ConnectDevicesController drives mini/full player and settings. It
   filters offline/stale rows, waits for the matching terminal transfer receipt,
   and never optimistically overrides ownership. Remote controls use the active
   device state, not native local volume/audio.
6. Validate offline with simulated RPC/Realtime and the real service/controller,
   focused Jest tests, typecheck/lint and Android build where available. iOS
   compilation requires macOS/Xcode; do not claim it on Windows. Do not call the
   live backend or set LIVE_VERIFICATION_STATUS to PASSED.

## Baseline and current boundary

- Mobile `npm run typecheck`: PASS before implementation.
- Mobile `npm run lint`: 0 errors, 87 existing warnings.
- Mobile `npm test -- --runInBand`: 10 suites, 48/48 tests passed.
- Desktop preflight: clean at `0c8a85451b020938bf89f096c16e2e3ed9357da9`;
  migrations 0006/0007 and exact RPC/channel/receipt grants match the handoff.
- LIVE_VERIFICATION_STATUS is `NOT_RUN`; no live requests are authorized or
  performed. Mobile implementation remains provisional.
