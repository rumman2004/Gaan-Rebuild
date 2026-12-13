PROVISIONAL: live verification not yet run. Do not treat the contract as final until LIVE_TEST_RUNBOOK.md has passed.

# Account playback: mobile engineering handoff

## Status, scope and acceptance boundary

Source contract: desktop Phase 3 **d586dcb**, accepted by the user. Offline
verification: **4a065e8**, 2026-12-01. Typecheck/build passed, focused playback/
Rooms/advisor/simulator tests passed 77/77, full suite 830/838 with the same eight
failures reproduced by name at both 493a528 and d672cd2. See
[LIVE_TEST_RUNBOOK.md](LIVE_TEST_RUNBOOK.md) for the exact comparison and future
live acceptance procedure. SQL/PGlite success is not live Supabase, Realtime,
Electron-audio or mobile-device evidence.

The user reports enabling pg_cron and running migrations 0006 then 0007 in SQL
Editor. This has not been independently verified. **No live backend requests are
authorized now.** Test accounts are not available. All live result rows remain
NOT RUN, except global Auth logout, which is BLOCKED by current semantics.

This delivery modifies only the desktop repository. The mobile project at
`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS` was read for context and remains
unchanged. These documents specify actual follow-on implementation, not a
completed mobile integration. Keep the banner until the live runbook passes and
the Auth logout requirement has been explicitly resolved or accepted as limited.

**Known limitation:** `remove` / `remove_others` revoke playback registrations
and playback-session tombstones; they do **not** invalidate Supabase Auth
sessions. Auth token refresh, backups and legacy mobile Auth can still work.
Do not advertise these RPCs as global sign-out. Legacy mobile that never calls
the coordinator also cannot be forced to stop audio by these additive migrations.

## Architecture and changed files

Reuse the existing Supabase Auth client, PostgreSQL RPC and private Realtime
Broadcast. The database is the authority; channels are reconciliation hints.
The active player alone runs audio, under an expiring ownership lease. Other
same-account devices become remotes. There is no new backend, Socket.IO server,
service-role client credential or second authentication flow.

| Area | Desktop sources and responsibility |
| --- | --- |
| Authoritative database | [0006-playback-devices.sql](supabase/migrations/0006-playback-devices.sql): registry, state, reducers, receipts, fencing, authorization; [0007-playback-cleanup.sql](supabase/migrations/0007-playback-cleanup.sql): expiry/presence/retention jobs. Exact DDL remains in these files. |
| Portable core | [types.ts](src/services/playbackSync/types.ts), [math.ts](src/services/playbackSync/math.ts), [validation.ts](src/services/playbackSync/validation.ts), [intent.ts](src/services/playbackSync/intent.ts), [service.ts](src/services/playbackSync/service.ts), [connectDevices.ts](src/services/playbackSync/connectDevices.ts), [useConnectDevices.ts](src/services/playbackSync/useConnectDevices.ts). |
| Auth/transport | [electron/supabase.ts](electron/supabase.ts) owns existing refresh/sealed credentials; [electron/playback.ts](electron/playback.ts) owns stable playback UUID, instance, heartbeat, private subscription and retries. |
| Electron boundary | [electron/main.ts](electron/main.ts), [electron/preload.ts](electron/preload.ts), [src/lib/bridge.ts](src/lib/bridge.ts): trusted typed IPC, lifecycle and renderer event delivery. |
| Player integration | [renderer.ts](src/services/playbackSync/renderer.ts), [src/stores/player.ts](src/stores/player.ts), [src/stores/playback.ts](src/stores/playback.ts), [src/lib/audio.ts](src/lib/audio.ts), [src/lib/playback-audio-gate.ts](src/lib/playback-audio-gate.ts), [src/App.tsx](src/App.tsx): intent routing, authoritative hydration, silence, lease gates and startup. |
| UI | [DeviceSwitchButton.tsx](src/components/DeviceSwitchButton.tsx), [DevicePicker.tsx](src/components/DevicePicker.tsx), [DeviceRow.tsx](src/components/DeviceRow.tsx), [DeviceTypeIcon.tsx](src/components/DeviceTypeIcon.tsx), [src/components/PlayerBar.tsx](src/components/PlayerBar.tsx), [src/views/SettingsView.tsx](src/views/SettingsView.tsx): connect picker, active label, connection status and device settings. Desktop-only adapter: [connectDesktop.ts](src/services/playbackSync/connectDesktop.ts). |
| Rooms | [src/lib/roomSync.ts](src/lib/roomSync.ts), [src/stores/room.ts](src/stores/room.ts), [electron/rooms.ts](electron/rooms.ts): preserve existing multi-account timeline; same-account handover must not call room_leave on behalf of the new player. |
| Tests/tooling | [tests/playback-sql.test.mjs](tests/playback-sql.test.mjs), [tests/playback-sync.test.mjs](tests/playback-sync.test.mjs), [tests/playback-audio-gate.test.mjs](tests/playback-audio-gate.test.mjs), [tests/playback-simulator.test.mjs](tests/playback-simulator.test.mjs), existing Rooms tests, [scripts/playback-second-device.mjs](scripts/playback-second-device.mjs). |
| Operational docs | [DESIGN.md](DESIGN.md), [PROGRESS.md](PROGRESS.md), [SUPABASE_SETUP.md](SUPABASE_SETUP.md), [LIVE_TEST_RUNBOOK.md](LIVE_TEST_RUNBOOK.md). |

## Database deployment, schema, Cron and rollback

For an existing shared project, retain its base schema and migrations **0001 ->
0002 -> 0003 -> 0004 -> 0005**, then apply **0006 -> 0007**. Enable pg_cron before
0007. Do not rerun or replace the base schema merely to adopt playback on mobile.
No additional migration is introduced by this handoff. Do not execute SQL now;
verify the user's reported deployment later under the runbook authorization.

0006 adds five tables, without altering existing profile/backup/Rooms contracts:

