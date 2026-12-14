# Backend Changes Summary (Shared Supabase Project `gaan-desktop`, ref `hbzwisaftgjkcnnknhou`)

> This document is identical across both repositories (`gaan desktop` and `Gaan IOS`).

---

## Migration Inventory & Status

| Migration | Path (in `gaan desktop`) | Mode | Status |
|---|---|---|---|
| `0010-profile-avatars.sql` | `supabase/migrations/0010-profile-avatars.sql` | Additive only (safe before updated clients ship) | **Applied `2026-12-13` (operator-reported; live DB not queried by agent)** |
| `0011-remove-playback-sync.sql` | `supabase/migrations/0011-remove-playback-sync.sql` | Destructive teardown (transactional, `RESTRICT` only) | **Written; NOT YET APPLIED** (`Ready to apply 0011 once the new builds are installed`) |

Historical rollback scripts preserved in `gaan desktop/supabase/archive/`:
- `0006-playback-devices.sql`
- `0007-playback-cleanup.sql`
- `0009-playback-device-flags.sql`

---

## Added in `0010-profile-avatars.sql` (Profile Pictures)

### 1. Table Columns & Constraints (`public.profiles`)
- Added `avatar_path text null` (stores object path `{uid}/avatar.<ext>`, never a full URL).
- Added `avatar_updated_at timestamptz null`.
- Added CHECK constraint `profiles_avatar_path_format`:
  `avatar_path is null or avatar_path ~ ('^' || id::text || '/avatar\.(jpg|jpeg|png|webp)$')`.

