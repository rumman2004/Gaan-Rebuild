import type { PlaybackCommandReceipt, PlaybackDevice, PlaybackLocalState, PlaybackResponse } from "./types";
import type { PlaybackClock } from "./service";

export interface ConnectDevice extends PlaybackDevice {
  local: boolean;
  selectable: boolean;
  status: string;
}

export interface ConnectDevicesSource {
  getState(): PlaybackLocalState;
  subscribe(listener: () => void): () => void;
  onReceipt(listener: (receipt: PlaybackCommandReceipt) => void): () => void;
  transfer(deviceId: string): Promise<PlaybackResponse>;
  retry(): Promise<void>;
}

export interface DeviceSelection {
  deviceId: string;
  phase: "connecting" | "success" | "error";
  error: string | null;
}

export interface ConnectDevicesState {
  devices: ConnectDevice[];
  phase: PlaybackLocalState["phase"];
  activeDevice: ConnectDevice | null;
  playingElsewhere: boolean;
  otherOnline: number;
  selection: DeviceSelection | null;
  error: string | null;
  retrying: boolean;
}

export const PLAYBACK_PRESENCE_TIMEOUT_MS = 20_000;

export function isFreshPlaybackDevice(device: PlaybackDevice, serverNow: number): boolean {
  return device.online && device.lastSeenMs >= serverNow - PLAYBACK_PRESENCE_TIMEOUT_MS;
}

export function connectDeviceList(playback: PlaybackLocalState, serverNow: number): ConnectDevice[] {
  const active = playback.state;
  return playback.devices.filter((device) => device.deviceId === playback.deviceId ||
    isFreshPlaybackDevice(device, serverNow)).map((device): ConnectDevice => {
    const local = device.deviceId === playback.deviceId;
    const online = isFreshPlaybackDevice(device, serverNow);
    const owns = online && active?.activeDeviceId === device.deviceId && active.activeInstanceId === device.instanceId;
    return { ...device, local, online, active: owns,
      selectable: online && playback.phase === "connected" && !owns && (!local || device.instanceId === playback.instanceId),
      status: !online ? "Offline" : owns ? active?.playing ? "Playing" : "Active device" : "Available" };
  }).sort((a, b) => Number(b.local) - Number(a.local) || Number(b.active) - Number(a.active) ||
    a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId));
}

function selectionError(error: unknown): string {
  const code = error instanceof Error ? error.message : "PLAYBACK_CONNECTION_FAILED";
  if (code.includes("TRANSFER_TIMEOUT")) return "The device did not respond in time. Check it is online and try again.";
  if (code.includes("SUPERSEDED")) return "Playback changed on another device. Select a device again.";
  if (code.includes("DEVICE_OFFLINE")) return "This device is no longer online.";
  if (code.includes("TRACK_UNAVAILABLE")) return "This track is not available on that device.";
  if (code.includes("SESSION_CHANGED")) return "The playback session changed. Reconnect and try again.";
  return `Could not connect: ${code.replace(/^PLAYBACK_/, "").replaceAll("_", " ").toLowerCase()}.`;
}

const defaultClock: PlaybackClock = {
  now: () => performance.now(), schedule: (fn, delay) => setTimeout(fn, delay), cancel: (timer) => clearTimeout(timer),
};

/** Selection state never edits playback ownership; only authoritative service updates do. */
export class ConnectDevicesController {
  private listeners = new Set<() => void>();
  private off: (() => void)[] = [];
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private stateRef: PlaybackLocalState["state"] = null;
  private serverAt = 0;
  private observedAt = 0;
  private selection: DeviceSelection | null = null;
  private receipt: PlaybackCommandReceipt | null = null;
  private identity: string;
  private earlyReceipts = new Map<string, PlaybackCommandReceipt>();
  private retrying = false;
  private error: string | null = null;
  private snapshot: ConnectDevicesState;

  constructor(private readonly source: ConnectDevicesSource, private readonly clock = defaultClock, private readonly timeoutMs = 20000) {
    this.identity = this.currentIdentity();
    this.snapshot = this.derive();
  }

  private currentIdentity(): string {
    const local = this.source.getState();
    return `${local.state?.userId ?? ""}:${local.deviceId ?? ""}:${local.instanceId ?? ""}`;
  }

  private derive(): ConnectDevicesState {
    const playback = this.source.getState();
    if (this.stateRef !== playback.state) {
      this.stateRef = playback.state;
      this.serverAt = playback.state?.serverMs ?? 0;
      this.observedAt = this.clock.now();
    }
    const now = this.serverAt + Math.max(0, this.clock.now() - this.observedAt);
    const devices = connectDeviceList(playback, now);
    const activeDevice = devices.find((device) => device.active) ?? null;
    return { devices, activeDevice, playingElsewhere: !!activeDevice && !activeDevice.local,
      otherOnline: devices.filter((device) => !device.local && device.online).length, phase: playback.phase,
      selection: this.selection, retrying: this.retrying, error: this.error ?? playback.error };
  }

