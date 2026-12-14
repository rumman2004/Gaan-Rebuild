# Current Status (2026-12-13 — Independent Per-Device Playback)

Multi-device playback sync has been removed from Mobile and Desktop (`SYNC_REMOVAL_PLAN.md`). Every phone and computer signed into the same account plays its own local queue and audio independently without handoff, active-device leases, or remote control. Listen-Together **Rooms** (`rooms.ts`, `roomsController.ts`) remain unchanged.

- Deleted `src/services/playbackSync/`, `src/store/playback.ts`, `ConnectDeviceButton.tsx`, `DevicePickerModal.tsx`, `mobile-handoff/`, `scripts/check-backend.mjs`, `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `MOBILE_TEST_CHECKLIST.md`, and sync tests.
- Removed native lease enforcement & watchdogs from `modules/gaan-audio` (`GaanAudioModule.kt`, `GaanPlaybackService.kt`, `GaanAudioModule.swift`) and `src/services/audioBridge.ts`, while keeping audio focus, Becoming Noisy / unplugged pause, `onDeviceChange`, background service, lock-screen media controls, and `AVAudioSession` interruption resume (`resumeRequested`).
- Removed unused sync-only packages (`@react-native-community/netinfo`, `expo-application`, `expo-crypto`).
- Added independent per-device recommendation play-outcome logging (`classifyPlayOutcome`, `emitPlayOutcome`, `createClientEventId`) in `src/services/playbackEvents.ts` and `src/services/audio.ts` (`completed` >= 80%, `skipped_early` < 30s, ignored < 5s, idempotent by `clientEventId`).
- Added offline verification in `__tests__/localPlaybackNoSync.test.ts`.
- Added profile pictures (`src/utils/avatar.ts`, `src/utils/avatarImage.ts` via `expo-image-picker` gallery/camera permissions + `expo-image-manipulator` 512x512 JPEG `< 2 MB` + EXIF strip, `src/components/AvatarCropModal.tsx`, `src/services/auth.ts` `uploadAvatar`/`removeAvatar`/`syncProfileAvatar`, `src/store/session.ts`, `src/services/syncRestore.ts`), cached avatar display via `expo-image` across TopBar, Home `GreetingHeaderSection`, Settings > Account, and Rooms member rows (`src/utils/roomSync.ts`, `src/components/RoomPanel.tsx`), and unit tests in `__tests__/profileAvatar.test.ts`.
- Added `PARITY.md`, `BACKEND_CHANGES.md` (identical across Desktop and Mobile), and `LIVE_VERIFICATION_RUNBOOK.md`. Migrations `0010` and `0011` live in Desktop `supabase/migrations/` and remain unapplied pending user approval.

---

# Historical Log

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

---

## Status Report (`7f60fcf..HEAD` / Mobile `wip/native-fencing`, v1.31)

### 1. CURRENT STATE
- **Desktop (`D:\Rumman Ahmed\Projects\depolyed\gaan desktop`)**: branch `main`, HEAD `ec6dc4fe59768cbd29bbb367cfbab032254c3e5d`, working tree clean (no modified tracked files; untracked/ignored paths only: `.env`, `.test-build/`, `dist-electron/`, `dist/`, `node_modules/`, `release/`, `website/dist/`, `website/node_modules/`).
- **Mobile (`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`)**: branch `wip/native-fencing`, HEAD prior to this `PROGRESS.md` commit `91eabe9` (`chore: bump app version to 1.30`), working tree clean (ignored local paths only: `.c/`, `.env`, `.expo/`, `android/`, `modules/gaan-audio/android/.gradle/`, `modules/gaan-audio/android/build/`, `node_modules/`).

### 2. DONE, BY PHASE
- **Audit**: **IMPLEMENTED** — Desktop `AI_POOL_DESIGN.md` (`7f60fcf`, updated in `ec6dc4f`), `AI_POOL_RUNBOOK.md` (`ec6dc4f`). `RECS_DESIGN.md` does not exist yet (**NOT STARTED**).
- **`user_data` key-leak fix**: **IMPLEMENTED + TESTED** — Desktop (`fc69e06`: `src/lib/settingsPrivacy.ts`, `src/stores/settings.ts`, `electron/cloud-payload.ts`, `electron/persist.ts`, `electron/sync-merge.ts`, `electron/sync.ts`, `src/lib/aiRecs.ts`, `src/views/SettingsView.tsx`, `.env.example`, `.github/workflows/build-*.yml`, `tests/merge.test.mjs`, `tests/security-hardening.test.mjs`) and Mobile (`048dd86`: `src/utils/settingsPrivacy.ts`, `src/store/settings.ts`, `src/services/storage.ts`, `src/utils/cloudPayload.ts`, `src/utils/syncMerge.ts`, `src/services/aiRecs.ts`, `src/screens/SettingsScreen.tsx`, `app.config.ts`, `src/utils/config.ts`, `.env.example`, `README.md`, `__tests__/settingsPrivacy.test.ts`).
- **Migration `0008` and later**: **IMPLEMENTED + TESTED** (offline PGlite; operator-reported test-project apply; **NOT DEPLOYED** to production) — `supabase/migrations/0008-ai-provider-pool.sql`, `supabase/schema.sql`, `tests/ai-pool-sql.test.mjs` (`342e158`).
- **Edge Functions**: **NOT STARTED** (`supabase/functions/` does not exist; `tag-tracks`, `reco-labels`, `smart-playlist` not implemented).
- **Desktop client (pool + compact recs)**: Direct-provider HTTP code still exists in `src/lib/aiRecs.ts` (`IMPLEMENTED` for key-scrub compatibility); Edge pool client & compact Home taste summary are **NOT STARTED**.
- **Mobile client (`Gaan IOS`)**: Playback sync, fencing, SeekBar/wave GPU perf fixes, close-flash fix, Queue pop-up, version bump `1.30`, and key-leak scrub **IMPLEMENTED + TESTED** (`855fe69..91eabe9`); Edge pool client & compact Home taste summary **NOT STARTED**.
- **Tests**: Desktop `tests/ai-pool-sql.test.mjs` (5/5 pass), `tests/merge.test.mjs` + `tests/security-hardening.test.mjs` (32/32 combined pass); Mobile 19 suites / 98 tests pass (`__tests__/settingsPrivacy.test.ts`, playback, UI, store tests).
- **Docs**: `AI_POOL_DESIGN.md`, `AI_POOL_RUNBOOK.md`, `PROGRESS.md` (Desktop `ec6dc4f`), Mobile `README.md` (`048dd86`) & `PROGRESS.md`.

### 3. KEY-LEAK FIX CHECKLIST
- **Legacy field names (6)**: `geminiApiKey`, `groqApiKey`, `nvidiaApiKey`, `openrouterApiKey`, `cohereApiKey`, `openaiApiKey`.
- **Legacy sync code paths**: Settings store persistence (`src/stores/settings.ts`, `src/store/settings.ts`), outgoing sync envelope builders (`electron/cloud-payload.ts`, `electron/sync.ts`, `src/utils/cloudPayload.ts`, `src/services/storage.ts`), incoming cloud merges (`electron/sync-merge.ts`, `src/utils/syncMerge.ts`), local settings backup files (`electron/persist.ts`, `src/services/storage.ts`).
- **Scrub in migration `0008`**: Yes — idempotent `UPDATE public.user_data` subtracting only the six keys from `payload->'state'` on `store_name = 'settings'`, plus `BEFORE INSERT OR UPDATE` trigger `strip_legacy_ai_keys_from_settings()` (`supabase/migrations/0008-ai-provider-pool.sql:10-66`).
- **Excluded from sync in both clients**: Yes (`settingsPrivacy.ts`, `cloudPayload`/`sync`, `syncMerge`, `storage`/`persist`).
- **AI key inputs removed from Settings**: Yes (Desktop `src/views/SettingsView.tsx` in `fc69e06`; Mobile `src/screens/SettingsScreen.tsx` in `048dd86`).
- **Local legacy keys deleted on launch**: Yes — both stores bumped to `version: 2` (`migrate` strips legacy fields on rehydration), `electron/persist.ts` scrubs persisted/backup settings, and Mobile `src/services/storage.ts` `scrubLegacyAiSettingsCopies()` runs before reading `"settings"` and cleans disk/backup/`AsyncStorage` copies.
- **Rotation notice written**: Yes (`AI_POOL_DESIGN.md:137-145`, `AI_POOL_RUNBOOK.md:5-8`, Mobile `README.md:44-45`).
- **Count-only verification query**: Documented in `AI_POOL_DESIGN.md:158-171` (counts rows matching `?` / `?|` over the six key names without selecting `payload` values).

### 4. POOL AND RECOMMENDATION AMENDMENT
- `ai_providers` table: **IMPLEMENTED + TESTED** (SQL schema + PGlite in `0008-ai-provider-pool.sql` / `tests/ai-pool-sql.test.mjs`).
- `add_ai_key` / pool SQL functions (`ai_pool_add_provider`, `ai_pool_remove_provider`, `pool_pick`, `reserve_ai_user_request`): **IMPLEMENTED + TESTED** (`0008` + `tests/ai-pool-sql.test.mjs`).
- Vault use (`vault.create_secret`, `vault.decrypted_secrets`, `vault.secrets`): **IMPLEMENTED + TESTED** (`0008`, `ai_providers` stores `vault_secret_id` only).
- Adaptive limits (`learned_rpm`, `learned_rpd`, header parsing / AIMD / Edge reporting): DB columns in `0008` **IMPLEMENTED + TESTED**; Edge runtime updater **NOT STARTED**.
- `ai-admin` Edge Function: **NOT STARTED** (explicitly superseded by SQL-only key management in `AI_POOL_DESIGN.md:13-22`).
- `tag_queue` & budget-aware drain: `tag_queue` + `tag_queue_claim` SQL **IMPLEMENTED + TESTED** (`0008` + `tests/ai-pool-sql.test.mjs`); Edge batch drain caller **NOT STARTED**.
- Partial-tag scoring: **NOT STARTED**.
- Degradation without AI: Existing local/deterministic fallbacks work (`src/lib/recs/`, `src/services/recs/`); pool-aware degraded status flow **NOT STARTED**.
- Status object (`state`, `requested`, `served`, `deferred`, `taggedCoverage`, `aiStatus`, `retryAfterMs`): Contract in `AI_POOL_DESIGN.md:410-418`; implementation **NOT STARTED**.
- `smart-playlist` fallback/error contract: **NOT STARTED**.
- Quality guardrails: Schema/vocab contracts in `AI_POOL_DESIGN.md:425-437`; runtime Edge validation **NOT STARTED**.
- Offline eval script: `scripts/recs-qa.mjs` exists (`IMPLEMENTED` for Phase-21 Home feed); pool-tag offline eval script **NOT STARTED**.
- Admin screen on Desktop / Mobile: **NOT STARTED** (explicitly prohibited by `AI_POOL_DESIGN.md:13-22`).

### 5. MIGRATIONS
- `0001-username-charset.sql` through `0005-advisor-fixes.sql`: Baseline pre-existing schema.
- `0006-playback-devices.sql`, `0007-playback-cleanup.sql`: User-reported deployed on Supabase; live verification **NOT RUN**.
- `0008-ai-provider-pool.sql`: Scrubs legacy AI keys from `user_data`, installs `strip_legacy_ai_keys_from_settings()` trigger, creates `admin_users`, `ai_pool_config`, `provider_defaults`, `provider_free_models`, `ai_quota_groups`, `ai_providers`, `ai_user_usage`, `track_tags`, `tag_queue` + RPCs + `gaan-ai-pool-retention` cron. Status: **Not deployed to production** (operator reported test-project run). Deploy order: `0006 -> 0007 -> 0008` (after Vault + `pg_cron` + encrypted backup). Rollback: disable `ai_pool_config.enabled = false`, pause cron, revoke AI grants, remove keys via `ai_pool_remove_provider`, never modify `0001`–`0007`.

### 6. TEST RESULTS
- **Desktop (`ec6dc4f`)**:
  - `npm run typecheck` (`tsc --noEmit`): PASS (exit `0`).
  - `npm run build` (`npm run typecheck && npm run build:electron && vite build`): PASS (exit `0`).
  - Focused `node --test tests/ai-pool-sql.test.mjs tests/merge.test.mjs tests/security-hardening.test.mjs`: `32/32` PASS (exit `0`).
  - Full `npm test`: `865` total, `859` pass, `6` fail (exit `1`) — 6 of the 8 historical baseline failures remain (`5` in `intro.test.mjs`, `1` in `ipc-fuzz.test.mjs`); the 2 historical `settings-view.test.mjs` failures now pass.
  - Lint: No desktop lint script configured.
- **Mobile (`91eabe9`, v1.30)**:
  - `npm run typecheck`: PASS (`0` errors, exit `0`).
  - `npm run lint`: PASS (`0` errors, `82` warnings, exit `0`).
  - `npm test`: PASS (`19/19` suites, `98/98` tests, exit `0`).
  - APK build & live emulator verification on `emulator-5554` passed prior to version-string-only bump `91eabe9`.

### 7. SECURITY REVIEW
- **No service role key in any client**: Verified `SUPABASE_SERVICE` / `service_role` absent from Desktop `src/`, `electron/`, `.github/`, and Mobile `src/`, `app.config.ts`.
- **No tracked `.env` or secret keys**: `.env` is gitignored in both repos; Mobile git history contains only UI placeholder hints (`nvapi-…`) and test fixture dummy values (`nvapi-test-123`, `sk-or-v1-test-456` in `__tests__/aiHomeAndCrate.test.tsx`).
- **RLS & grants in `0008` (as written)**: All 9 new tables enable RLS with `_deny_client_access` (`FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)`) and `REVOKE ALL ... FROM public, anon, authenticated`. `is_admin()` & `reserve_ai_user_request()` are `SECURITY DEFINER` with `search_path = pg_catalog, public` granted to `authenticated`. `ai_pool_add_provider`, `ai_pool_remove_provider`, `pool_pick`, `tag_queue_claim`, and `ai_pool_retention_cleanup` are revoked from `public, anon, authenticated` and restricted to `service_role` (`auth.role() <> 'service_role'` raises exception). Direct-provider HTTP code remains in `src/lib/aiRecs.ts` and `src/services/aiRecs.ts` (though key inputs/env seeds are removed) until Edge Functions replace it.

### 8. DEVIATIONS AND DECISIONS
- `Gaan IOS` bumped to version `"1.30"` (`91eabe9`) across `package.json`, `app.config.ts`, `android/app/build.gradle`, `updates.ts`, `lifecycle.ts`, and `__tests__/setup.ts`, with `updates.ts` `parts()` extended to support 2-part versions (`X.Y`).
- Desktop repository remained untouched (read-only); `Gaan IOS/PROGRESS.md` records this report, and Mobile repo is wired to `https://github.com/rumman2004/Gaan-Rebuild.git` merging the initial GitHub `LICENSE` commit without `.env` or `.gradle`.

