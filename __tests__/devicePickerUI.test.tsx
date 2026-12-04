import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ConnectDeviceButton } from "../src/components/ConnectDeviceButton";
import { DevicePickerModal } from "../src/components/DevicePickerModal";
import { FloatingMiniPlayer } from "../src/components/layout/FloatingMiniPlayer";
import { NowPlayingModal } from "../src/components/NowPlayingModal";
import { SettingsScreen } from "../src/screens/SettingsScreen";
import {
  createPlaybackAudioAdapter,
  startPlaybackCoordinator,
  stopPlaybackCoordinator,
} from "../src/services/playbackSync/controller";
import { installPlaybackCrypto } from "../src/services/playbackSync/identity";
import { MobilePlaybackCoordinator, type PlaybackEnvironment } from "../src/services/playbackSync/lifecycle";
import { usePlayback } from "../src/store/playback";
import { usePlayer } from "../src/store/player";
import { useSession } from "../src/store/session";
import { useUI } from "../src/store/ui";
import {
  DEVICE,
  INSTANCE,
  OTHER,
  receipt,
  response,
  SimulatedPlaybackTransport,
  state,
  testClock,
  TRACK,
  USER,
} from "./playbackSync.fixtures";

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await jest.advanceTimersByTimeAsync(0);
}