| Table | Exact keys and stored data (DDL linked above) |
| --- | --- |
| `playback_devices` | PK `(user_id, device_id)`; current `instance_id`, `auth_session_id`; name/type/platform/app_version; per-device volume/muted; online/last_seen/revoked_at; rate_window/rate_count/created_at. UUID identities; user FK to Auth with delete cascade. |
| `playback_sessions` | PK `user_id`; active_device_id/active_instance_id; owner_epoch/seq; lease_until/lease_acquired/ownership_changed_at; blocked_device_id/blocked_instance_id/blocked_epoch/blocked_until; transport_epoch; queue/queue_revision/track_index/position_ms/anchor_ms/playing/volume/muted/shuffle/repeat_mode/playback_rate/autoplay_count/unshuffled/playing_from/updated_at. |
| `playback_commands` | PK `(user_id, command_id)`; source_device_id/source_instance_id; target_device_id/target_instance_id; request_action/command_type; **private input payload**; owner_epoch/issued_seq/status/error_code/created_at/acknowledged_at. |
| `playback_revoked_sessions` | PK `(user_id, auth_session_id)`, revoked_at. These tombstones fence playback while the Auth session still exists; they do not delete it. |
| `playback_retired_instances` | PK `(user_id, device_id, instance_id)`, auth_session_id; device FK with cascade. Fences replaced app instances. |

All five tables enable RLS, deny direct anon/authenticated access and expose only
validated functions. `playback_request` and the read-policy predicate
`playback_topic_ok` are the authenticated-callable functions; helpers and both
cleanup functions are revoked from public/anon/authenticated. Fixed search_path,
auth.uid and live auth.sessions/session_id are enforced. The new permissive
Realtime select policy applies only to authorized playback broadcast topics;
existing Rooms policy/contracts remain in place. Clients cannot broadcast
playback writes. No publication of these tables is required for Broadcast.

0007 defines:

| Job | Schedule | SQL command | Behavior |
| --- | --- | --- | --- |
| `gaan-playback-presence` | `5 seconds` | `select public.playback_cleanup()` | Time out pending receipts aged >=20 seconds, mark devices offline at >=20 seconds, release expired owners and broadcast. |
| `gaan-playback-retention` | `0 3 * * *` | `select public.playback_retention_cleanup()` | Delete receipts older than seven days; delete **revoked** inactive devices older than 30 days when not active; prune session/instance tombstones only when their backing session/device is gone. |

Unrevoked offline registrations are not generally deleted after 30 days by the
current function. An expired 12-second lease can release ownership earlier than
the 20-second presence threshold. Ordinary RPCs also check expiry; a live test
must see a scheduled event without triggering a read to prove Cron works.

Use the runbook's `cron.job` and `cron.job_run_details` queries. Both definitions
must be active and have successful executions. Daily time follows the configured
Cron timezone; an unexecuted daily job is not proven. 0007 skips existing names;
it does not repair inactive or wrongly configured jobs.

Rollback in reverse order: stop coordinator clients; unschedule the exact two
0007 jobs and let executions finish, then drop its two cleanup functions. Keep
pg_cron and unrelated jobs. Prefer retaining additive 0006 data while rolling
clients back. Complete 0006 rollback requires a backup and explicit dependency-
ordered removal of its Realtime policy, functions and five tables using RESTRICT
inside a reviewed transaction. Never broadly cascade into Auth/Rooms or assume
retention deletions can be reversed without a backup.

## Exact RPC, data and event contract

### Authentication, identities and request envelope

One endpoint: `POST <GAAN_SUPABASE_URL>/rest/v1/rpc/playback_request` (or
`existingSupabaseClient.rpc("playback_request", envelope)`). Use the existing
anon/publishable API key plus `Authorization: Bearer <user-access-token>`.
Every request requires a valid, unexpired user JWT with `session_id` referring
to a live matching Auth session and no playback-session tombstone. Refresh
through the existing Supabase Auth client. Never send tokens in state/events.

```typescript
interface PlaybackRequest {
  p_device_id: string;   // stable installation UUID, persisted outside logout profile
  p_instance_id: string; // new UUID per process/player lifetime
  p_action: PlaybackAction;
  p_payload: Record<string, unknown>;
  p_request_id: string;  // UUID; reuse only for the identical durable retry
}
```

The server derives user ID from auth.uid, never a caller-provided account ID.
Subsequent calls require the registered instance and Auth session. Registering
a newer instance retires the old instance; if it was active, releases/pauses it.
Register never independently starts playback. Use one identity/player across
navigation screens and background service; do not register per screen.

### Actions and payloads

Fields below are the complete allowed keys. Unexpected fields are rejected.
Empty-object actions really send `{}`. Epochs/sequences are nonnegative safe
integers, UUIDs are canonical strings, times and positions are milliseconds.

| `p_action` | `p_payload` | Result/constraints |
| --- | --- | --- |
| `register` | `{name, type, platform, appVersion}` | Name 1-64 trimmed printable chars; type desktop/mobile/web; platform and appVersion 1-40 printable chars. Bind device/instance to caller session and set online. Mobile sends type mobile. |
| `heartbeat` | `{}` | Update last_seen and return state/devices/outstanding receipts. Does not grant an audio lease. |
| `get` | `{}` | Read current account state; does not refresh presence. |
| `queue` | `{queueRevision, offset, limit}` | offset 0-5000, limit 1-200, exact revision required; returns queue-page shape below. |
| `rename` | `{deviceId, name}` | Rename a non-revoked same-account registration, same name limits. |
| `claim` | `{snapshot}` | Explicit local playback/takeover. Store validated snapshot, make caller the owner, bump ownerEpoch/seq. New owner still needs lease. |
| `transfer` | `{deviceId}` | Online same-account target required; retain queue, track, playing state and projected position; use target's own stored volume/mute. |
| `command` | Command table below | Reduce desired state under account lock; supersede older pending commands, create target receipt. |
| `publish` | `{epoch, expectedSeq, queueRevision, snapshot}` | Only current leased owner; exact observed versions; pending command must be acknowledged first. Publish measured audio/natural player changes. |
| `lease` | `{epoch}` | Only current instance/epoch, with no live old-owner blocker. Return 12-second audio permission. |
| `stop_ack` | `{epoch}` | Old blocked owner only; send after both decks and all delayed play continuations are fenced/silent. Clears blocker, not target acknowledgement. |
| `ack` | `{commandId, epoch, seq, status, errorCode?}` | status applied/failed; exact target/current epoch/resulting seq required. Failed requires printable machine code `[A-Z0-9_]+` <=64 chars. Applied permits absent/null errorCode. |
| `disconnect` | `{}` | Mark this device offline; release/ pause if active. |
| `remove` | `{deviceId}` | Revoke every playback registration sharing target's Auth session; tombstone it for playback. May include caller if it shares that session. Rotate transport epoch. |
| `remove_others` | `{}` | Revoke all other playback device rows; tombstone their distinct Auth sessions except caller session. Keep caller; rotate transport epoch. |

