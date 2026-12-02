import { isNewerSequence, positionAt } from "./math";
import type {
  PlaybackAction, PlaybackAudioAdapter, PlaybackCommandReceipt, PlaybackEvent, PlaybackLocalState,
  PlaybackRequestTransport, PlaybackResponse, PlaybackSnapshot, PlaybackState,
} from "./types";
import { assertQueuePage, assertResponse } from "./validation";

export function playbackError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return /PLAYBACK_[A-Z0-9_]+/.exec(message)?.[0] ?? "PLAYBACK_CONNECTION_FAILED";
}

export interface PlaybackClock {
  now(): number;
  schedule(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>;
  cancel(timer: ReturnType<typeof setTimeout>): void;
}

const clock: PlaybackClock = {
  now: () => performance.now(),
  schedule: (callback, delay) => setTimeout(callback, delay),
  cancel: (timer) => clearTimeout(timer),
};

export class PlaybackSyncService {
  private readonly listeners = new Set<(state: PlaybackLocalState) => void>();
  private readonly receiptListeners = new Set<(receipt: PlaybackCommandReceipt) => void>();
  private eventOff: (() => void) | null = null;
  private generation = 0;
  private applying: Promise<void> = Promise.resolve();
  private refreshTask: Promise<void> | null = null;
  private leaseDeadline = 0;
  private leaseTimer: ReturnType<typeof setTimeout> | null = null;
  private renewTimer: ReturnType<typeof setTimeout> | null = null;
  private queueCache: { revision: number; shuffle: boolean; queue: PlaybackSnapshot["queue"]; unshuffled: string[] | null } | null = null;
  private applied = new Set<string>();
  private serverClock = { serverMs: 0, receivedAt: 0, roundTrip: Infinity };
  private current: PlaybackLocalState = {
    phase: "signed-out", deviceId: null, instanceId: null, devices: [], state: null, hasLease: false, error: null,
  };

  constructor(
    private readonly transport: PlaybackRequestTransport,
    private readonly audio: PlaybackAudioAdapter,
    private readonly time: PlaybackClock = clock,
  ) {}

  getState(): PlaybackLocalState { return this.current; }

  onReceipt(listener: (receipt: PlaybackCommandReceipt) => void): () => void {
    this.receiptListeners.add(listener);
    return () => this.receiptListeners.delete(listener);
  }

  private emitReceipt(receipt: PlaybackCommandReceipt): void {
    for (const listener of this.receiptListeners) listener(receipt);
  }

  subscribe(listener: (state: PlaybackLocalState) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<PlaybackLocalState>): void {
    this.current = { ...this.current, ...patch };
    for (const listener of this.listeners) listener(this.current);
  }

  private valid(generation: number): void {
    if (generation !== this.generation || !this.current.deviceId) throw new Error("PLAYBACK_SESSION_CHANGED");
  }

  private silence(): void {
    if (this.leaseTimer) this.time.cancel(this.leaseTimer);
    if (this.renewTimer) this.time.cancel(this.renewTimer);
    this.leaseTimer = this.renewTimer = null;
    this.leaseDeadline = 0;
    this.audio.silence();
    this.emit({ hasLease: false });
  }

