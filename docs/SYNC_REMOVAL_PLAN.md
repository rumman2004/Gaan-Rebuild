# Playback Sync Removal & Local-Only Rewire Plan

Shared Backend: Supabase project `"gaan-desktop"` (ref `hbzwisaftgjkcnnknhou`).  
Desktop Repo: `D:\Rumman Ahmed\Projects\depolyed\gaan desktop`  
Mobile Repo: `D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`

> Goal: Remove all multi-device playback sync ("active device", remote control, ownership fencing/lease, transfer/takeover, device picker, heartbeat, Realtime `playback:` channel) from Desktop, Mobile, native audio modules, and Supabase (in staged `0011` after clients ship), while leaving **Rooms**, **AI Pool**, **Auth**, **user_data cloud backup**, **Audio Focus**, **Background Audio**, and **Lock-screen / Media controls** untouched. Every device plays independently at the same time under the same account.

---

## 1. Safety & Restore Prerequisite (Before Phase 2 Edits/Deletions)

1. Handle existing uncommitted changes in both repos (e.g. Desktop's `supabase/migrations/` -> `supabase/sql-editor-history/` reorganization & `scripts/check-backend.mjs`; Mobile's `App.tsx` / `app.config.ts` / `src/utils/config.ts` / `MOBILE_HANDOFF.md` / `scripts/check-backend.mjs`).
2. Create an annotated restore tag **`pre-sync-removal`** in **both** repositories before deleting or editing any file in Phase 2.
3. Copy `0006-playback-devices.sql`, `0007-playback-cleanup.sql`, and `0009-playback-device-flags.sql` into `supabase/archive/` in the Desktop repo and preserve them permanently for rollback.

---

## 2. Deleted Files, Symbols, UI & Native Code

### 2.1 Desktop (`gaan desktop`) — Delete / Remove
- **Sync Service Layer (`src/services/playbackSync/` — delete entire directory, 9 files):**
  - `types.ts`, `service.ts`, `renderer.ts`, `intent.ts`, `math.ts`, `validation.ts`, `connectDevices.ts`, `connectDesktop.ts`, `useConnectDevices.ts`
- **Sync Store & Audio Gate (delete):**
  - `src/stores/playback.ts`
  - `src/lib/playback-audio-gate.ts`
- **Electron Sync Backend & IPC (delete / clean):**
  - Delete `electron/playback.ts`
  - Clean `electron/main.ts`: remove `import * as playback`, `src/services/playbackSync/validation` import, `startExit` `playback.disconnect()`, IPC handlers `playback:event` (sync), `playback:request`, `playback:identity`, `playback:start`, `playback:disconnect`, `playback:heartbeat`, auth lifecycle `playback.start()`/`disconnect()`, and `powerMonitor.on("resume")` `playback.heartbeatNow()`. *(Preserve IPC `playback:event` listener at L806 for `stats` listening telemetry.)*
  - Clean `electron/preload.ts`: remove `PlaybackAction`/`PlaybackEvent`/`PlaybackQueuePage`/`PlaybackResponse` imports and `playbackRequest`, `playbackIdentity`, `playbackStart`, `playbackDisconnect`, `playbackHeartbeat`, `onPlaybackEvent`. *(Preserve `playbackEvent` for Replay/stats telemetry.)*
- **Sync UI Components & CSS:**
  - Delete `src/components/DeviceSwitchButton.tsx`, `src/components/DevicePicker.tsx`, `src/components/DeviceRow.tsx`, `src/components/DeviceTypeIcon.tsx` *(Note: Audio output selection remains in `SettingsView.tsx` `OutputDevice`; if an inline PlayerBar output button is desired, keep a standalone AudioOutputButton without device sync)*
  - Remove `"Playing on <device>"`, remote `positionAt(...)` timer/poll, `usePlayback`, `useConnectDevices`, and `<DeviceSwitchButton />` from `src/components/PlayerBar.tsx`
  - Remove `usePlayback`, `renameDevice`, `removeOtherDevices`, and `<Group title="Playback devices">` from `src/views/SettingsView.tsx`
  - Remove `.device-switch-button*`, `.connect-close`, `.connect-online-dot`, `.connect-overflow-icon`, `.connect-device-*`, `.connect-retry`, `.connect-equalizer`, `@keyframes connect-bars`, and `.connect-normal-icon`/`.connect-overflow-icon` media query rules from `src/index.css`
  - Remove `Track.originDeviceId?: string` from `src/types.ts` (and `wireTrack` usages)