An offline record marked `online=false` needs registration to become online
again: heartbeat updates last_seen only. On recovery re-register the same live
instance/identity as appropriate, then subscribe/resync. Never re-register a
revoked session as a recovery workaround: require actual fresh authentication.

For remove_others, other devices sharing caller's Auth session have revoked
rows but no session-wide tombstone for that shared session. Use independent Auth
sessions per installation; copying desktop tokens to a phone is not registration.
The known Auth logout limitation applies to both actions.

### Track, snapshot and compact state

[mobile-handoff/src/types.ts](mobile-handoff/src/types.ts) contains the exact Track
field shape. Catalogue ID: `[A-Za-z0-9_-]{11}`. Local ID:
`local:[0-9a-f]{16}` with UUID `originDeviceId`; a different target cannot play
that local track. Never transmit localPath, resolved audio URL, cookies or
authorization headers. Metadata whitelist: id/title/artist/duration/thumb,
artistId/album/albumId/artistImage/explicit/episode/originDeviceId. Title 1-300,
artist 0-300, duration 0-86400 seconds, HTTPS images <=2048 chars or empty,
album/artist IDs/text <=300 chars; no control characters. Track JSON <=8192 bytes.

```typescript
interface PlaybackSnapshot {
  queue: Track[]; // <=5000 entries and <=5 MiB JSON
  index: number; // integer; 0 for an empty queue, otherwise within queue
  positionMs: number; // integer 0..86400000
  playing: boolean; // false when queue is empty
  volume: number; // 0..1, per active device
  muted: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  playbackRate: number; // 0.5..2
  autoplayCount?: number; // 0..remaining upcoming entries
  unshuffled?: string[] | null; // original ID order; preserves duplicates
  playingFrom?: string | null; // <=200 chars, [A-Za-z0-9_:-]+
}

interface PlaybackState {
  userId: string;
  activeDeviceId: string | null;
  activeInstanceId: string | null;
  ownerEpoch: number;
  seq: number;
  transportEpoch: string;
  topic: string;
  leaseUntilMs: number | null;
  blockedUntilMs: number | null;
  track: Track | null;
  queueRevision: number;
  queueLength: number;
  queuePreview: Track[]; // up to 26 upcoming entries; not the complete queue
  index: number;
  positionMs: number;
  anchorMs: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  playbackRate: number;
  autoplayCount: number;
  playingFrom: string | null;
  serverMs: number;
}

interface PlaybackDevice {
  deviceId: string;
  instanceId: string;
  name: string;
  type: "desktop" | "mobile" | "web";
  platform: string;
  appVersion: string;
  lastSeenMs: number;
  online: boolean;
  active: boolean;
  volume: number;
  muted: boolean;
}
```

### Exact PlaybackCommandReceipt (no payload)

This is the current implemented shared type, not a proposed payload relay:

```typescript
interface PlaybackCommandReceipt {
  commandId: string;
  action: PlaybackAction;
  type: PlaybackCommandType | PlaybackAction;
  sourceDeviceId: string;
  targetDeviceId: string | null;
  targetInstanceId: string | null;
  ownerEpoch: number;
  seq: number;
  status: "pending" | "applied" | "failed" | "superseded";
  errorCode: string | null;
  createdMs: number;
  acknowledgedMs: number | null;
}
```

There is **no `payload` and no `sourceInstanceId` in the receipt**. The private SQL
row stores source_instance_id and command input for authorization/idempotence;
that does not add fields to the public receipt. Non-command durable receipts use
their action as type (e.g. claim/transfer/register). Nullable routing fields stay
explicitly null. Status is never `accepted` or an invented execute response.

```typescript
interface PlaybackResponse {
  state: PlaybackState;
  devices: PlaybackDevice[]; // non-revoked devices of this account
  commands: PlaybackCommandReceipt[]; // pending receipts targeting current owner
  serverMs: number;
  command?: PlaybackCommandReceipt; // receipt for this durable action/ack
}
interface PlaybackQueuePage {
  queueRevision: number;
  offset: number;
  items: Track[];
  unshuffled: string[] | null;
  unshuffledLength: number;
  serverMs: number;
}
```

Any account remote may receive the outstanding receipts in a response; only the
current target instance/epoch may acknowledge them. Fetch every queue page at
the state revision, including unshuffled pages; on QUEUE_CHANGED abandon that
partial hydration and get a fresh state/revision. Full queues are HTTP-only.

### Commands: exact input and behavior

`p_action="command"`; `p_payload` includes `type` and only the fields listed.
Optional `expectedSeq` is allowed on every command and **required** for
queue_move/queue_remove/queue_clear. Do not retry toggles: send explicit values.

| Type | Additional fields | Result |
| --- | --- | --- |
| play / resume | none | playing true; nonempty playable queue required |
| pause | none | playing false, projected position anchored |
| next | none | advance with wrap, position 0, playing true; shuffle wrap preserves no-immediate-repeat behavior |
| previous | none | if projected position <=3000ms, previous track/wrap in personal queue; otherwise restart current track; position 0 |
| seek | positionMs | integer 0..86400000, clamped to known duration |
| volume | value | 0..1, unmutes active device |
| volume_up / volume_down | step? | 0..1, default 0.05, clamp result 0..1, unmute |
| mute | value | boolean |
| shuffle | value | boolean; preserve current track, duplicates, unshuffled bookkeeping and AutoPlay tail |
| repeat | value | off/all/one |
| play_track | track | select next matching occurrence or insert after current; position 0, playing true |
| play_queue | queue, index, playingFrom? | replace queue and select index; nonempty; existing shuffle can put selection at index 0 |
| queue_add | tracks, next? | nonempty metadata array; next defaults false; use server's deduplication/repositioning behavior, not a second local reducer |
| queue_move | from, to, expectedSeq | integer absolute queue indexes strictly after current; cannot move across personal/AutoPlay partition |
| queue_remove | index, expectedSeq | strictly upcoming index, not current/history |
| queue_clear | expectedSeq | clear personal upcoming entries, retain current/history and AutoPlay tail |

