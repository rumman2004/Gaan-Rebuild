PROVISIONAL: live verification not yet run. Do not treat the contract as final until LIVE_TEST_RUNBOOK.md has passed.

# Ready-to-paste mobile implementation prompt

Implement account-wide device playback in the existing Gaan React Native app
for Android and iOS, interoperating with the accepted desktop implementation.
Read this whole prompt and [MOBILE_HANDOFF.md](MOBILE_HANDOFF.md) before editing.
Use the real existing app, auth, database and native audio engine. Deliver working
code phase by phase, with no stubs, TODO implementations, fake acknowledgements,
mock production data or success-shaped error fallbacks.

## Projects and current evidence

- Work in the **mobile** project:
  `D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`.
- Desktop reference, read-only unless separately authorized:
  `D:\Rumman Ahmed\Projects\depolyed\gaan desktop`.
- Read desktop `MOBILE_HANDOFF.md`, `LIVE_TEST_RUNBOOK.md`, `DESIGN.md`,
  `PROGRESS.md`, migrations 0006/0007, and the portable source in
  `mobile-handoff/src/services/playbackSync/` with its Track dependency in
  `mobile-handoff/src/types.ts`. When this handoff is copied elsewhere, retain
  these documents and the source bundle together.
- Accepted desktop Phase 3: **d586dcb**. Phase 4 offline commit: **4a065e8**.
  Typecheck/build passed, focused playback/Rooms tests 77/77, full desktop tests
  830/838; the same eight unrelated failures were reproduced by name at both
  493a528 and d672cd2. This is offline evidence, not live audio acceptance.
- The user reports pg_cron enabled and 0006 then 0007 executed in the shared
  Supabase SQL Editor. Deployment/Cron/live Realtime/audio remain unverified.
  **Do not run live backend tests, write live data, create test accounts or alter
  the shared database until the user explicitly authorizes that work and supplies
  test credentials.** Offline mobile implementation/tests may proceed.
- This handoff's creation did not modify the mobile project. Inspect its actual
  current state and local instructions before making mobile changes.

## Non-negotiable behavior and contract

Reuse mobile's existing Supabase Auth client/password/Google PKCE flow, secure
token storage, player store, Rooms feature, UI/theme and **modules/gaan-audio**.
No second backend/auth system, client service-role key, Socket.IO stack or audio
engine replacement. Follow existing package versions and patterns; add a library
only for an actual missing requirement. Preserve guest/local/offline playback,
backup/downloads, EQ/crossfade/AutoPlay, podcasts and listening history.

The authority is PostgreSQL RPC `playback_request`, with a private Realtime
Broadcast topic returned in state: `playback:<userId>:<transportEpoch>`.
Actions: register, heartbeat, get, queue, rename, claim, transfer, command,
publish, lease, stop_ack, ack, disconnect, remove, remove_others. Request envelope:
`{p_device_id, p_instance_id, p_action, p_payload, p_request_id}`. Existing Auth JWT
must identify a live matching Auth session. Use the existing anon/publishable key;
user ID always comes from auth.uid, never client-specified target account data.

Events are `state` with PlaybackState and `command` with the exact receipt below.
The transport's `connection` event is local status, not a server broadcast.
Import the shared types, do not invent a second contract:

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

There is **no payload or sourceInstanceId in the receipt**. Command input is
reduced once in SQL. Reconcile authoritative state and revision-matched paged
queues, then apply to actual native audio only if this exact instance owns a
usable lease. Acknowledge actual native success/failure; do not execute the
original intent again or acknowledge merely receiving an event. Ack payload:
`{commandId, epoch, seq, status: "applied"|"failed", errorCode?}`. Failed requires
a machine error. Newer commands can supersede pending older ones.

Last committed claim wins by increasing seq/ownerEpoch under the account row
lock, not client time. Keep the old audio lease blocker across concurrent claims.
New owner cannot play until the old instance has truly silenced both decks and
sent stop_ack, or its lease expired, and the new owner obtained a lease. Reject
stale versions/instances and invalidate delayed async work on account/owner change.

Heartbeat every **5 seconds**, presence offline at **20 seconds**, lease lifetime
**12 seconds**, renewal every **4 seconds**. Use monotonic timing, full request
duration and at least the core's **1500ms** safety margin for native cutoff.
Reconnect with 1..30-second exponential backoff and up to 20% jitter; reauthenticate,
register, subscribe and resync without replaying stale intents or auto-claiming.
Remote progress is projected from server position/anchor/playbackRate; drift
correction must not start remote audio. Personal queues support **5000 tracks /
5 MiB**, paginated **200 per request**, not the Rooms 100-track limit. Indexed
queue_move/remove/clear require current expectedSeq.