- **Scripts, Handoff Bundles, Docs & Sync Tests:**
  - Delete `mobile-handoff/` (9 files)
  - Delete `scripts/playback-second-device.mjs` and `"playback:simulate"` from `package.json`
  - Delete `scripts/check-backend.mjs` (or remove `playback_request` / `playback:` checks if retaining a pure auth check) & `"check:backend"` script if sync-only
  - Delete / remove sync sections in `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `LIVE_TEST_RUNBOOK.md`, `DESIGN.md`, `FEATURE_PARITY.md`, `docs/ARCHITECTURE.md`, `PROGRESS.md`, `README.md`
  - Delete sync tests: `tests/playback-sync.test.mjs`, `tests/connect-devices.test.mjs`, `tests/playback-sql.test.mjs`, `tests/playback-simulator.test.mjs`, `tests/playback-audio-gate.test.mjs`, `tests/backend-check.test.mjs`
  - Remove `setPlaybackAudioAllowed` from `tests/automix-harness.mjs` and mock `./playback` stubs from `tests/ipc-security.test.mjs`, `tests/ipc-fuzz.test.mjs`, `tests/phase7-backend.test.mjs`

### 2.2 Mobile (`Gaan IOS`) — Delete / Remove
- **Sync Service Layer (`src/services/playbackSync/` — delete entire directory, 14 files):**
  - `audioGate.ts`, `connectDevices.ts`, `controller.ts`, `diagnostics.ts`, `identity.ts`, `intent.ts`, `lifecycle.ts`, `math.ts`, `remoteProgress.ts`, `service.ts`, `transport.ts`, `types.ts`, `useConnectDevices.ts`, `validation.ts`
- **Sync Store & UI State:**
  - Delete `src/store/playback.ts`
  - Clean `src/store/ui.ts`: remove `devicePickerOpen`, `openDevicePicker`, `closeDevicePicker`
  - Clean `src/types/index.ts`: remove `Track.originDeviceId?: string`
- **Sync UI Components & Screens:**
  - Delete `src/components/ConnectDeviceButton.tsx` and `src/components/DevicePickerModal.tsx` *(Note: Audio output modal stays accessible via `OutputRouteModal` + Player dock `Speaker` button + Settings)*
  - Clean `src/components/NowPlayingModal.tsx`: remove remote/disconnected banners (`"Playing on {remoteLabel}"`, Retry), disabled transport/SeekBar overrides during `disconnected`, `<ConnectDeviceButton />`, `accountMode` split around `Speaker`, and remote styles
  - Clean `src/components/layout/FloatingMiniPlayer.tsx`: remove `ConnectDeviceButton`, `useDisplayedPlaybackPosition`, `usePlaybackPresence`/`remoteLabel`/`disconnected`/`statusSummary`, `"Playing on {remoteLabel}"` subtitle, green remote border, and disabled Skip/Play buttons
  - Clean `src/components/PlayerBar.tsx`: remove `ConnectDeviceButton`, `"Playing on {remoteLabel}"`, `disconnected`/`statusSummary`, disabled controls, and `|| !!remoteLabel` volume bar override
  - Clean `src/components/SeekBar.tsx`: remove `useDisplayedPlaybackPosition`, `usePlayback`, `isRemotePlayback`, `isPlaybackDisconnected`, `useSession`, and `leadMs` remote offset; bind directly to `usePlayer((s) => s.position)` and `SeekBar`/`VolumeRow` local enabled state
  - Clean `src/screens/SettingsScreen.tsx`: remove `<Card title="Playback devices">` (`This phone's device name`, `Sync status` + Retry, `Remove other playback devices`, `Remove from playback devices`), sync imports, and `"devices"`, `"sync"` search keywords in `"account"`