Never silently cap personal playback to the Rooms 100-track limit. Preserve up
to 5000 tracks and 5 MiB queue JSON. Entire RPC payload is bounded to 5,500,000
bytes. At most 64 non-revoked registrations per account; 10,000 retained durable
command rows per account; 30 durable mutations per device per 10-second window.
Heartbeat/get/queue/lease/ack/publish do not use that durable-intent rate counter.

Examples (identifiers below illustrate schemas, not credentials or test fixtures):

```json
{
  "p_device_id": "20000000-0000-4000-8000-000000000001",
  "p_instance_id": "30000000-0000-4000-8000-000000000001",
  "p_action": "command",
  "p_payload": {"type": "seek", "positionMs": 42000},
  "p_request_id": "40000000-0000-4000-8000-000000000001"
}
```

```json
{
  "commandId": "40000000-0000-4000-8000-000000000001",
  "action": "command",
  "type": "seek",
  "sourceDeviceId": "20000000-0000-4000-8000-000000000001",
  "targetDeviceId": "20000000-0000-4000-8000-000000000002",
  "targetInstanceId": "30000000-0000-4000-8000-000000000002",
  "ownerEpoch": 7,
  "seq": 42,
  "status": "pending",
  "errorCode": null,
  "createdMs": 1796126400000,
  "acknowledgedMs": null
}
```

Target's ack payload for that receipt:

```json
{"commandId":"40000000-0000-4000-8000-000000000001","epoch":7,"seq":42,"status":"applied"}
```

### Private events and acknowledgement rules

Join the server-returned topic `playback:<userId>:<transportEpoch>` with
`config: {private: true}`. Wait for SUBSCRIBED before relying on delivery, then
read state to close the subscribe/read race. Subscribe to:

- **`state`**: `PlaybackState` as broadcast payload.
- **`command`**: exactly `PlaybackCommandReceipt` as broadcast payload.

Supabase wraps these in its broadcast message; validate `message.payload`.
The core's local transport event union also supports
`{event:"connection", payload:{phase:"connected"|"reconnecting"|"error", error:string|null}}`;
that is a local adapter event, **not** a database broadcast event.

For a pending target receipt: get authoritative state, hydrate the matching queue
revision, verify device/instance/ownerEpoch/resulting seq, acquire a usable lease,
apply desired state to the actual native player, await meaningful native
completion and acknowledge applied once. If audio fails, silence then acknowledge
failed with a real machine error. Receipt arrival, dispatching a native method,
or optimistic store updates do not prove execution. Do not run original intent
again: it was already reduced in SQL, so doing so duplicates queue mutations.

Ack cannot invent/change the command result. Exact duplicate ack is idempotent;
conflicting ack is rejected. Newer commands supersede pending older ones. A
superseded/failed receipt must not be interpreted as executed. Timed-out pending
receipts fail with PLAYBACK_COMMAND_NOT_FOUND; ownership loss may supersede them
earlier. Successful ack doesn't advance state seq; failed ack pauses and may
advance state. Do not assume one seq increment per broadcast or call.

### Error contract and recovery

PostgREST reports SQL errors as its normal error response. Coordinator business
messages have `PLAYBACK_` prefix (PL/pgSQL P0001); invalid/expired JWTs can instead
be rejected by the Auth/API gateway with HTTP 401 before SQL executes.

| Code suffix | Required response |
| --- | --- |
| AUTH_REQUIRED / SESSION_EXPIRED | Silence; refresh/re-authenticate through existing Auth; no anonymous claim fallback. |
| DEVICE_REQUIRED / DEVICE_OFFLINE | Register/resync a legitimately authenticated live instance; do not assume lease. |
| DEVICE_REVOKED | Silence, clear playback session state, request fresh authentication; never loop re-register with revoked session. |
| INSTANCE_REPLACED | Stop this stale process permanently; do not fight the new instance by registering again. |
| INVALID_PAYLOAD | Surface input/validation error; correct input, not a silent default. |
| RATE_LIMITED | Surface/throttle intents; do not flood registration or bypass limits with invented IDs. |
| STALE_STATE / QUEUE_CHANGED | Discard obsolete edit/partial hydration, refetch authoritative versions; don't replay stale indexed edits. |
| NOT_OWNER | Immediately silence/fence old owner and reconcile remote state. |
| LEASE_BLOCKED | Stay silent; wait old stop ack/deadline and retry current ownership if still valid. |
| NO_ACTIVE_DEVICE | Offer explicit play-here/takeover; no pretend command success. |
| TRACK_UNAVAILABLE | Show unavailable-on-target error; preserve origin/device boundaries. |
| REQUEST_ID_REUSED | Treat as invalid retry; identical durable retry must retain its original payload/UUID. |
| COMMAND_NOT_FOUND / COMMAND_PENDING | Resync receipts and state; publish only after pending commands settle. |

Local core/adapter errors include PLAYBACK_INVALID_RESPONSE,
PLAYBACK_CONNECTION_FAILED, PLAYBACK_SESSION_CHANGED, PLAYBACK_LEASE_EXPIRED and
native execution errors such as PLAYBACK_AUDIO_FAILED/PLAYBACK_AUDIO_TIMEOUT.
Propagate real failures; do not convert them to a successful empty state.

## State machine and conflict rules

One row lock serializes each account's mutations. Last **committed** claim wins:
the greater ownerEpoch/seq is authoritative; client wall clocks do not select a
winner. A greater ownership epoch fences earlier owners even if an old callback
finishes later. Within an epoch, ignore lower/equal stale state work by seq and
avoid duplicate acknowledgement. Ordinary publish requires exact observed epoch,
seq and queueRevision; indexed edits require expectedSeq.

The old owner must be silent before the new one can emit audio. Claim/transfer
records any unexpired old lease as a blocker. A newer claim cannot erase that
blocker. Only that old device/instance/epoch's stop_ack or deadline permits the
winner to obtain its own lease. A claim receipt alone is not audio permission.

