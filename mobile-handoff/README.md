PROVISIONAL: live verification not yet run. Do not treat the contract as final until LIVE_TEST_RUNBOOK.md has passed.

# Portable playback source bundle

Source: accepted desktop Phase 3 d586dcb; offline verification commit 4a065e8.
The source files below are exact copies of the desktop core and quick-switch
logic. service.ts includes its additive onReceipt observer for device switching;
the backend RPC/event/receipt contract is unchanged.

```text
mobile-handoff/
  src/
    types.ts                         Track dependency only
    services/playbackSync/
      types.ts
      math.ts
      validation.ts
      intent.ts
      service.ts
      connectDevices.ts              portable selection types/controller
      useConnectDevices.ts           shared React / React Native hook
```

Read [MOBILE_HANDOFF.md](../MOBILE_HANDOFF.md),
[MOBILE_PROMPT.md](../MOBILE_PROMPT.md) and
[LIVE_TEST_RUNBOOK.md](../LIVE_TEST_RUNBOOK.md) before integrating. Copy this
folder plus those documents together when handing it to another project.

Copy `src/services/playbackSync` into the mobile project's matching directory.
Merge the Track fields in [src/types.ts](src/types.ts) with its existing type;
do not overwrite mobile's whole type module. Relative imports of `../../types`
already match that layout. Preserve `originDeviceId` and never transmit
`localPath`, even though the application's Track type supports local files.

The core/controller has no React, Electron, DOM-element, native-audio or Supabase
imports. The optional useConnectDevices wrapper imports React's useSyncExternalStore
and works in React Native with a native ConnectDevicesSource adapter.
It uses `performance.now`, global timers and `globalThis.crypto.randomUUID`;
provide compatible native clocks and a secure UUID implementation using the
already-installed expo-crypto if absent. It is not a standalone mobile player:
provide authenticated RPC/Realtime, storage/lifecycle and native audio adapters.
The service's `start` sends `type: "desktop"`; the mobile transport must normalize
the register payload to `type: "mobile"` without altering its other fields.
Native lease enforcement and completion-aware stop acknowledgement are mandatory.

Create one ConnectDevicesController with the existing service's getState,
subscribe, onReceipt and transfer plus the native reconnect callback. Subscribe
to terminal receipts before issuing a transfer. The controller handles freshness,
ordering, pending/applied/failed/superseded outcomes and a 20-second UI timeout;
it never edits authoritative ownership. Do not copy connectDesktop.ts or the DOM
picker into mobile. Reimplement the bottom sheet as specified in the handoff.
Offline or >=20-second-stale remote owners are filtered like every other remote
device. The local row remains visible but cannot be active or selectable while
offline; neither case may retain a Playing on label or stale active highlight.

The bundle intentionally contains no credentials, .env, desktop IPC, renderer
store bindings, audio engine or dependency lockfile. Existing mobile auth and
`modules/gaan-audio` must be reused. No mobile repository files were modified.