- **Auth, App Bootstrap & Native Bridge (`GaanAudio`):**
  - Clean `App.tsx`: remove `<DevicePickerModal />`, `installPlayerRouting`, `startPlaybackCoordinator`, `setPlaybackAudioAllowed`, `setNativePlaybackLeaseRequired`
  - Clean `src/services/auth.ts`: remove `playbackAuthListeners` and `onPlaybackAuthChanged`
  - Clean `src/services/audioBridge.ts`: remove `setPlaybackLeaseRequired`, `setPlaybackLease`, `clearPlaybackLease`, native interface methods, and `"onLeaseExpired"` from `subscribeAudioEvent`
  - Clean `modules/gaan-audio/android/.../GaanAudioModule.kt`: remove `playbackLeaseRequired`, `playbackLeaseAccount`, `playbackLeaseInstance`, `playbackLeaseEpoch`, `playbackLeaseDeadlineElapsed`, `leaseWatchdog`, `"onLeaseExpired"` event, `requirePlaybackLease()`, `setPlaybackLeaseRequired`, `setPlaybackLease`, `clearPlaybackLease`, `armLeaseWatchdog()`, `clearPlaybackLeaseState()`, `expirePlaybackLease()`, and `GaanMediaBus.onPlaybackLeaseExpired`
  - Clean `modules/gaan-audio/android/.../GaanPlaybackService.kt`: remove `GaanMediaBus.playbackLeaseDeadlineElapsed`, `playbackLeaseEpoch`, `onPlaybackLeaseExpired`, `leaseExpiryRunnable`, `schedulePlaybackLeaseExpiry()`, `clearPlaybackLeaseExpiry()`
  - Clean `modules/gaan-audio/ios/GaanAudioModule.swift`: remove `leaseQueue`, `leaseTimer`, `playbackLeaseRequired`, `playbackLeaseAccount`, `playbackLeaseInstance`, `playbackLeaseEpoch`, `playbackLeaseDeadline`, `"onLeaseExpired"` event, `monotonicNow()`, `requirePlaybackLease()`, `setPlaybackLeaseRequired`, `setPlaybackLease`, `clearPlaybackLease`, `armLeaseTimerLocked()`, `clearLeaseLocked()`, `expirePlaybackLease()`, `finishLeaseExpiry()`