```mermaid
stateDiagram-v2
    [*] --> SignedOut
    SignedOut --> Connecting: existing Auth session restored or sign in
    Connecting --> Remote: register and reconcile another owner
    Connecting --> UnownedPaused: register with no owner
    UnownedPaused --> Handover: explicit local claim
    Remote --> Handover: claim here or transfer here
    ActivePaused --> Playing: explicit play and valid lease
    Playing --> ActivePaused: pause
    Playing --> Remote: another owner wins and local silence
    ActivePaused --> Remote: another owner wins
    Handover --> Playing: old stop ack or expiry, lease, playing state
    Handover --> ActivePaused: old stop ack or expiry, lease, paused state
    Handover --> Handover: newer serialized claim retains old blocker
    Playing --> Reconnecting: connection or lease loss, immediate silence
    ActivePaused --> Reconnecting: connection loss
    Remote --> Reconnecting: connection loss
    Reconnecting --> Remote: register, subscribe, resync
    Reconnecting --> UnownedPaused: expired owner, no explicit new claim
    Playing --> UnownedPaused: server lease expiry or disconnect
    Handover --> UnownedPaused: target disappears
    Remote --> SignedOut: sign out or revoked playback session
    Playing --> SignedOut: silence then sign out
```

Foreground heartbeat: **5 seconds**. Device online eligibility: last_seen newer
than **20 seconds**, online flag true, no revocation and live Auth session.
Audio lease: **12 seconds**, renewed every **4 seconds**. A new unleased owner has
a 12-second acquisition grace. Presence and permission are separate.

Use monotonic timing for safety. The core charges full request duration and a
1500ms margin: lease deadline = send-monotonic-time + leaseUntilMs - response
serverMs - 1500ms. Reject an already-late reply. Native cutoff must be at least as
conservative, including suspend/sleep; JS timers alone cannot guarantee silence.
On partition, old audio stops by its conservative deadline and new audio waits;
there is no instantaneous remote stop while disconnected.

Progress = positionMs + max(0, estimatedServerNow - anchorMs) * playbackRate when
playing, clamped to track duration. Use short-round-trip clock samples; reset
after sleep; remote progress interpolation must not seek/load/play native audio.
Desktop corrects drift >1200ms. Queue hydration must preserve duplicates,
AutoPlay tail, shuffle order and playback context.

Desktop's copied core currently schedules lease silence with renderer timers
and a renderer audio gate. The main IPC bridge does not add an independent
native audio deadline/watchdog. Suspended-renderer silence is therefore a live
acceptance requirement, not established by the offline tests or the design
document. Do not copy that limitation into mobile's native background player.

## Portable files and required native adaptations

The requested physical bundle exists at [mobile-handoff/](mobile-handoff/).
Its five core files plus quick-switch controller/hook are exact source copies, with a standalone Track dependency in
`mobile-handoff/src/types.ts`; imports of `../../types` resolve without importing
the desktop's unrelated types. Merge Track into mobile's existing type module,
never replace the whole module. See its [README](mobile-handoff/README.md).

| Copy/reuse | Reimplement for React Native |
| --- | --- |
| types.ts: exact envelopes/state/receipt/adapter interfaces | Authenticated transport around existing mobile `getSupabaseClient()` |
| math.ts: clock, projection, lease and version arithmetic | AsyncStorage stable playback UUID/name; new instance UUID; native monotonic clock |
| validation.ts: runtime guards, especially payload-free receipt | Private channel lifecycle, heartbeat, resubscribe, explicit token setAuth |
| intent.ts: internal-apply guard and shared intent types | Zustand/native player routing, all UI/media controls, notifications |
| service.ts: authoritative hydration/reconciliation, ownership, acknowledgements | `PlaybackAudioAdapter` using mobile `modules/gaan-audio`; native safety watchdog |
| connectDevices.ts and useConnectDevices.ts: selection types/controller and React hook | Mobile adapter for ConnectDevicesSource and native bottom sheet; do not copy connectDesktop.ts |
| Track type dependency | AppState/network/background/sleep/wake and account transition lifecycle |

Do not copy electron/playback.ts, main/preload/IPC, safeStorage, renderer.ts,
desktop audio/Audio elements, DOM/Tailwind device picker or Windows/macOS media
helpers into React Native. Read them for behavior and replace platform adapters.

The portable service is not the whole platform service:

- `start` currently puts `type:"desktop"` in register. The mobile transport must
  normalize that register field to `"mobile"` (preserve name/platform/appVersion)
  or make a documented, tested mobile-port parameter change. Do not silently
  register phones as desktops. The bundle preserves desktop source exactly.
- It uses globalThis.crypto.randomUUID and performance.now/global timers. Reuse
  installed expo-crypto for secure UUIDs if the RN runtime lacks randomUUID;
  establish compatibility before starting the service. Never use Math.random
  UUID substitutes. Inject its PlaybackClock for native lifecycle testing.
- Heartbeat, socket reconnect and Auth refresh belong to the transport/lifecycle
  adapter; the portable service alone doesn't schedule network presence.
- `silence()` is synchronous in the copied adapter interface; current mobile
  native Promise wrappers are not a completed native-stop barrier. Implement an
  atomic synchronous native fence/silence gate, or deliberately adapt the port
  to await a native stop barrier **before stop_ack**. An async function assigned
  to a void method and ignored by the caller is unsafe.
- Native load/play operations currently return before some iOS main-queue work
  finishes. Completion-aware applied acknowledgements need native events or
  correct Promise resolution, not dispatch-as-success.
- Invalid/missing backend setup must show an explicit error. Do not unmute
  account playback through the guest path when coordinator setup/refresh fails.

## Mobile implementation requirements

### Existing mobile integration points (read-only audit)

Reuse `src/services/auth.ts` (Supabase password/Google PKCE), `secure.ts`
(expo-secure-store), `storage.ts`, `src/store/player.ts`, `src/services/audio.ts`,
`audioBridge.ts` and existing Rooms services. Tokens remain in existing secure
storage; no second auth client per screen. Preserve guest mode, library/cloud
backup, local files/downloads, EQ/crossfade/AutoPlay, podcasts and listening data.

`modules/gaan-audio` already provides dual ExoPlayer decks on Android and AVPlayer
on iOS, EQ/rate/volume, progress/error/end events, output routing and media
controls. Android `GaanPlaybackService` currently owns notification/
MediaSessionCompat metadata; the decks live in GaanAudioModule, not a complete
independent MediaSessionService player lifecycle. iOS config uses playback
AVAudioSession, interruption/route listeners and Now Playing/remote commands.
Neither native implementation currently exposes ownership/lease fencing.
Do not assume background ownership safety already exists because audio plays.

### Registration, presence and lifecycle

