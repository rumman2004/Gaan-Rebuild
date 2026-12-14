# Live Verification Runbook

> **Execution Status**: **NOT YET RUN** — migration `0010-profile-avatars.sql` was reported applied on `2026-12-13`; run the live checks below against Supabase project `gaan-desktop` (`hbzwisaftgjkcnnknhou`) once updated builds are available, and apply `0011` only after both updated builds are installed.

## Migration Order

1. **First (done `2026-12-13`, operator-reported)**: `supabase/migrations/0010-profile-avatars.sql` (in `gaan desktop`) applied in Supabase.
2. **Release & install updated builds** of `gaan desktop` and `Gaan IOS` on test devices, and complete checks 1–9 below.
3. **After updated builds are installed everywhere**: Take an encrypted DB snapshot, optionally run the pre-drop export queries documented at the top of `0011`, and apply `supabase/migrations/0011-remove-playback-sync.sql`. Run the post-drop verification queries at the bottom of `0011` (check 10).

## Live Checks & Pass/Fail Checklist

| # | Scenario | Steps | Expected Result | Status |
|---|---|---|---|---|
| 1 | Concurrent independent playback on one account | Sign into Account A on both Desktop and Mobile. Play Song X on Desktop and Song Y on Mobile at the same time. | Both devices play their own song simultaneously; neither pauses, silences, shows `"Playing on"`, or hijacks the other. | `[ ]` PASS / FAIL |
| 2 | App close isolation | While both Desktop and Mobile are playing different songs, close Desktop completely (and later close Mobile). | Closing either app does NOT stop, pause, or reset playback on the remaining device. | `[ ]` PASS / FAIL |
| 3 | Zero `playback_*` backend traffic | Open Supabase Logs Explorer (Postgres + API + Realtime) while booting, playing, seeking, pausing, and switching tracks on both apps. | Zero requests to `/rest/v1/rpc/playback_request`, zero `playback_*` errors/calls, and zero `playback:` Realtime subscriptions. | `[ ]` PASS / FAIL |
| 4 | Avatar upload from Desktop -> Mobile | On Desktop **Settings > Account**, pick or drag-and-drop a high-res photo (> 2 MB JPEG/PNG with EXIF). Crop in square modal and click **Save photo**. Wait/reopen or sync Mobile. | Compressed 512x512 WebP/JPEG (< 2 MB) appears immediately in Desktop TopBar & Settings; after Mobile sync/restart, appears in Mobile TopBar, Home header, and Settings. | `[ ]` PASS / FAIL |
| 5 | Avatar upload from Mobile -> Desktop | On Mobile **Settings > Account > Change photo**, test Gallery (and Camera if on physical device) plus denied-permission message if toggled off. Crop and save. Refresh Desktop. | Clear permission message when denied; cropped 512x512 photo appears in Mobile TopBar/Home/Settings and syncs to Desktop TopBar/Settings with cache-busting `?v=`. | `[ ]` PASS / FAIL |
| 6 | Remove avatar across both devices | Click **Remove photo** on either app, then refresh/sync on the other. | Storage object under `{uid}/avatar.*` is removed, `avatar_path` becomes `null`, and both apps revert to initial-letter circles. | `[ ]` PASS / FAIL |
| 7 | Cross-user write denial policy check | Sign in as Account B (`uid_B`) and attempt: `supabase.storage.from('avatars').upload('<uid_A>/avatar.jpg', ...)` and `supabase.rpc('set_my_avatar', { path: '<uid_A>/avatar.jpg' })`. | Storage policy `"avatars owner insert/update/delete"` denies upload with `403`/`new row violates row-level security policy`; `set_my_avatar` raises `Invalid avatar path`. Account A's avatar is untouched. | `[ ]` PASS / FAIL |
| 8 | Listen-Together Rooms + member avatars | Start a Room on Account A (with an avatar set) and join from Account B (without or with an avatar). Toggle host-only, seek, and play/pause. | Room sync works accurately; member list displays Account A's avatar image and initial-letter fallback for members without a photo; updating an avatar inside the Room updates the member row; no emails visible anywhere. | `[ ]` PASS / FAIL |
| 9 | Queue, downloads & recommendations unaffected | Play tracks locally and offline/guest; download a track; skip a track `< 30 s` and finish a track `>= 80%`. | Queue controls, offline downloads, library/settings cloud backup (`user_data`), and Home recommendations keep working; each device emits independent play-outcome events. | `[ ]` PASS / FAIL |
| 10 | Post-`0011` database verification | After installing new builds and running `0011-remove-playback-sync.sql`, execute the post-drop queries at the bottom of `0011`. | Zero `playback_*` tables or functions remain, `"playback devices receive own state"` is gone, cron jobs `gaan-playback-*` are removed, while `profiles`, `user_data`, `display_names`, `rooms`, `room_members`, `room_topic_ok`, and AI pool objects remain intact. | `[ ]` PASS / FAIL |