- **Sync Dependencies, Docs, Handoff & Tests:**
  - Check / remove sync-only packages in `package.json` (`@react-native-community/netinfo`, `expo-application`, `expo-crypto` if unused elsewhere; remove unused Jest mocks in `__tests__/setup.ts`)
  - Delete `mobile-handoff/` (9 files) and `scripts/check-backend.mjs` (or sync checks)
  - Update `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `MOBILE_TEST_CHECKLIST.md`, `MOBILE_PLAN.md`, `PROGRESS.md`, `README.md`
  - Delete sync test files: `__tests__/devicePickerUI.test.tsx`, `__tests__/playbackAudioAndRemote.test.ts`, `__tests__/playbackIdentity.test.ts`, `__tests__/playbackLifecycle.test.ts`, `__tests__/playbackNativeFencing.test.ts`, `__tests__/playbackReconnectAndDiagnostics.test.ts`, `__tests__/playbackSync.fixtures.ts`, `__tests__/playbackSync.test.ts`, `__tests__/playbackTransport.test.ts`

---

## 3. Rewired Systems (Local-Only Behavior)

1. **Direct Local Playback (`src/App.tsx` / `App.tsx`, `audio.ts`):**
   - Remove `installPlayerRouting()` in both apps; UI actions (`playQueue`, `playTrack`, `jumpTo`, `next`, `prev`, `toggle`, `seek`, `setVolume`, etc.) always mutate local `usePlayer` directly.
   - Remove every `playbackAudioAllowed()` and `canResumePlaybackAudio()` check in `gaan desktop/src/lib/audio.ts` and `Gaan IOS/src/services/audio.ts`.
   - `engineBoot()` always loads the persisted local track paused on launch regardless of auth mode (`guest` or `account`).
   - Mobile `useSettings` / `autoplay.ts`: remove `playbackAudioAllowed()` gate from `wantsMore()` in `src/services/autoplay.ts`.
   - Desktop `src/lib/rooms.ts`: remove `isPlaybackInternal()` check from `usePlayer.subscribe`.
   - Native `resumeRequested` interruption handler in `Gaan IOS/src/services/audio.ts`: remove ownership check (`canResumePlaybackAudio()`) and handle audio-interruption resume strictly via local player/interruption rules (`tap.press("play")`).
2. **Recommendation Play Logging (Independent Per Playing Device):**
   - Ensure play outcome logging runs unconditionally on whichever device is playing (two devices playing simultaneously log two independent streams).
   - Standardize parity rules on both Desktop and Mobile:
     - **Ignore** plays `< 5 s`
     - Log **`skipped_early`** when skipped `< 30 s`
     - Log **`completed`** when heard `>= 80%` of track duration
     - Include deterministic/unique **`client_event_id`** per play session/attempt for idempotency so retries or duplicate flush calls never double-count the same event.
3. **Player Layout After Removing Connect Device Button:**
   - Desktop `PlayerBar.tsx`: shift right-side controls cleanly with zero gap/overlap.
   - Mobile `FloatingMiniPlayer.tsx`: flex `styles.meta` expands naturally to fill the removed `ConnectDeviceButton` slot; `Play` / `Next` / `Swipe` are never disabled by remote state.
   - Mobile `NowPlayingModal.tsx`: simplify bottom dock to unconditional 4-button layout (`Lyrics`, `Sleep`, `Speaker` Audio Output, `Queue`).

---

## 4. Database Removal Inventory (Planned for Destructive Migration `0011-remove-playback-sync.sql`)

**Do NOT apply `0011` until both updated Desktop and Mobile apps are built, shipped, and installed by users.**

### 4.1 Cron Jobs to Unschedule (`2`)
- `'gaan-playback-presence'`
- `'gaan-playback-retention'`
*(Leave `pg_cron` extension and `'gaan-ai-pool-retention'` untouched.)*

### 4.2 Realtime Policy to Drop (`1`)
- Policy `"playback devices receive own state"` on `realtime.messages` (`FOR SELECT TO authenticated`)
*(NEVER drop `"room members hear their room"` or `public.room_topic_ok(text)`.)*

### 4.3 Functions to Drop (`27`, explicit signatures, `RESTRICT`)
1. `public.playback_cleanup()`
2. `public.playback_retention_cleanup()`
3. `public.playback_request(uuid, uuid, text, jsonb, uuid)`
4. `public.playback_topic_ok(text)`
5. `public.playback_expire(uuid)`
6. `public.playback_release(uuid)`
7. `public.playback_reduce(uuid, jsonb)`
8. `public.playback_store_snapshot(uuid, jsonb)`
9. `public.playback_finish_pending(uuid, text, text)`
10. `public.playback_broadcast(uuid, text, jsonb)`
11. `public.playback_response(uuid)`
12. `public.playback_receipt(public.playback_commands)`
13. `public.playback_devices_json(uuid)`
14. `public.playback_state(uuid)`
15. `public.playback_position(public.playback_sessions, bigint)`
16. `public.playback_slice(jsonb, integer, integer)`
17. `public.playback_now_ms()`
18. `public.playback_auth_live(uuid, uuid)`
19. `public.playback_session_id()`
20. `public.playback_snapshot_ok(jsonb)`
21. `public.playback_queue_ok(jsonb)`
22. `public.playback_track_ok(jsonb)`
23. `public.playback_uuid_ok(jsonb)`
24. `public.playback_text_ok(jsonb, integer, integer)`
25. `public.playback_number_ok(jsonb, numeric, numeric, boolean)`
26. `public.playback_keys_ok(jsonb, text[])`
27. `public.playback_fail(text)`

*(Drop dependents cleanly in dependency order with `RESTRICT`, e.g., functions that take row types like `playback_receipt(public.playback_commands)` and `playback_position(public.playback_sessions, bigint)` before dropping the tables below.)*

### 4.4 Tables to Drop (`5`, dependency order, `RESTRICT`)
1. `public.playback_retired_instances` (FK -> `playback_devices`)
2. `public.playback_commands` (FK -> `auth.users`)
3. `public.playback_devices` (FK -> `auth.users`)
4. `public.playback_sessions` (FK -> `auth.users`)
5. `public.playback_revoked_sessions` (FK -> `auth.users`)

---

## 5. Preserved Features & Database Objects (Untouched)

- **Rooms:** `public.rooms`, `public.room_members`, `public.room_topic_ok(text)`, Realtime policy `"room members hear their room"`, `display_name_to_rooms` trigger, all `room_*` RPCs, and Desktop/Mobile `RoomPanel` / `rooms` logic *(extended in Phase 3 only to display member avatars)*.
- **AI Provider Pool:** `public.admin_users`, `public.ai_pool_config`, `public.provider_defaults`, `public.provider_free_models`, `public.ai_quota_groups`, `public.ai_providers`, `public.ai_user_usage`, `public.track_tags`, `public.tag_queue`, all pool RPCs, and cron `'gaan-ai-pool-retention'`.
- **Auth & Profiles & Cloud Backup:** `auth.*`, `public.profiles` *(additively extended with `avatar_path` / `avatar_updated_at` in `0010`)*, `public.display_names`, `public.user_data` (`library`, `settings`, `recent-searches`, `listening-signals`, `listening-history`, `artist-meta-cache`).
- **Local Audio & OS Integration:**
  - Android & iOS Audio Focus handling, Becoming Noisy / headphones-unplugged pause, Bluetooth route detection (`onDeviceChange`), `AVAudioSession` interruptions, background playback service, `MediaSessionCompat` / `MPNowPlayingInfoCenter` lock-screen & notification controls.
  - Desktop Electron media keys, Windows SMTC (`media-helper.cs`), taskbar thumbar, macOS menu bar, tray controls, mini PiP player, and `Audio output` device selection (`Settings`).