- Persist a random installation playback UUID separately from the profile's
  logout-cleared device ID. Keep the UUID/name across logout/restart; do not use
  hardware advertising IDs. Default readable phone name, editable 1-64 chars;
  type mobile, platform android/ios, real app version. A fresh process gets a
  fresh instance UUID; UI screens and a surviving audio service share one.
- Foreground account: register, join current private topic, get/resync, heartbeat
  every 5 seconds. Show disconnected/error explicitly. Pause/fence during startup
  even if cached state says playing. Fetch the actual user/session first.
- Background **active audio**: native audio service/lifecycle must preserve the
  same account ownership rules, heartbeat/refresh connectivity and 4-second
  lease renewal if execution is possible. Any suspension preventing renewal
  requires native silence before deadline; it must not keep playing indefinitely
  on cached state. Test on real locked devices and battery restrictions.
- Background **remote or paused**: no fake silent audio or unrelated perpetual
  service to retain a socket. Release local audio permission/stop networking when
  appropriate; expiry can mark it offline. Foreground return restores Auth,
  re-registers and resyncs without claiming/playing automatically.
- OS-killed/force-stopped process: no promised heartbeat, background timer or
  automatic resurrection. The server expires lease/presence. Android task
  dismissal while the foreground playback service survives is a distinct case:
  either the service owns the coordinator safely, or it stops before expiry.
  iOS force-quit has no perpetual execution guarantee. Next launch stays silent.
- Network changes, suspend/wake and account switching invalidate old-generation
  callbacks and timer assumptions. Silence first, then disconnect while Auth is
  usable, close channels, clear account/queue state, persist only permitted IDs.
  Retain guest offline/local playback separately; account offline playback still
  obeys strict leases even for downloaded audio.

### Remote controller UI and intent routing

Use existing mobile components/theme, not desktop markup. Add device picker with
online/active distinction, phone/computer icons, editable device name, explicit
play-here/transfer, empty/error/reconnecting states and accessible labels. Show
"Listening on <device>" with now-playing cover/title/artist, projected progress,
play state and the active device's volume/mute. Never accidentally change phone
system volume while controlling a desktop.

Route all 18 commands through the service, including queue screens, headset/
Bluetooth controls and lock-screen/notification actions. Resolve toggles to
explicit boolean/mode values; pass current expectedSeq for indexed edits. Drag
reordering uses absolute queue indexes and preserves the server's restrictions.
Do not resolve stream URLs or play/prefetch decks on a remote when its displayed
track/playing value changes. Remote telemetry must not count as local listening.
Use a guard to keep authoritative hydration from generating a second intent.

Remove labels must explain playback-only revocation. A product "log out all
other devices" feature is not complete until actual Auth sessions are revoked
through an authorized server-side design and all legacy clients behave as
required. Never embed a service-role key to implement it in mobile.

### Quick device switch on mobile

Add a distinct "Connect to a device" icon in the full-screen player immediately
next to its volume control, plus a compact icon in the floating mini player.
Both use the same controller/hook instance, show accent when playback is on
another device and a small online-device badge. Do not reuse the people/Rooms
icon or show fictitious devices. Display Playing on <device> in both remote
player surfaces. All volume and queue controls continue to target the active
device, not the local phone or its system volume.

Open a gesture-friendly bottom sheet, preferably `@gorhom/bottom-sheet` with the
already-present react-native-gesture-handler and Reanimated, using the installed
mobile SDK's compatible versions. Add it only during authorized mobile work.
Support pan-to-dismiss, backdrop/close dismissal, safe areas and screen-reader
focus. Header: Connect to a device. First row: This phone with real name/type;
then only fresh online same-account devices, active first among the others.
An offline or >=20-second-stale remote owner is excluded even if the server still
names it as owner. Keep This phone visible when offline, disabled and without an
active highlight. Clear Playing on <device>, remote accent and stale active
highlight as soon as the owner's presence becomes ineligible.
Active highlight uses theme/cover tint plus equalizer/Playing (respect reduced
motion); other rows say Available. Show Connecting, Connected and inline error
states, loading/disconnected status and Retry, plus the same no-other-devices
message and same-account/online help rows. Touch targets are at least 44pt with
accessibility labels and state announcements; use existing expo-haptics for
selection feedback, respecting OS/user preferences.

Port the exact `connectDevices.ts` logic/types and React `useConnectDevices`
wrapper from the bundle. Construct one ConnectDevicesController from the mobile
service adapter (getState, subscribe, onReceipt, transfer and retry). `onReceipt`
must subscribe to PlaybackSyncService.onReceipt, including terminal receipts;
the React hook must not create another channel or call Supabase directly. The
desktop-only connectDesktop.ts and DOM components are reference implementations.

Selection uses the existing **transfer** action for both directions, retaining
server queue/track/position. It does not use claim to overwrite the queue when
selecting This phone. A matching applied PlaybackCommandReceipt is required for
success; pending RPC acceptance is insufficient. The controller handles early
receipts, stale/offline filtering, 20-second selection timeout, error messages,
account-instance changes and newer takeovers. Do not add a new event shape,
optimistic owner or local success timer. Its 20-second UI timeout does not cancel
or roll back the backend; keep showing authoritative state and permit retry.

Becoming remote must stop/fence both local decks and acknowledge silence before
the target obtains audio permission. Becoming active must obtain its lease,
apply native audio, acknowledge actual success, maintain background playback and
lock-screen controls. A third device takeover while the sheet is open must
update active highlight, mini-player label and volume target live. Freshness is
computed against server time plus a monotonic clock and removes stale targets
even before the next event; no manual refresh is required.

### Phone as active player and native audio enforcement

Build on **modules/gaan-audio**, not a replacement audio library. Add one native
account/instance/ownerEpoch gate and conservative monotonic lease cutoff shared
by both decks. Gate every play/load continuation, crossfade, natural repeat,
source retry, delayed seek/play completion and OS resume path. Ownership loss
must synchronously disallow future plays, cancel pending loads/fades and make
both decks silent. Only then send stop_ack. Enforce cutoff when JS is stalled,
backgrounded or asleep; native thread handlers must not defer an unsafe gain.

Apply remote state to player data with audible false unless this exact instance
has a usable lease. Active application must await real native readiness/error
before applied ack; failure pauses, reports failed and surfaces user error.
Publish actual playback/natural transitions with exact epoch/seq/queueRevision,
after pending commands are acknowledged. Preserve local processing, audio
normalization, speed, shuffle and AutoPlay semantics; metadata-only remote state
must not execute the command a second time.