**Known limitation:** remove/remove_others revoke playback registrations and
playback-session tombstones, but do **not** invalidate Supabase Auth sessions.
Auth refresh/backup and legacy mobile Auth can remain usable. remove affects all
registrations sharing the target Auth session; remove_others tombstones distinct
other sessions but preserves the caller session. Preserve and document these
semantics; do not advertise global logout or try to bypass tombstones. An actual
global sign-out feature requires a separately authorized server-side change.
Older clients that ignore the coordinator also cannot obey audio exclusivity.

## Phase 1: audit and mobile design

1. Inspect git status and instructions; preserve unrelated changes. Read existing
   mobile auth/secure storage, AppState/network lifecycle, player/queue/audio,
   background service, native event controls, routing, Rooms and tests.
2. Read the handoff contract and actual portable source. Trace every native play
   path, both decks, crossfade/repeat/retry, OS resume and delayed completions.
   Record real baseline typecheck/lint/tests/native build results where tools
   exist; don't install dependencies preemptively or claim unavailable iOS runs.
3. Write mobile DESIGN.md and PROGRESS.md covering adapter boundaries, native
   ownership deadline enforcement, background/killed behavior and exact tests.
   Commit the completed audit/design phase. Do not change backend contracts to
   make the client easier to implement.

## Phase 2: portable core, authenticated transport and lifecycle

1. Copy the five core files (types/math/validation/intent/service) and the portable
   connectDevices.ts/useConnectDevices.ts controller/hook into mobile
   `src/services/playbackSync`. Merge the Track fields into mobile `src/types.ts`,
   including originDeviceId, without overwriting unrelated mobile types.
   Sanitize wire tracks: no localPath, resolved audio URL, cookies or headers.
2. Adapt only platform needs. Copied service.start currently sends type desktop;
   normalize register to **mobile** in its transport or make a documented tested
   port parameter change. Supply crypto.randomUUID compatibility through existing
   expo-crypto if absent; inject a monotonic/native-compatible PlaybackClock.
3. Implement one authenticated RPC/private-channel adapter around existing
   getSupabaseClient, with stable playback UUID/name outside logout-cleared
   profile, new instance per process and one identity shared across screens and
   a surviving native service. Heartbeat/get is not an audio lease. Recover
   offline online=false rows with legitimate registration, not just heartbeat.
4. Validate responses/receipts, subscribe then resync, handle topic rotation,
   request retry IDs, pending receipts, queue paging conflicts and explicit
   errors/rate limits. Serialize retry/heartbeat work to avoid timer floods.
5. Reuse existing secure refresh persistence. Update Realtime authorization on
   TOKEN_REFRESHED outside Auth callback critical sections. Invalid refresh
   means silence and fresh sign-in; DEVICE_REVOKED cannot be repaired by refresh.
6. Implement foreground/background/kill/network/sleep/account-switch behavior
   exactly as the handoff specifies. Remote/paused background apps may become
   offline; no fake silent audio or promises of killed-app heartbeats. Active
   background audio must renew safely or stop before lease expiry.
7. Test these adapters/core offline against the real contract, update progress
   and commit. Migrations stay existing 0001..0005 -> 0006 -> 0007; introduce or
   deploy no speculative backend migration.

## Phase 3: native audio and mobile UI integration

1. Extend **modules/gaan-audio** on both Android and iOS. Implement native
   account/instance/epoch fencing and monotonic lease cutoff independent of JS
   execution. Gate both decks and every load/play/retry/repeat/fade/OS resume.
   Current native module has no ownership gate; current Android notification
   service does not by itself own a complete independent player/coordinator.
2. Solve the copied adapter's synchronous silence boundary correctly: provide
   an atomic native silence gate or adapt the port to await an actual native
   stop barrier before stop_ack. Do not assign an ignored Promise to silence().
   iOS main-queue dispatch is not actual audio completion. Resolve native results
   accurately so applied/failed acknowledgements reflect real execution.
3. Implement remote metadata-only hydration and explicit phone-as-player claim/
   transfer. Never resolve/play native audio or count listening telemetry on a
   remote. Restart with stored Auth/session/queue must stay silent until explicit
   user play/transfer; it must not claim automatically.
4. Route every command through the same intent layer: play/pause/resume/next/
   previous/seek, volume set/up/down/mute, shuffle/repeat, play_track/play_queue,
   queue_add/move/remove/clear. Preserve authoritative queue partitions and local
   player processing. Do not allow direct store/native paths to bypass ownership.
5. Build accessible mobile device picker, active/listening-on state, projected
   progress, active-device volume/mute/queue, rename/removal and clear empty,
   offline/error/reconnecting states using existing components/theme.
6. Connect Android foreground mediaPlayback service/notification/MediaSession
   and iOS AVAudioSession/Now Playing/MPRemoteCommandCenter. Verify native config
   through the existing Expo plugin and actual merged manifests. Keep applicable
   foreground-service, notification and Bluetooth permissions; request local
   media access only for existing local-library features. No microphone/location
   permission is required for coordination.
