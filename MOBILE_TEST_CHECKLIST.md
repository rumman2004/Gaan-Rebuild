# PROVISIONAL: built on an unverified contract

Live verification against the shared Supabase backend (`LIVE_TEST_RUNBOOK.md`) has **NOT RUN** yet (`Global Auth logout` is **BLOCKED** by current playback-only revocation semantics). Do **not** mark this mobile build release-ready until every live scenario below passes against real credentials and deployed migrations `0006` and `0007`.

## Fencing-specific real-device scenarios (NOT RUN)

Run these on Android and iOS where applicable, with two devices signed into the same QA account. These complement the broader matrix below and must remain `NOT RUN` until device testing is complete.

| Scenario | Required checks | Result |
| --- | --- | --- |
| Takeover during background playback | Background the current owner, transfer from the second device, and verify the old native decks stop before `stop_ack`; only the new owner is audible. | NOT RUN |
| JS suspended while playing | Suspend JS while the phone owns playback and prevent lease renewal; verify the native watchdog stops audio at the monotonic deadline and emits lease expiry. | NOT RUN |
| Call interruption after takeover | Take over from the phone, trigger/end a call interruption on the old owner, and verify `resumeRequested` is refused because ownership is gone; no stale label/accent remains. | NOT RUN |
| Rapid transfer back and forth | Transfer A -> B -> A repeatedly; verify no overlap, stop-before-ack ordering, newest epoch ownership, and correct picker/mini-player accent. | NOT RUN |
| Killed app while playing | Force-kill the active app and wait past the watchdog deadline; verify audio stops and the killed device is stale/offline and not labelled as owner. | NOT RUN |
| Slow audio stop during takeover | Reproduce a delayed native stop over 1500 ms; verify no `stop_ack`, no retained ownership, and pause/volume-zero fallback on both decks. | NOT RUN |

---

## 1. Automated Offline Verification (Executed)

Run on Windows (`D:\Rumman Ahmed\Projects\depolyed\Gaan IOS`) with offline/simulated transport (`SimulatedPlaybackTransport`) — no live Supabase calls made:

- [x] `tsc --noEmit` (`npm run typecheck`) — TypeScript strict check
- [x] `npm run lint` — ESLint check across `App.tsx`, `src/`, `__tests__/`
- [x] `npm test` — Jest + React Native Testing Library suites covering:
  - Identity persistence independent of profile logout (`__tests__/playbackIdentity.test.ts`)
  - Transport RPC / Realtime topic filtering / normalization (`__tests__/playbackTransport.test.ts`)
  - Lifecycle foreground heartbeats, background suspend, `NetInfo` drops, exponential backoff, `TOKEN_REFRESHED` (`__tests__/playbackLifecycle.test.ts`)
  - Core sync service epoch/seq ordering, duplicate receipt acking, stop-before-ack, lease expiry (`__tests__/playbackSync.test.ts`)
  - Audio gating, silent cold restart, active command routing, remote ownership loss silence, offline-owner exclusion, timeline projection (`__tests__/playbackAudioAndRemote.test.ts`)
  - Remote mini player / NowPlaying UI, `ConnectDeviceButton`, `DevicePickerModal`, and Settings device management (`__tests__/devicePickerUI.test.tsx`)
  - Existing store/UI regressions (`__tests__/components.test.tsx`, `__tests__/uiUpgrade.test.tsx`, `shuffle`, `sleepAndRoom`, `validators`, etc.)

---

## 2. Live Backend & Cross-Device Checklist (`NOT RUN`)

