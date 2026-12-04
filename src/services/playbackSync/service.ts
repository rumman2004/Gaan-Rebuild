import { recordPlaybackDiag } from "./diagnostics";
import { isNewerSequence, positionAt } from "./math";
import { PLAYBACK_AUDIO_STOP_TIMEOUT_MS } from "./types";
import type {
  PlaybackAction, PlaybackAudioAdapter, PlaybackCommandReceipt, PlaybackEvent, PlaybackLocalState,
  PlaybackRequestTransport, PlaybackResponse, PlaybackSnapshot, PlaybackState,
} from "./types";
import { assertQueuePage, assertResponse } from "./validation";

export function playbackError(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error &&
      typeof error.code === "string" && /^PLAYBACK_[A-Z0-9_]+$/.test(error.code)) return error.code;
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
  private silenceTask: Promise<void> | null = null;
  private audioFence = 0;
  private stopFailed = false;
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

  private silence(): Promise<void> {
    this.audioFence += 1;
    if (this.leaseTimer) this.time.cancel(this.leaseTimer);
    if (this.renewTimer) this.time.cancel(this.renewTimer);
    this.leaseTimer = this.renewTimer = null;
    this.leaseDeadline = 0;
    this.emit({ hasLease: false });
    if (this.silenceTask) return this.silenceTask;
    let timer: ReturnType<typeof setTimeout>;
    const task = new Promise<void>((resolve, reject) => {
      timer = this.time.schedule(() => reject(Object.assign(new Error("PLAYBACK_AUDIO_TIMEOUT"), {
        code: "PLAYBACK_AUDIO_TIMEOUT",
      })), PLAYBACK_AUDIO_STOP_TIMEOUT_MS);
      const failed = (error: unknown): void => reject(playbackError(error) === "PLAYBACK_CONNECTION_FAILED"
        ? Object.assign(new Error("PLAYBACK_AUDIO_FAILED", { cause: error }), { code: "PLAYBACK_AUDIO_FAILED" }) : error);
      try { this.audio.silence().then(resolve, failed); } catch (error) { failed(error); }
    });
    this.silenceTask = task;
    void task.then(() => {
      this.time.cancel(timer);
      this.stopFailed = false;
      if (this.silenceTask === task) this.silenceTask = null;
    }, () => {
      this.time.cancel(timer);
      this.stopFailed = true;
      // Retain the rejected barrier: late native completion cannot restore ownership.
    });
    return task;
  }

  private async fail(error: unknown, generation: number): Promise<void> {
    if (generation !== this.generation) return;
    let code = playbackError(error);
    recordPlaybackDiag({
      reason: "service_failure",
      severity: code === "PLAYBACK_CONNECTION_FAILED" ? "warn" : "error",
      from: this.current.phase,
      to: code === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error",
      errorCode: code,
    });
    try { await this.silence(); } catch (stopError) { code = playbackError(stopError); }
    if (generation !== this.generation) return;
    this.emit({
      phase: code === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error",
      error: code,
      lastErrorCode: code,
    });
  }

  async start(deviceId: string, instanceId: string, name: string, platform: string, appVersion: string): Promise<void> {
    const stopped = this.stop();
    const generation = this.generation;
    await stopped;
    if (generation !== this.generation) throw new Error("PLAYBACK_SESSION_CHANGED");
    this.emit({ phase: "connecting", deviceId, instanceId });
    this.eventOff = this.transport.onEvent((event) => this.onEvent(event, generation));
    await this.request("register", { name, type: "desktop", platform, appVersion });
  }

  async stop(): Promise<void> {
    this.generation += 1;
    this.eventOff?.();
    this.eventOff = null;
    const stopped = this.silence();
    this.queueCache = null;
    this.applied.clear();
    this.refreshTask = null;
    this.applying = Promise.resolve();
    this.serverClock = { serverMs: 0, receivedAt: 0, roundTrip: Infinity };
    this.emit({ phase: "signed-out", deviceId: null, instanceId: null, devices: [], state: null, error: null });
    try { await stopped; } catch (error) {
      this.emit({ phase: "error", error: playbackError(error) });
      throw error;
    }
  }

  private async call(action: PlaybackAction, payload: Record<string, unknown>, generation: number, reportReceipts = true): Promise<PlaybackResponse> {
    if (action === "lease" && this.silenceTask) await this.silenceTask;
    this.valid(generation);
    const fence = this.audioFence;
    const sentAt = this.time.now();
    const raw = await this.transport.request(action, payload, globalThis.crypto.randomUUID());
    this.valid(generation);
    const response = assertResponse(raw);
    if (reportReceipts) for (const receipt of [...response.commands, ...(response.command ? [response.command] : [])]) this.emitReceipt(receipt);
    const receivedAt = this.time.now();
    const roundTrip = receivedAt - sentAt;
    if (roundTrip < this.serverClock.roundTrip) this.serverClock = { serverMs: response.serverMs + roundTrip / 2, receivedAt, roundTrip };
    if (action === "lease") {
      if (fence !== this.audioFence) throw new Error("PLAYBACK_LEASE_EXPIRED");
      const state = response.state;
      if (!this.isLocal(state) || state.leaseUntilMs === null || state.ownerEpoch !== this.current.state?.ownerEpoch ||
          (this.current.state && isNewerSequence(this.current.state, state))) throw new Error("PLAYBACK_STALE_STATE");
      // Start at send time: charge the entire round trip and a safety margin.
      const deadline = sentAt + state.leaseUntilMs - response.serverMs - PLAYBACK_AUDIO_STOP_TIMEOUT_MS;
      if (deadline <= receivedAt) throw new Error("PLAYBACK_LEASE_EXPIRED");
      if (this.leaseTimer) this.time.cancel(this.leaseTimer);
      this.leaseDeadline = deadline;
      this.leaseTimer = this.time.schedule(() => {
        void this.fail(new Error("PLAYBACK_LEASE_EXPIRED"), generation);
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
      const response = await this.call(action, payload, generation, false);
      await this.enqueue(response, generation);
      for (const receipt of [...response.commands, ...(response.command ? [response.command] : [])]) this.emitReceipt(receipt);
      return response;
    } catch (error) {
      const code = playbackError(error);
      const nonFatalForPublish =
        action === "publish" &&
        (code === "PLAYBACK_STALE_STATE" || code === "PLAYBACK_COMMAND_PENDING" || code === "PLAYBACK_LEASE_BLOCKED");
      const nonFatalForBadTrack =
        action === "command" && (code === "PLAYBACK_INVALID_PAYLOAD" || code === "PLAYBACK_TRACK_UNAVAILABLE");
      if (code !== "PLAYBACK_LEASE_BLOCKED" && !nonFatalForPublish && !nonFatalForBadTrack) {
        await this.fail(error, generation);
      }
      throw error;
    }
  }

  async claim(snapshot = this.audio.snapshot()): Promise<PlaybackResponse> {
    const generation = this.generation;
    try { await this.silence(); } catch (error) { await this.fail(error, generation); throw error; }
    this.valid(generation);
    this.queueCache = null;
    return this.request("claim", { snapshot });
  }

  transfer(deviceId: string): Promise<PlaybackResponse> { return this.request("transfer", { deviceId }); }

  command(type: string, payload: Record<string, unknown> = {}): Promise<PlaybackResponse> {
    if (!this.current.state?.activeDeviceId) return Promise.reject(new Error("PLAYBACK_NO_ACTIVE_DEVICE"));
    return this.request("command", { type, ...payload });
  }

  private isLocal(state: PlaybackState): boolean {
    return !this.stopFailed && state.activeDeviceId === this.current.deviceId && state.activeInstanceId === this.current.instanceId;
  }

  private onEvent(event: PlaybackEvent, generation: number): void {
    if (generation !== this.generation) return;
    if (event.event === "command" && !(event.payload.action === "transfer" && event.payload.status !== "pending" &&
        this.current.state && this.isLocal(this.current.state) && event.payload.targetDeviceId !== this.current.deviceId)) {
      this.emitReceipt(event.payload);
    }
    if (event.event === "connection" && event.payload.phase !== "connected") {
      this.emit({
        phase: event.payload.phase,
        error: event.payload.error,
        lastErrorCode: event.payload.error ?? this.current.lastErrorCode ?? null,
      });
      void this.fail(new Error(event.payload.error ?? "PLAYBACK_CONNECTION_FAILED"), generation);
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
    try {
      if (lostOwner) {
        this.emit({ state: response.state, devices: response.devices });
        await this.silence();
        this.valid(generation);
        try {
          const stopped = await this.call("stop_ack", { epoch: previous.ownerEpoch }, generation);
          if (!isNewerSequence(response.state, stopped.state)) response = stopped;
        } catch (error) {
          if (playbackError(error) !== "PLAYBACK_NOT_OWNER") throw error;
        }
      }
      let state = response.state;
      this.emit({ state, devices: response.devices, phase: "connected", error: null });
      if (!this.isLocal(state) && !lostOwner) await this.silence();
      else if (this.silenceTask) await this.silenceTask;
      this.valid(generation);
      if (this.isLocal(state) && this.leaseDeadline <= this.time.now()) {
        try {
          response = await this.call("lease", { epoch: state.ownerEpoch }, generation);
          state = response.state;
          this.emit({ state, devices: response.devices });
        } catch (error) {
          if (playbackError(error) !== "PLAYBACK_LEASE_BLOCKED") throw error;
          await this.silence();
        }
      }
      const snapshot = await this.snapshotFor(state, generation);
      this.valid(generation);
      const applied = await this.audio.applyState(state, this.current.hasLease && this.isLocal(state), snapshot);
      if (this.silenceTask) await this.silenceTask;
      this.valid(generation);
      if (applied === false || !this.current.hasLease) return;
      const receipts = response.command ? [...response.commands, response.command] : response.commands;
      for (const receipt of receipts) {
        if (!this.targetsCurrent(receipt) || this.applied.has(receipt.commandId)) continue;
        try {
          await this.ack(receipt, "applied", generation);
          this.applied.add(receipt.commandId);
          if (this.applied.size > 200) this.applied.delete(this.applied.values().next().value ?? "");
        } catch (ackError) {
          const ackCode = playbackError(ackError);
          if (ackCode === "PLAYBACK_STALE_STATE" || ackCode === "PLAYBACK_COMMAND_NOT_FOUND") {
            recordPlaybackDiag({
              reason: "ack_superseded",
              severity: "info",
              errorCode: ackCode,
              detail: { commandId: receipt.commandId, action: receipt.type },
            });
            break;
          }
          throw ackError;
        }
      }
    } catch (error) {
      let failure = error;
      try { await this.silence(); } catch (stopError) { failure = stopError; }
      this.valid(generation);
      const reported = new Set<string>();
      for (const receipt of [...response.commands, ...(response.command ? [response.command] : [])]) {
        if (receipt.status !== "pending" || reported.has(receipt.commandId)) continue;
        reported.add(receipt.commandId);
        if (this.targetsCurrent(receipt)) {
          try {
            await this.ack(receipt, "failed", generation, playbackError(failure));
          } catch (ackError) {
            const ackCode = playbackError(ackError);
            if (ackCode !== "PLAYBACK_STALE_STATE" && ackCode !== "PLAYBACK_COMMAND_NOT_FOUND") {
              throw ackError;
            }
          }
        } else {
          // Only the target may persist an ack. Report this device's stop failure locally.
          this.emitReceipt({ ...receipt, status: "failed", errorCode: playbackError(failure), acknowledgedMs: null });
        }
      }
      throw failure;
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
    const generation = this.generation;
    try {
      await this.silence();
      await this.call("disconnect", {}, generation);
    } finally { await this.stop(); }
  }

  publish(): Promise<PlaybackResponse> {
    const state = this.current.state;
    if (!state || !this.current.hasLease || this.leaseDeadline <= this.time.now()) return Promise.reject(new Error("PLAYBACK_LEASE_BLOCKED"));
    return this.request("publish", {
      epoch: state.ownerEpoch, expectedSeq: state.seq, queueRevision: state.queueRevision, snapshot: this.audio.publishSnapshot(),
    });
  }
}