### 9. BLOCKERS AND RISKS
- `ai_providers`, `provider_defaults`, and `provider_free_models` remain unseeded (`ai_pool_config.enabled = false`) until official provider docs & free-tier rate limits are verified.
- Live Supabase verification (`LIVE_TEST_RUNBOOK.md`, `MOBILE_TEST_CHECKLIST.md`) and iOS native compilation remain `NOT RUN` (Windows host).
- Legacy AI keys previously saved in Settings or stored in Supabase historical backups remain exposed until revoked/rotated at providers.

### 10. WHAT I MUST DO MANUALLY
1. Revoke and regenerate all previously used provider keys (`Gemini`, `Groq`, `NVIDIA`, `OpenRouter`, `Cohere`, `OpenAI`) at each provider; rotate historical Supabase backup snapshots per policy.
2. On production Supabase: take an encrypted backup, run the count-only verification query from `AI_POOL_DESIGN.md`, apply `0008-ai-provider-pool.sql` after `0006`/`0007`, verify all six legacy counts return `0`, and verify `gaan-ai-pool-retention` cron job is active.
3. Verify official free-tier provider docs/models, seed `provider_defaults` and `provider_free_models`, add fresh provider keys via `ai_pool_add_provider(...)` as `service_role`, deploy future Edge Functions with secrets set via `supabase secrets set`, then flip `ai_pool_config.enabled = true`.
4. Push desktop repo updates to `https://github.com/rumman2004/Gaan-Desktop.git` when ready (`Gaan IOS` mobile is pushed to `Gaan-Rebuild.git`).

### 11. NEXT STEPS
- **Next Phase**: Edge Functions (`supabase/functions/_shared/` + `tag-tracks`, `reco-labels`, `smart-playlist`) and `RECS_DESIGN.md`.
- **First 3 tasks**: (1) Verify official provider docs & free-tier models/rate limits; (2) Write `RECS_DESIGN.md` & replace direct client provider calls with the Edge Function client + compact taste profile (`aiHomeRecs`); (3) Implement & test shared Edge pool adapters + `tag-tracks` / `reco-labels` / `smart-playlist`.
- **Resume command**: `"continue from PROGRESS.md"`