Execute with dedicated QA accounts (Account A & Account B) and real public project keys (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`) only after desktop `LIVE_TEST_RUNBOOK.md` passes. Record `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN` with exact observations.

| # | Scenario | Platform | Result | Expected Verification Criteria |
| --- | --- | --- | --- | --- |
| 1 | Desktop -> Phone handoff (`claim` & `transfer`) | Android / iOS <-> Desktop | NOT RUN | Desktop stops audibly; phone loads same queue & interpolated position; desktop shows `Playing on <phone>` and updates seek/volume targets |
| 2 | Phone -> Desktop handoff (`transfer` via `DevicePickerModal`) | Android / iOS <-> Desktop | NOT RUN | Row shows `Connecting…` until applied receipt; native ExoPlayer/AVPlayer decks stop immediately via `silenceAudio()`; UI transitions to `Playing on <desktop>` |
| 3 | Rapid claim / conflict resolution | Android / iOS <-> Desktop | NOT RUN | Higher `ownerEpoch` / `seq` wins cleanly; losing phone closes `audioGate` before `stop_ack` with zero overlapping audio |
| 4 | All remote commands from phone & desktop | Android / iOS <-> Desktop | NOT RUN | `play`, `pause`, `resume`, `next`, `previous` (<3s restart / >3s skip), `seek`, `volume`, `volume_up`, `volume_down`, `mute`, `shuffle`, `repeat` (`off`/`all`/`one`), `play_track`, `play_queue`, `queue_add`, `queue_move`, `queue_remove`, `queue_clear` match audio + queue state |
| 5 | Local file boundary & `TRACK_UNAVAILABLE` | Android / iOS <-> Desktop | NOT RUN | Playing `local:` track never leaks `localPath` (`wireTrack` omits path & sets `originDeviceId`); remote target rejects gracefully with `TRACK_UNAVAILABLE` when unavailable |
| 6 | Foreground heartbeat & background/killed expiry (>20s) | Android & iOS | NOT RUN | Phone heartbeats every 5s in foreground; when backgrounded as remote or force-killed, drops offline after 20s and ownership clears cleanly; resuming foreground re-registers & resyncs without auto-claiming audio |
| 7 | Background active playback lease continuity | Android & iOS | NOT RUN | When phone holds active lease (`hasLease && playing`), background audio & lease renewals continue playing with screen locked until another device claims or user pauses |
| 8 | Lock screen / notification media controls | Android & iOS | NOT RUN | MediaStyle notification (Android) and `MPNowPlayingInfoCenter` / `MPRemoteCommandCenter` (iOS) control active playback and publish to remote viewers; notification clears on `silenceAudio()` |
| 9 | Audio interruptions & route changes | Android & iOS | NOT RUN | Incoming call / transient focus duck-or-pause resumes appropriately; permanent focus loss / headphone unplug (`AUDIO_BECOMING_NOISY`) pauses ExoPlayer/AVPlayer AND syncs `pause` state to server; AirPlay/Bluetooth switches cleanly |
| 10 | Network loss & offline distinction | Android & iOS | NOT RUN | Account mode stops active lease audio within 12s deadline when offline & disables remote controls with Retry banner; guest offline / downloaded local playback stays playable |
| 11 | Reconnect, exponential backoff & resync | Android & iOS | NOT RUN | Reconnect retries ~1s..30s + jitter; missed queue/track updates while offline resync via `get` on reconnect without stealing active desktop ownership |
| 12 | Long-lived JWT refresh mid-session | Android & iOS | NOT RUN | `TOKEN_REFRESHED` calls `reauthenticate(accessToken)` smoothly; Realtime broadcasts & RPCs continue uninterrupted past initial token expiry; invalid refresh token silences & surfaces auth error |
| 13 | Private Realtime channel isolation | Account A vs Account B | NOT RUN | `playback_topic_ok` rejects Account B join attempts; Account A state/command broadcasts never reach Account B |
| 14 | Device Picker live updates & stale exclusion | 2-3 live devices | NOT RUN | New apps appear automatically; stale/offline (`>=20s`) devices & offline owners become non-selectable and lose `Playing on` / accent; third-device takeover moves highlight live; missing ack times out at 20s cleanly |
| 15 | Settings rename, `remove`, `remove_others` | Android & iOS <-> Desktop | NOT RUN | Renaming updates picker everywhere (`1-64` printable chars); `remove_others` fences other devices; `remove` revokes phone playback registration (`PLAYBACK_DEVICE_REVOKED`) while preserving GAAN Auth session |
| 16 | Global Auth logout via playback removal | Account Auth | BLOCKED | Current contract revokes playback registrations only; does not invalidate Supabase Auth sessions globally |
| 17 | Cold restart while playing elsewhere or locally | Android & iOS | NOT RUN | Relaunching restores queue/remote metadata silently (`playing` never auto-starts locally); same `deviceId` persists while `instanceId` rotates |
| 18 | Core feature regressions | Android & iOS | NOT RUN | Guest mode, Search, Home recommendations, Downloads, Local Music, Lyrics, EQ/Crossfade DSP, Listen Together Rooms, Backups remain intact; Rooms handoff does not clash with Connect leases |