  getSnapshot = (): ConnectDevicesState => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.off = [this.source.subscribe(this.update), this.source.onReceipt(this.receive)];
      this.update();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.off.forEach((off) => off()); this.off = [];
        if (this.expiryTimer) this.clock.cancel(this.expiryTimer);
        this.expiryTimer = null;
        this.cancelSelection();
      }
    };
  };

  private cancelSelection(): void {
    this.generation += 1;
    if (this.timeout) this.clock.cancel(this.timeout);
    this.timeout = null; this.receipt = null; this.selection = null; this.earlyReceipts.clear();
  }

  private update = (): void => {
    const local = this.source.getState();
    const identity = this.currentIdentity();
    if (identity !== this.identity) {
      this.cancelSelection();
      this.identity = identity;
    }
    if (this.receipt && local.state &&
        (local.state.ownerEpoch > this.receipt.ownerEpoch || (local.state.ownerEpoch === this.receipt.ownerEpoch &&
          local.state.seq >= this.receipt.seq && (local.state.activeDeviceId !== this.receipt.targetDeviceId ||
            local.state.activeInstanceId !== this.receipt.targetInstanceId)))) {
      if (this.selection?.phase === "connecting") this.finish(new Error("PLAYBACK_SUPERSEDED"));
      else if (this.selection?.phase === "success") this.selection = null;
      this.receipt = null;
    }
    this.snapshot = this.derive();
    if (this.expiryTimer) this.clock.cancel(this.expiryTimer);
    this.expiryTimer = null;
    if (this.listeners.size) {
      const now = this.serverAt + Math.max(0, this.clock.now() - this.observedAt);
      const deadlines = local.devices.filter((device) => isFreshPlaybackDevice(device, now))
        .map((device) => device.lastSeenMs + PLAYBACK_PRESENCE_TIMEOUT_MS - now);
      if (deadlines.length) this.expiryTimer = this.clock.schedule(this.update, Math.min(...deadlines) + 1);
    }
    for (const listener of this.listeners) listener();
  };

  private receive = (receipt: PlaybackCommandReceipt): void => {
    if (receipt.action !== "transfer" || receipt.status === "pending") return;
    if (!this.receipt || this.receipt.commandId !== receipt.commandId) {
      this.earlyReceipts.set(receipt.commandId, receipt);
      if (this.earlyReceipts.size > 100) this.earlyReceipts.delete(this.earlyReceipts.keys().next().value ?? "");
      return;
    }
    if (receipt.ownerEpoch !== this.receipt.ownerEpoch || receipt.seq !== this.receipt.seq ||
        receipt.targetDeviceId !== this.receipt.targetDeviceId || receipt.targetInstanceId !== this.receipt.targetInstanceId) return;
    this.finish(receipt.status === "applied" ? null : new Error(receipt.errorCode ?? `PLAYBACK_${receipt.status.toUpperCase()}`));
    this.update();
  };

  private finish(error: Error | null): void {
    if (!this.selection || this.selection.phase !== "connecting") return;
    if (this.timeout) this.clock.cancel(this.timeout);
    this.timeout = null;
    this.selection = { ...this.selection, phase: error ? "error" : "success", error: error ? selectionError(error) : null };
    if (error) this.receipt = null;
  }

  select = async (deviceId: string): Promise<void> => {
    if (this.selection?.phase === "connecting") return;
    this.cancelSelection();
    const run = this.generation;
    this.selection = { deviceId, phase: "connecting", error: null };
    this.error = null;
    const available = this.derive().devices.find((device) => device.deviceId === deviceId);
    if (!available?.selectable) { this.finish(new Error("PLAYBACK_DEVICE_OFFLINE")); this.update(); return; }
    if (available.active) { this.finish(null); this.update(); return; }
    this.timeout = this.clock.schedule(() => {
      this.finish(new Error("PLAYBACK_TRANSFER_TIMEOUT")); this.generation += 1; this.update();
    }, this.timeoutMs);
    this.update();
    try {
      const response = await this.source.transfer(deviceId);
      if (run !== this.generation || this.selection?.phase !== "connecting") return;
      const receipt = response.command;
      if (!receipt || receipt.action !== "transfer" || receipt.targetDeviceId !== deviceId) throw new Error("PLAYBACK_INVALID_RESPONSE");
      this.receipt = receipt;
      const early = this.earlyReceipts.get(receipt.commandId);
      if (early) this.receive(early);
      else if (receipt.status !== "pending") this.receive(receipt);
      this.update();
    } catch (error) {
      if (run !== this.generation) return;
      this.finish(error instanceof Error ? error : new Error("PLAYBACK_CONNECTION_FAILED")); this.update();
    }
  };

  retry = async (): Promise<void> => {
    if (this.retrying) return;
    this.retrying = true; this.error = null; this.cancelSelection(); this.update();
    const run = this.generation;
    try { await this.source.retry(); }
    catch (error) { if (run === this.generation) this.error = selectionError(error); }
    finally { this.retrying = false; this.update(); }
  };
}
