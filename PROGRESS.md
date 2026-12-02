# PROVISIONAL: built on an unverified contract

Live verification against Supabase (`LIVE_TEST_RUNBOOK.md`) has **NOT RUN** yet (`Global Auth logout` is `BLOCKED` by current playback-only revocation semantics). Do not treat this mobile port as release-ready until the live multi-device scenarios in `MOBILE_TEST_CHECKLIST.md` pass with real credentials.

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

- [ ] **Phase 2 — Playback Sync Service & Transport**
- [ ] **Phase 3 — Phone as Active Player & Native Audio Gating**
- [ ] **Phase 4 — Phone as Remote Control UI**
- [ ] **Phase 5 — Quick Device Switch & Settings**
- [ ] **Phase 6 — Offline Verification, Tests & Checklist**