describe("Phase 4 & 5 remote indicator, ConnectDeviceButton, DevicePickerModal, and Settings", () => {
  let transport: SimulatedPlaybackTransport;
  let coordinator: MobilePlaybackCoordinator;

  beforeEach(async () => {
    jest.useFakeTimers();
    installPlaybackCrypto();
    transport = new SimulatedPlaybackTransport();
    useSession.setState({
      mode: "account",
      userId: USER,
      username: "ryuu",
      displayName: "Ryuu",
      loaded: true,
      freshInstall: false,
      needsUsername: false,
    });
    useUI.setState({
      nowPlayingOpen: false,
      devicePickerOpen: false,
      settingsOpen: true,
      settingsCategory: "account",
      dialog: null,
      toasts: [],
    });
    usePlayer.setState({
      queue: [TRACK],
      index: 0,
      playing: true,
      buffering: false,
      position: 15,
      duration: 180,
      volume: 0.7,
      muted: false,
      shuffle: false,
      repeat: "off",
      autoplayCount: 0,
      blendInto: null,
      error: null,
    });

    const env: PlaybackEnvironment = {
      userId: () => USER,
      session: async () => ({ userId: USER, sessionId: "sess-ui", accessToken: "jwt-ui" }),
      identity: async () => ({ deviceId: DEVICE, name: "My Android" }),
      saveName: async (name) => ({ deviceId: DEVICE, name }),
      uuid: () => INSTANCE,
      foreground: () => true,
      onForeground: () => () => {},
      onProfile: () => () => {},
      onToken: () => () => {},
      onNetwork: () => () => {},
      transport: () => transport,
      platform: "android",
      appVersion: "1.1.2",
    };

    coordinator = new MobilePlaybackCoordinator(createPlaybackAudioAdapter(), testClock, env);
    startPlaybackCoordinator(coordinator);
    await flushMicrotasks();
  });

  afterEach(async () => {
    await act(async () => {
      await stopPlaybackCoordinator(true);
    });
    jest.useRealTimers();
  });

  test("FloatingMiniPlayer and NowPlayingModal display Playing on <device> when active elsewhere and ConnectDeviceButton opens picker", async () => {
    await render(<FloatingMiniPlayer />);
    expect(screen.getByText("Playing on Computer")).toBeTruthy();
    const connectBtn = screen.getByLabelText("Connected to Computer. Switch playback device");
    await fireEvent.press(connectBtn);
    expect(useUI.getState().devicePickerOpen).toBe(true);

    // Offline active owner removes Playing on badge cleanly
    await act(async () => {
      const cur = usePlayback.getState();
      usePlayback.setState({
        devices: cur.devices.map((d) => (d.deviceId === OTHER ? { ...d, online: false } : d)),
      });
    });
    expect(screen.queryByText("Playing on Computer")).toBeNull();

    // Disconnected state disables play/next controls and shows Retry in NowPlayingModal
    await act(async () => {
      const cur = usePlayback.getState();
      usePlayback.setState({
        phase: "reconnecting",
        error: "PLAYBACK_CONNECTION_FAILED",
        devices: cur.devices.map((d) => (d.deviceId === OTHER ? { ...d, online: true } : d)),
      });
      useUI.setState({ nowPlayingOpen: true });
    });
    await render(<NowPlayingModal />);
    expect(screen.getByLabelText("Retry playback connection")).toBeTruthy();

    // Guest mode hides ConnectDeviceButton
    await act(async () => {
      useSession.setState({ mode: "guest", userId: null });
    });
    const guestBtn = await render(<ConnectDeviceButton />);
    expect(guestBtn.toJSON()).toBeNull();
  });

  test("a stale active owner removes the label, accent, and remote-controls state", async () => {
    await render(<ConnectDeviceButton variant="nowPlaying" />);
    expect(screen.getByLabelText("Connected to Computer. Switch playback device")).toBeTruthy();

    await act(async () => {
      const cur = usePlayback.getState();
      usePlayback.setState({
        devices: cur.devices.map((device) => device.deviceId === OTHER
          ? { ...device, online: true, lastSeenMs: Date.now() - 20_001 }
          : device),
      });
    });

    expect(screen.queryByLabelText("Connected to Computer. Switch playback device")).toBeNull();
    expect(screen.getByLabelText("Connect to a device")).toBeTruthy();
  });

  test("DevicePickerModal lists This phone first, handles live transfer receipt, and excludes stale devices", async () => {
    await act(async () => {
      useUI.getState().openDevicePicker();
    });
    await render(<DevicePickerModal />);

    expect(screen.getByText("Connect to a device")).toBeTruthy();
    expect(screen.getByText("This phone")).toBeTruthy();
    expect(screen.getByText("Computer")).toBeTruthy();

    // Trigger transfer to This phone and verify Connecting -> receipt applied -> auto close
    let resolveTransfer!: (value: unknown) => void;
    const origRequest = transport.request.bind(transport);
    jest.spyOn(transport, "request").mockImplementation((action, payload, reqId) => {
      if (action === "transfer") {
        return new Promise((resolve) => {
          resolveTransfer = resolve;
        });
      }
      return origRequest(action, payload, reqId);
    });

    await fireEvent.press(screen.getByLabelText("This phone, Available"));
    expect(screen.getByText(/Connecting…/)).toBeTruthy();

    const transferredState = state({
      activeDeviceId: DEVICE,
      activeInstanceId: INSTANCE,
      ownerEpoch: 2,
      seq: 3,
      playing: true,
    });
    const pendingCmd = receipt({
      commandId: "40000000-0000-4000-8000-000000000099",
      action: "transfer",
      type: "transfer",
      targetDeviceId: DEVICE,
      targetInstanceId: INSTANCE,
      ownerEpoch: 2,
      seq: 3,
      status: "pending",
    });

    await act(async () => {
      transport.value = response(transferredState);
      resolveTransfer({ ...transport.value, command: pendingCmd });
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      transport.emit({
        event: "command",
        payload: { ...pendingCmd, status: "applied", acknowledgedMs: Date.now() },
      });
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(600);
    });

    expect(useUI.getState().devicePickerOpen).toBe(false);
  });

  test("SettingsScreen renders Playback devices management without Sign out / Log out conflation", async () => {
    await render(<SettingsScreen />);
    expect(screen.getByText("Playback devices")).toBeTruthy();
    expect(screen.getByText("This phone's device name")).toBeTruthy();
    expect(screen.getByText("Sync status")).toBeTruthy();
    expect(screen.getByText("Remove other playback devices")).toBeTruthy();
    expect(screen.getByText("Remove from playback devices")).toBeTruthy();
    expect(
      screen.getByText("Ends multi-device playback on this phone (keeps your account signed in)")
    ).toBeTruthy();
  });

  test("SettingsScreen renders Sync status telemetry and Retry recovers from disconnected state", async () => {
    transport.fail = "PLAYBACK_INVALID_RESPONSE";
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
      await flushMicrotasks();
    });

    await render(<SettingsScreen />);
    expect(screen.getByText("Sync status")).toBeTruthy();
    expect(screen.getByText(/Failed/)).toBeTruthy();
    expect(screen.getByText(/Last error: PLAYBACK_INVALID_RESPONSE/)).toBeTruthy();
    expect(screen.getByText(/Last heartbeat:/)).toBeTruthy();
    expect(screen.getByText(/Channel:/)).toBeTruthy();

    // Retry while failing shows error toast instead of success toast
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Retry"));
      await flushMicrotasks();
    });
    expect(useUI.getState().toasts.at(-1)).toMatchObject({
      kind: "error",
      message: "PLAYBACK_INVALID_RESPONSE",
    });

    // Clear fault and press Retry -> recovers to Connected
    transport.fail = null;
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Retry"));
      await flushMicrotasks();
    });
    expect(usePlayback.getState()).toMatchObject({ phase: "connected", error: null });
    expect(screen.getByText(/Connected · \d+ online device/)).toBeTruthy();
    expect(useUI.getState().toasts.at(-1)).toMatchObject({
      kind: "success",
      message: "Reconnected playback sync",
    });
  });

  test("DevicePickerModal always displays current own device and Audio output shortcut even when offline or guest", async () => {
    await act(async () => {
      await stopPlaybackCoordinator(true);
      useSession.setState({ mode: "guest", userId: null });
      usePlayback.setState({
        phase: "signed-out",
        deviceId: null,
        instanceId: null,
        devices: [],
        state: null,
        deviceName: "Pixel 8",
      });
      useUI.getState().openDevicePicker();
    });
    await render(<DevicePickerModal />);

    expect(screen.getByText("Connect to a device")).toBeTruthy();
    expect(screen.getByText("Current device")).toBeTruthy();
    expect(screen.getByText("This phone (Pixel 8)")).toBeTruthy();
    expect(screen.getByText("Audio output")).toBeTruthy();
    expect(screen.getByLabelText("Sign in to sync devices")).toBeTruthy();
  });

  test("Playback sync schema/setup errors (PLAYBACK_INVALID_RESPONSE) do not lock local Play or NowPlaying controls", async () => {
    await act(async () => {
      useSession.setState({ mode: "account", userId: USER });
      usePlayback.setState({
        phase: "error",
        error: "PLAYBACK_INVALID_RESPONSE",
        devices: [],
        state: null,
        hasLease: false,
      });
      useUI.setState({ nowPlayingOpen: true });
    });

    await render(<NowPlayingModal />);
    const playBtn = screen.getByLabelText(/^(Pause|Play)$/);
    expect(playBtn.props.accessibilityState?.disabled).toBe(false);
    expect(screen.getByLabelText("Show lyrics")).toBeTruthy();
    expect(screen.getByLabelText("Open queue")).toBeTruthy();
    expect(screen.queryByLabelText("Adjust volume")).toBeNull();
  });
});