### 2. Supabase Storage Bucket & Policies (`storage.buckets` / `storage.objects`)
- Bucket `"avatars"`: `public = true`, `file_size_limit = 2097152` (2 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`.
- Policy `"avatars public read"` on `storage.objects`: `FOR SELECT TO anon, authenticated USING (bucket_id = 'avatars')`.
- Policy `"avatars owner insert"` on `storage.objects`: `FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text AND name ~ ('^' || (select auth.uid())::text || '/avatar\.(jpg|jpeg|png|webp)$'))`.
- Policy `"avatars owner update"` on `storage.objects`: `FOR UPDATE TO authenticated` with owner first-folder check + strict `{uid}/avatar.<ext>` regex check.
- Policy `"avatars owner delete"` on `storage.objects`: `FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text)`.

### 3. RPC Functions
- `public.set_my_avatar(path text) returns jsonb`: `SECURITY DEFINER`, `set search_path = pg_catalog, public`. Validates `auth.uid()` ownership and path format, updates `public.profiles` for `auth.uid()` only (accepts NO `user_id` argument). `EXECUTE` revoked from `public, anon`; granted to `authenticated`.
- `public.clear_my_avatar() returns jsonb`: `SECURITY DEFINER`, `set search_path = pg_catalog, public`. Clears `avatar_path = null` and updates `avatar_updated_at` for `auth.uid()` only. `EXECUTE` revoked from `public, anon`; granted to `authenticated`.

### 4. Rooms Integration & Privacy Consistency
- Updated `public.room_state(p_room uuid)` (`SECURITY DEFINER`, `set search_path = pg_catalog, public`) to include `'avatarPath'` (`profiles.avatar_path`) and `'avatarUpdatedAt'` (epoch ms) on each member entry inside `'members'`. No emails are ever queried or exposed.
- Added trigger function `public.avatar_to_rooms()` + trigger `avatar_to_rooms` (`AFTER UPDATE OF avatar_path, avatar_updated_at ON public.profiles`) to broadcast room updates to active rooms whenever a member updates or clears their avatar.
- Existing `public.profiles` SELECT policy (`"username lookup is public"`) and private `public.display_names` RLS remain intact; `profiles` stores no emails.

---

## Removed in `0011-remove-playback-sync.sql` (Multi-Device Playback Sync Teardown)

Executed inside `begin; ... commit;` in strict dependency order:

1. **Cron Jobs** (unscheduled by name if `cron.job` exists; `pg_cron` extension & `gaan-ai-pool-retention` untouched):
   - `gaan-playback-presence`
   - `gaan-playback-retention`
2. **Realtime Policy** (on `realtime.messages`; `"room members hear their room"` untouched):
   - `"playback devices receive own state"`
3. **Functions** (all 27 `playback_*` functions dropped with explicit signatures and `RESTRICT`, no `CASCADE`):
   - `public.playback_receipt(public.playback_commands)`
   - `public.playback_position(public.playback_sessions, bigint)`
   - `public.playback_request(uuid, uuid, text, jsonb, uuid)`
   - `public.playback_topic_ok(text)`
   - `public.playback_cleanup()`
   - `public.playback_retention_cleanup()`
   - `public.playback_reduce(uuid, jsonb)`
   - `public.playback_store_snapshot(uuid, jsonb)`
   - `public.playback_expire(uuid)`
   - `public.playback_release(uuid)`
   - `public.playback_finish_pending(uuid, text, text)`
   - `public.playback_broadcast(uuid, text, jsonb)`
   - `public.playback_response(uuid)`
   - `public.playback_devices_json(uuid)`
   - `public.playback_state(uuid)`
   - `public.playback_slice(jsonb, integer, integer)`
   - `public.playback_now_ms()`
   - `public.playback_auth_live(uuid, uuid)`
   - `public.playback_session_id()`
   - `public.playback_snapshot_ok(jsonb)`
   - `public.playback_queue_ok(jsonb)`
   - `public.playback_track_ok(jsonb)`
   - `public.playback_uuid_ok(jsonb)`
   - `public.playback_text_ok(jsonb, integer, integer)`
   - `public.playback_number_ok(jsonb, numeric, numeric, boolean)`
   - `public.playback_keys_ok(jsonb, text[])`
   - `public.playback_fail(text)`
4. **Tables** (dropped in reverse dependency order with `RESTRICT`, no `CASCADE`):
   - `public.playback_retired_instances`
   - `public.playback_revoked_sessions`
   - `public.playback_commands`
   - `public.playback_sessions`
   - `public.playback_devices`

---

## Remaining Database Objects & Client Consumers

| Backend Object | Purpose | Desktop Consumer(s) | Mobile Consumer(s) |
|---|---|---|---|
| `auth.users` / Supabase Auth | Account sign-in, Google PKCE OAuth, token refresh | `electron/supabase.ts` | `src/services/auth.ts` |
| `public.profiles` (`id`, `username`, `avatar_path`, `avatar_updated_at`) | Username uniqueness, public avatar path + cache timestamp | `electron/supabase.ts`, `src/lib/session.ts`, `src/lib/avatar.ts` | `src/services/auth.ts`, `src/store/session.ts`, `src/utils/avatar.ts` |
| `storage.buckets` (`avatars`) / `storage.objects` | User-owned 512x512 JPEG/WebP profile pictures (< 2 MB) | `electron/supabase.ts` (`setAvatar`, `removeAvatar`), `src/components/TopBar.tsx`, `src/views/SettingsView.tsx`, `src/components/RoomPanel.tsx` | `src/services/auth.ts` (`uploadAvatar`, `removeAvatar`), `src/components/TopBar.tsx`, `src/components/sections/GreetingHeaderSection.tsx`, `src/screens/SettingsScreen.tsx`, `src/components/RoomPanel.tsx` |
| `public.set_my_avatar(text)` & `public.clear_my_avatar()` | Authenticated self-only avatar metadata update/clear | `electron/supabase.ts` | `src/services/auth.ts` |
| `public.display_names` | Private user display names & Rooms propagation | `electron/supabase.ts` | `src/services/auth.ts` |
| `public.user_data` | Account backup & merge of library, playlists, listening history, settings | `electron/sync.ts`, `electron/sync-merge.ts` | `src/services/sync.ts`, `src/utils/syncMerge.ts` |
| `public.rooms`, `public.room_members`, `public.room_*` RPCs, `public.room_topic_ok(text)`, `"room members hear their room"` | Listen-Together Rooms sync (including member avatars from `0010`) | `electron/rooms.ts`, `src/lib/rooms.ts`, `src/lib/roomSync.ts`, `src/components/RoomPanel.tsx` | `src/services/rooms.ts`, `src/services/roomsController.ts`, `src/utils/roomSync.ts`, `src/components/RoomPanel.tsx` |
| `admin_users`, `ai_pool_config`, `provider_defaults`, `provider_free_models`, `ai_quota_groups`, `ai_providers`, `ai_user_usage`, `track_tags`, `tag_queue`, `gaan-ai-pool-retention` | Private AI provider pool (untouched by `0010` and `0011`) | Server-side SQL / future Edge functions (`tests/ai-pool-sql.test.mjs`) | Server-side SQL / future Edge functions |