7. Handle calls/audio focus, ducking, headphone unplugging, Bluetooth/AirPlay,
   interruption end and media-services resets. Never resume after another
   device took ownership, even if an OS callback suggests resume.
8. Preserve Rooms' separate multi-account API/timeline. Hydration cannot generate
   room changes; old-device handover cannot call room_leave for the new player.
   Test regressions, update progress and commit this phase.

## Quick device switch on mobile

Implement the same connect UI on the full-screen player next to volume and on
the floating mini player in compact form. Use a distinct devices icon, an accent
state and Playing on <device> label for remote playback, plus the online-device
badge. Open a gesture-friendly bottom sheet (prefer @gorhom/bottom-sheet with
the existing Gesture Handler/Reanimated versions), with safe-area/accessible
focus and pan/backdrop/close dismissal. Use at least 44pt touch targets, labels,
screen-reader status announcements, reduced-motion behavior and expo-haptics
selection feedback respecting OS preferences.

List This phone first with its real name/type, then only fresh online devices;
exclude offline or >=20-second-stale remote owners even while ownership state
still names them. Keep an offline local row disabled and unhighlighted. Clear
Playing on <device>, remote accent and active highlight when presence expires.
Highlight the active device with Playing/equalizer. Include Connecting/Connected/
inline error, empty/same-account/online help, loading and disconnect/retry states.
Both players use the same ported useConnectDevices controller logic/types from
the bundle, supplied by a mobile ConnectDevicesSource adapter. Do not copy the
desktop-only connectDesktop.ts or put transport calls in UI components.

Selection uses existing transfer and exact PlaybackCommandReceipt acknowledgement,
not claim or a new backend event. Await matching applied, respect the 20-second
UI timeout, ignore late attempts, keep server ownership authoritative on failure
and update live if a third device takes over. A timeout does not undo the server
request. Going remote stops both native decks cleanly; becoming active obtains
lease, starts actual phone audio and retains background/lock-screen handling.
Remote mini/full player controls and volume must target the actual active
device, never the phone system volume. Appearance/disappearance/offline filtering
must work live without manual refresh.

Add mobile checklist/tests for ordering, offline/stale-owner label and highlight
removal, stale filtering, online badge/remote accent, both-direction transfer/
queue/position, failure/timeout/late ack, third
takeover, empty/loading/retry, sheet gestures/a11y/haptics, and active-background
versus remote-mode audio/lock-screen behavior. Preserve all provisional banners
and leave live scenarios NOT RUN until test credentials and authorization exist.

`onReceipt` on the shared playback service is a local observer newly exposed for
this UI; it does not change the SQL/RPC/Realtime protocol. The typed-in receipt
must remain exactly payload-free PlaybackCommandReceipt.

## Phase 4: verification

Run the mobile project's existing `npm run typecheck`, `npm run lint`, `npm test`
and appropriate Android/iOS builds. Add focused behavioral tests for ownership,
stale/duplicate events, deferred native promises, lease cutoff with frozen JS,
queue revision conflicts, token refresh/revocation, background lifecycle and
silent restart. Test real production code, not a second imitation of the reducer.
Use isolated QA storage and an unroutable test project for offline validation;
compile native builds without launching a live-configured signed-in app.

When explicitly authorized and credentials exist, execute **every** scenario in
MOBILE_HANDOFF.md's checklist and LIVE_TEST_RUNBOOK.md using desktop + Android +
iOS physical devices as appropriate. Include a distinct account B for isolation,
two sessions of A, natural/forced token failures, all commands, offline/expiry/
backoff, simultaneous claims, remove/remove_others, actual silence/overlap and
background/lock-screen/focus/killed behavior. Use environment-only test secrets.

Report each result and method as offline test, live script, or live native app +
script. Script acknowledgements cannot establish audible/native success. If live
work is unavailable, mark NOT RUN; global Auth logout remains BLOCKED until
implemented/explicitly accepted. Do not claim a final contract, passing live test
or complete rollout based on offline tests alone. Fix introduced failures, add
regressions and rerun affected checks. Update progress and commit.

## Phase 5: final documentation and handback

Document changed mobile files, exact shared contract, native config, copy/port
deviations, migration/Cron status, what was tested and what remains unverified.
Keep PROGRESS.md resumable with precise next steps; commit the completed phase.
Keep the provisional banner until the live runbook passes and the Auth logout
limitation is fixed or explicitly accepted. Never silently redefine requirements
to claim completion.

Begin with the mobile audit. Continue autonomously within the authorized offline
scope; stop only for a material blocker or an explicit live/backend decision.
Do not modify unrelated desktop/mobile features or create a second backend.