Keep Android notification/MediaSession and iOS MPNowPlayingInfoCenter metadata
in sync with real native playback. OS buttons use the same intent router and
never bypass ownership. When remote, either show clearly remote state/controls
where platform policy supports it or clear misleading local playback controls;
do not retain an active background-audio service just for remote UI.

Audio focus loss/calls, transient ducking, headset unplugging, Bluetooth/AirPlay
route changes and interruption-end resume must all check the **current** lease,
instance and user intent. Android ExoPlayer already requests media audio focus
and handles becoming-noisy; preserve and connect these signals to shared state.
iOS interruption/route handling currently emits actions; add actual native
silence/fencing when needed rather than relying on JS alone. Never resume after
a call if another device won ownership during the interruption. Distinguish a
physical local interruption from a remote UI pause action on another device.

### Reconnect, authentication refresh and errors

One socket/heartbeat loop per installation. Retry with jittered exponential
backoff 1, 2, 4, 8, 16, 30 seconds, capped at 30 plus <=20% jitter; avoid
overlapping retry/periodic loops. Reauthenticate first, register legitimate
instance, join current topic, get state/receipts/pages and reconcile. If topic
rotates, remove old channel and join the new one. Do not replay accumulated
play/seek/queue intents after an outage. Idempotent request retries retain their
UUID/payload; new UI intent uses a new UUID. Handle explicit rejection as error.

Reuse current secure persisted access/refresh tokens. Handle TOKEN_REFRESHED
outside the Auth callback's critical section when updating Realtime setAuth;
do not deadlock by awaiting nested Auth methods in the callback. Refresh must
preserve session_id; JWT exp changing is not a new installation. On invalid
access token, refresh via existing Auth; on invalid refresh, silence and ask
for sign-in. Playback tombstones remain after Auth refresh, so DEVICE_REVOKED
cannot be repaired by mere token rotation.

Use React Native AppState to manage refresh foreground/background lifecycle.
The standard foreground-only refresh pattern must be adapted for an actively
playing native background service: never stop refresh while expecting protected
background commands to work indefinitely. If safe Auth/transport execution
cannot continue under the OS, stop before lease expiry and release rather than
pretend connected. Restore state safely after suspension.

## Libraries, native permissions and configuration

Prefer the versions already in mobile's manifest/lockfile: @supabase/supabase-js,
react-native-url-polyfill, expo-crypto, expo-secure-store, AsyncStorage, Zustand,
React Native AppState/Platform and expo-application/constants. Optional
@react-native-community/netinfo can give network hints if not already provided;
it must not become authority or be added without an actual integration need.
Reuse existing Jest/jest-expo and React Native Testing Library. Native audio
changes belong to the current Expo module and require a development/native
build, not Expo Go. No react-native-track-player/expo-audio engine replacement
is needed for this work.

Android:

- Existing `plugins/withGaanMedia.js` declares INTERNET, FOREGROUND_SERVICE,
  FOREGROUND_SERVICE_MEDIA_PLAYBACK, WAKE_LOCK, MODIFY_AUDIO_SETTINGS and a
  mediaPlayback service. Preserve appropriate notification channel/session.
  Verify merged manifest and target-SDK background service start restrictions,
  including mediaPlayback foreground-service type. Start from authorized
  foreground user playback, not arbitrary killed-app timers/boot events.
- POST_NOTIFICATIONS exists for app notifications; media-session notifications
  have platform exemptions, so denial must not be mistaken for permission to
  skip valid foreground-service obligations. Test granted and denied states.
- BLUETOOTH_CONNECT is conditional runtime permission on supported Android
  versions when route APIs require it. READ_MEDIA_AUDIO (Android 13+) and legacy
  READ_EXTERNAL_STORAGE apply only to existing local-media features, not to
  Supabase coordination/streaming. No microphone/location permission is needed.
- The current service uses MediaSessionCompat rather than owning Media3 decks
  inside MediaSessionService. Make the actual background player/coordinator
  lifecycle safe; changing a manifest class name alone is not implementation.
  Add native ownership deadline checks, focus/noisy handling and completion
  semantics before claiming background exclusivity.

iOS:

- Existing app.config.ts and plugin already set `UIBackgroundModes: ["audio"]`.
  Keep the Audio/AirPlay background capability and AVAudioSession playback
  category with suitable routing. Activate on legitimate playback; remote-only
  state must not interrupt another app's audio session.
- Preserve MPRemoteCommandCenter / MPNowPlayingInfoCenter controls and expose
  interruption, route disconnect and media-services reset handling. Add native
  ownership deadlines and callback generation checks to both AVPlayer decks.
- Existing Photos/Apple Music usage descriptions serve other app features;
  streamed playback sync does not require microphone, location, HealthKit,
  background-location or new tracking permissions. Retain the existing PKCE
  `gaan` URL scheme and secure Keychain token storage.
- Background audio permission does not guarantee JS networking/timers through
  force-quit or suspension. Test physical-device lock/call/sleep behavior and
  require fail-closed silence when a lease cannot be renewed.

Primary platform references (consult SDK/OS-specific details when implementing):