  private fail(error: unknown, generation: number): void {
    if (generation !== this.generation) return;
    this.silence();
    const code = playbackError(error);
    this.emit({ phase: code === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error", error: code });
  }

  async start(deviceId: string, instanceId: string, name: string, platform: string, appVersion: string): Promise<void> {
    this.stop();
    const generation = this.generation;
    this.emit({ phase: "connecting", deviceId, instanceId });
    this.eventOff = this.transport.onEvent((event) => this.onEvent(event, generation));
    await this.request("register", { name, type: "desktop", platform, appVersion });
  }

  stop(): void {
    this.generation += 1;
    this.eventOff?.();
    this.eventOff = null;
    this.silence();
    this.queueCache = null;
    this.applied.clear();
    this.refreshTask = null;
    this.applying = Promise.resolve();
    this.serverClock = { serverMs: 0, receivedAt: 0, roundTrip: Infinity };
    this.emit({ phase: "signed-out", deviceId: null, instanceId: null, devices: [], state: null, error: null });
  }

  private async call(action: PlaybackAction, payload: Record<string, unknown>, generation: number): Promise<PlaybackResponse> {
    this.valid(generation);
    const sentAt = this.time.now();
    const raw = await this.transport.request(action, payload, globalThis.crypto.randomUUID());
    this.valid(generation);
    const response = assertResponse(raw);
    for (const receipt of [...response.commands, ...(response.command ? [response.command] : [])]) this.emitReceipt(receipt);
    const receivedAt = this.time.now();
    const roundTrip = receivedAt - sentAt;
    if (roundTrip < this.serverClock.roundTrip) this.serverClock = { serverMs: response.serverMs + roundTrip / 2, receivedAt, roundTrip };
    if (action === "lease") {
      const state = response.state;
      if (!this.isLocal(state) || state.leaseUntilMs === null || state.ownerEpoch !== this.current.state?.ownerEpoch ||
          (this.current.state && isNewerSequence(this.current.state, state))) throw new Error("PLAYBACK_STALE_STATE");
      // Start at send time: charge the entire round trip and a safety margin.
      const deadline = sentAt + state.leaseUntilMs - response.serverMs - 1500;
      if (deadline <= receivedAt) throw new Error("PLAYBACK_LEASE_EXPIRED");
      if (this.leaseTimer) this.time.cancel(this.leaseTimer);
      this.leaseDeadline = deadline;
      this.leaseTimer = this.time.schedule(() => {
        this.silence();
        this.emit({ phase: "reconnecting", error: "PLAYBACK_LEASE_EXPIRED" });
      }, deadline - receivedAt);
      this.emit({ hasLease: true });
      this.scheduleRenewal(generation);
    }
    return response;
  }

  private scheduleRenewal(generation: number): void {
    if (this.renewTimer) this.time.cancel(this.renewTimer);
    this.renewTimer = this.time.schedule(() => {
      this.renewTimer = null;
      const epoch = this.current.state?.ownerEpoch;
      if (epoch !== undefined) void this.request("lease", { epoch }).catch((error) => this.fail(error, generation));
    }, 4000);
  }

  async request(action: PlaybackAction, payload: Record<string, unknown> = {}): Promise<PlaybackResponse> {
    const generation = this.generation;
    try {
      const response = await this.call(action, payload, generation);
      await this.enqueue(response, generation);
      return response;
    } catch (error) {
      if (playbackError(error) !== "PLAYBACK_LEASE_BLOCKED") this.fail(error, generation);
      throw error;
    }
  }

  claim(snapshot = this.audio.snapshot()): Promise<PlaybackResponse> {
    this.silence();
    this.queueCache = null;
    return this.request("claim", { snapshot });
  }

  transfer(deviceId: string): Promise<PlaybackResponse> { return this.request("transfer", { deviceId }); }

  command(type: string, payload: Record<string, unknown> = {}): Promise<PlaybackResponse> {
    if (!this.current.state?.activeDeviceId) return Promise.reject(new Error("PLAYBACK_NO_ACTIVE_DEVICE"));
    return this.request("command", { type, ...payload });
  }

  private isLocal(state: PlaybackState): boolean {
    return state.activeDeviceId === this.current.deviceId && state.activeInstanceId === this.current.instanceId;
  }

  private onEvent(event: PlaybackEvent, generation: number): void {
    if (generation !== this.generation) return;
    if (event.event === "command") this.emitReceipt(event.payload);
    if (event.event === "connection" && event.payload.phase !== "connected") {
      this.silence();
      this.emit({ phase: event.payload.phase, error: event.payload.error });
      return;
    }
    if (event.event === "command" && event.payload.status === "failed") this.emit({ error: event.payload.errorCode ?? "PLAYBACK_EXECUTION_FAILED" });
    if (event.event === "state" && this.current.state && isNewerSequence(this.current.state, event.payload)) return;
    // Broadcasts are hints. Read the matching state, queue revision and receipts together.
    if (!this.refreshTask) {
      const task = this.request("get").then(() => undefined).catch((error) => this.fail(error, generation));
      this.refreshTask = task;
      void task.finally(() => { if (this.refreshTask === task) this.refreshTask = null; });
    }
  }

  private enqueue(response: PlaybackResponse, generation: number): Promise<void> {
    const next = this.applying.then(() => this.applyResponse(response, generation));
    this.applying = next.catch((error) => this.fail(error, generation));
    return next;
  }

  private async snapshotFor(state: PlaybackState, generation: number): Promise<PlaybackSnapshot> {
    if (!this.queueCache || this.queueCache.revision !== state.queueRevision || this.queueCache.shuffle !== state.shuffle) {
      const queue: PlaybackSnapshot["queue"] = [];
      let unshuffled: string[] | null = null;
      let total = state.queueLength;
      for (let offset = 0; offset < Math.max(1, total); offset += 200) {
        const page = assertQueuePage(await this.transport.request("queue", { queueRevision: state.queueRevision, offset, limit: 200 }, globalThis.crypto.randomUUID()));
        this.valid(generation);
        if (page.queueRevision !== state.queueRevision || page.offset !== offset ||
            page.items.length !== Math.max(0, Math.min(200, state.queueLength - offset))) throw new Error("PLAYBACK_INVALID_RESPONSE");
        queue.push(...page.items);
        if (page.unshuffled !== null) { unshuffled ??= []; unshuffled.push(...page.unshuffled); }
        total = Math.max(total, page.unshuffledLength);
      }
      this.queueCache = { revision: state.queueRevision, shuffle: state.shuffle, queue, unshuffled };
    }
    return {
      queue: this.queueCache.queue, index: state.index,
      positionMs: positionAt(state, this.serverClock.serverMs + this.time.now() - this.serverClock.receivedAt, (state.track?.duration || 86400) * 1000),
      playing: state.playing, volume: state.volume, muted: state.muted, shuffle: state.shuffle,
      repeat: state.repeat, playbackRate: state.playbackRate, autoplayCount: state.autoplayCount,
      unshuffled: this.queueCache.unshuffled, playingFrom: state.playingFrom,
    };
  }

  private async applyResponse(initial: PlaybackResponse, generation: number): Promise<void> {
    this.valid(generation);
    let response = initial;
    if (this.current.state && isNewerSequence(this.current.state, response.state)) return;
    const previous = this.current.state;
    const lostOwner = previous && this.isLocal(previous) && (!this.isLocal(response.state) || previous.ownerEpoch !== response.state.ownerEpoch);
    if (lostOwner) {
      this.silence();
      this.emit({ state: response.state });
      try {
        const stopped = await this.call("stop_ack", { epoch: previous.ownerEpoch }, generation);
        if (!isNewerSequence(response.state, stopped.state)) response = stopped;
      } catch (error) {
        if (playbackError(error) !== "PLAYBACK_NOT_OWNER") throw error;
      }
    }
    let state = response.state;
    this.emit({ state, devices: response.devices, phase: "connected", error: this.current.error });
    if (!this.isLocal(state)) this.silence();
    if (this.isLocal(state) && this.leaseDeadline <= this.time.now()) {
      try {
        response = await this.call("lease", { epoch: state.ownerEpoch }, generation);
        state = response.state;
        this.emit({ state, devices: response.devices });
      } catch (error) {
        if (playbackError(error) !== "PLAYBACK_LEASE_BLOCKED") throw error;
        this.silence();
      }
    }
    const snapshot = await this.snapshotFor(state, generation);
    this.valid(generation);
    try {
      const applied = await this.audio.applyState(state, this.current.hasLease && this.isLocal(state), snapshot);
      this.valid(generation);
      if (applied === false) return;
    } catch (error) {
      this.silence();
      for (const receipt of [...response.commands, ...(response.command ? [response.command] : [])]) {
        if (this.targetsCurrent(receipt)) await this.ack(receipt, "failed", generation, playbackError(error));
      }
      throw error;
    }
    if (!this.current.hasLease) return;
    const receipts = response.command ? [...response.commands, response.command] : response.commands;
    for (const receipt of receipts) {
      if (!this.targetsCurrent(receipt) || this.applied.has(receipt.commandId)) continue;
      await this.ack(receipt, "applied", generation);
      this.applied.add(receipt.commandId);
      if (this.applied.size > 200) this.applied.delete(this.applied.values().next().value ?? "");
    }
  }

  private targetsCurrent(receipt: PlaybackCommandReceipt): boolean {
    return receipt.status === "pending" && receipt.targetDeviceId === this.current.deviceId &&
      receipt.targetInstanceId === this.current.instanceId && receipt.ownerEpoch === this.current.state?.ownerEpoch && receipt.seq === this.current.state.seq;
  }

  private async ack(receipt: PlaybackCommandReceipt, status: "applied" | "failed", generation: number, errorCode?: string): Promise<void> {
    const response = await this.call("ack", {
      commandId: receipt.commandId, epoch: receipt.ownerEpoch, seq: receipt.seq, status,
      ...(errorCode ? { errorCode } : {}),
    }, generation);
    if (status === "failed") this.emit({ state: response.state, error: errorCode ?? "PLAYBACK_EXECUTION_FAILED" });
  }

  async disconnect(): Promise<void> {
    if (!this.current.deviceId) return;
    this.silence();
    try { await this.call("disconnect", {}, this.generation); } finally { this.stop(); }
  }

  publish(): Promise<PlaybackResponse> {
    const state = this.current.state;
    if (!state || !this.current.hasLease || this.leaseDeadline <= this.time.now()) return Promise.reject(new Error("PLAYBACK_LEASE_BLOCKED"));
    return this.request("publish", {
      epoch: state.ownerEpoch, expectedSeq: state.seq, queueRevision: state.queueRevision, snapshot: this.audio.publishSnapshot(),
    });
  }
}