- [Supabase React Native Auth](https://supabase.com/docs/guides/auth/quickstarts/react-native)
- [Supabase startAutoRefresh/AppState](https://supabase.com/docs/reference/javascript/auth-startautorefresh)
- [Supabase private Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)
- [Supabase Cron](https://supabase.com/docs/guides/cron)
- [Expo Crypto](https://docs.expo.dev/versions/latest/sdk/crypto/)
- [Android background media playback](https://developer.android.com/media/media3/session/background-playback)
- [Apple AVAudioSession](https://developer.apple.com/documentation/avfaudio/avaudiosession)

## Mobile test checklist and release gate

Run offline tests first; run the live checklist only with authorization and test
credentials. Record platform/device/commit/method plus PASS/FAIL/BLOCKED/NOT RUN.
The desktop simulator's fabricated acknowledgement is not mobile-native proof.

- [ ] Copy/import typecheck; exact payload-free receipt and strict runtime guards;
  Track sanitization; UUID/monotonic clock available on Android and iOS.
- [ ] Quick device switch on mobile: mini/full-player icons next to volume,
  shared controller, accessible 44pt/haptic/reduced-motion bottom sheet, This
  phone first, only fresh online devices, badge and active/equalizer states.
- [ ] Picker phone -> desktop -> phone transfer, same queue/position and actual
  old-audio silence; pending/applied/failure/20-second timeout/late-ack behavior;
  unavailable local track, empty/help/loading/error/retry and gesture dismissal.
- [ ] Picker devices appear/disappear without refresh; stale devices cannot be
  selected; an offline/stale owner leaves no Playing on label or active highlight;
  third-device takeover updates highlight/remote labels/volume on both
  player surfaces; background/lock-screen controls retain ownership fencing.
- [ ] Stable UUID/name across logout/reinstall policy/restart; new instance per
  process; one device across screens/service; type mobile; rename/empty picker.
- [ ] Register/heartbeat/get and legitimate offline-to-online recovery; 5-second
  heartbeat, >20-second offline threshold, separate 12-second lease expiry.
- [ ] Single active device with desktop/phone both directions, including active
  crossfade and delayed load/play callbacks; previous owner really silent.
- [ ] Simultaneous claims from both native platforms; greater committed
  seq/epoch wins; retained old blocker through a third claim; no audible overlap.
- [ ] Transfer same catalogue track/full queue/projected position; target volume
  persistence; unavailable-origin local track explicit error, no paths uploaded.
- [ ] play/pause/resume/next/previous, previous both sides of 3 seconds, seek;
  volume set/up/down/mute, shuffle and all repeat modes including natural end.
- [ ] play_track/play_queue/queue_add/queue_move/queue_remove/queue_clear;
  duplicates, indexed stale edits, original order, AutoPlay tail, 5000-track
  hydration, QUEUE_CHANGED, no Rooms-limit truncation.
- [ ] Pending/applied/failed/superseded receipts, duplicate request/ack, wrong
  target/epoch/seq, delayed events, missing queue pages, real native failure ack.
- [ ] Account B cannot observe/control A or join A's channel; direct tables deny
  access; invalid input/rate limits; stale instance cannot re-register itself.
- [ ] Offline command error, active process crash/hard network loss, Cron event
  without triggering RPC, timeout/supersession, manual takeover after silence.
- [ ] Airplane/network change/reconnect, missed event resync, jittered backoff,
  no timer floods/stale intent replay, topic rotation, sleep/wake clock reset.
- [ ] Natural JWT expiry during foreground and background audio, explicit token
  refresh with Realtime continuity, expired JWT/valid-refresh restore, invalid
  access/refresh recovery, sign-out and rapid account-switch generation safety.
- [ ] remove and remove_others with distinct sessions and same-session siblings;
  playback stays fenced after refresh; surviving caller/B unaffected; fresh
  sign-in only where legitimate. Record global Auth logout as BLOCKED until fixed.
- [ ] Restart active phone and remote phone with existing stored session; retained
  queue/metadata, no unexpected audio, no automatic claim, old process fenced.
- [ ] Real Android/iOS lock-screen, notification, wired/Bluetooth/headset actions
  route through coordinator; no direct-native play bypass; accurate Now Playing.
- [ ] Calls/focus loss/ducking, headphone removal, route changes, interruption-end
  after takeover, both native decks muted while JS is deliberately suspended.
- [ ] Foreground, background active, background paused/remote, Android task swipe
  with service alive, force-stop/OS kill, iOS force-quit, Doze/battery restriction;
  no heartbeat promises or continued account audio past native lease cutoff.
- [ ] Existing sign-in/PKCE, backup, guest/local offline, downloads, EQ/crossfade,
  AutoPlay/podcasts/listening history, Rooms join/leave/host permissions survive;
  remote state hydration does not emit room edits or eject the new player.
- [ ] Existing native manifests/prebuild/builds, typecheck/lint/tests pass or exact
  baseline differences documented; no secrets/development credentials committed.
- [ ] [LIVE_TEST_RUNBOOK.md](LIVE_TEST_RUNBOOK.md) completed with real evidence;
  Auth logout limitation fixed or explicitly accepted; only then remove the
  provisional banners and describe the cross-platform contract as final.

## Quick device switch acceptance addendum (desktop UI, live NOT RUN)

The additive desktop UI uses [DeviceSwitchButton.tsx](src/components/DeviceSwitchButton.tsx),
[DevicePicker.tsx](src/components/DevicePicker.tsx),
[DeviceRow.tsx](src/components/DeviceRow.tsx) and
[DeviceTypeIcon.tsx](src/components/DeviceTypeIcon.tsx). Shared selection/filter/
receipt logic is in [connectDevices.ts](src/services/playbackSync/connectDevices.ts)
and [useConnectDevices.ts](src/services/playbackSync/useConnectDevices.ts), copied
into mobile-handoff. It consumes existing PlaybackLocalState and transfer
receipts; it introduces **no server RPC, database table, SQL migration, Realtime
event or receipt shape**. `PlaybackSyncService.onReceipt` is a local observer so
UI can await the existing terminal transfer receipt.

The icon is after queue/Rooms and directly before the existing active-device
volume control; Rooms people remains unchanged. The button has a tooltip, aria
label/focus ring, remote-accent state and online-device dot. The anchored picker
closes on Escape, outside press and close; it lists this installation first,
filters remote devices by online status and 20-second freshness, and marks active
only a fresh online device matching authoritative device/instance state. Offline
owners cannot retain Playing on labels or active highlights. Rows never edit owner.
The controller waits up to 20 seconds for the matching terminal transfer receipt;
only applied shows Connected, failures/timeouts remain inline. Timeout does not
cancel or roll back server transfer; later ownership still follows authoritative
state. Selection is canceled/cleared when a newer epoch/owner takes over.

At <=1159 CSS pixels the icon changes to an overflow glyph and opens a small
Player controls sheet containing the Connect entry; <=899 stacks the control
cluster below the transport, and <=679 uses a third compact row. Browser-tested
against a local in-memory fixture at 480, 800, 1000, 1160, 1280 and 1440 CSS
pixels: no layout/control overlap or page horizontal overflow, icon remains left
of volume, picker stays inside viewport. This is offline layout evidence, not a
real account device-switch test. See the runbook addendum for live phone/back
transfer, appearance/disappearance, third-owner takeover and timeout checklist.

Optional active-device volume in the picker was not added. The main player-bar
slider already routes through the existing remote intent/active device.
