import * as Application from "expo-application";
import NetInfo from "@react-native-community/netinfo";
import { AppState, Platform } from "react-native";
import pkg from "../../../package.json";
import { getSupabaseClient, onAuthChanged, onPlaybackAuthChanged, sessionInfoSync } from "../auth";
import { base64DecodeUtf8 } from "../../utils/crypto";
import { logPlaybackTransition, recordPlaybackDiag } from "./diagnostics";
import { getPlaybackIdentity, installPlaybackCrypto, newPlaybackUuid, playbackDeviceName, setPlaybackDeviceName, type PlaybackIdentity } from "./identity";
import { PlaybackSyncService, type PlaybackClock } from "./service";
import { SupabasePlaybackTransport, type MobilePlaybackTransport, type PlaybackProcessIdentity } from "./transport";
import type { PlaybackAudioAdapter, PlaybackChannelState, PlaybackCommandReceipt, PlaybackCommandType, PlaybackLocalState, PlaybackResponse, PlaybackSnapshot } from "./types";

export interface PlaybackAuthSession {
  userId: string;
  sessionId: string;
  accessToken: string;
}

export interface PlaybackEnvironment {
  userId(): string | null;
  session(refresh: boolean): Promise<PlaybackAuthSession>;
  identity(): Promise<PlaybackIdentity>;
  saveName(name: string): Promise<PlaybackIdentity>;
  uuid(): string;
  foreground(): boolean;
  onForeground(listener: (foreground: boolean) => void): () => void;
  onProfile(listener: () => void): () => void;
  onToken(listener: (event: string) => void): () => void;
  onNetwork(listener: (available: boolean) => void): () => void;
  transport(identity: PlaybackProcessIdentity): MobilePlaybackTransport;
  platform: string;
  appVersion: string;
}

const clock: PlaybackClock = {
  now: () => performance.now(),
  schedule: (callback, delay) => setTimeout(callback, delay),
  cancel: (timer) => clearTimeout(timer),
};

const signedOut = (): PlaybackLocalState => ({
  phase: "signed-out",
  deviceId: null,
  instanceId: null,
  devices: [],
  state: null,
  hasLease: false,
  error: null,
  lastErrorCode: null,
  lastHeartbeatMs: null,
  channelState: "idle",
  retryAttempt: 0,
});

async function playbackSession(refresh: boolean): Promise<PlaybackAuthSession> {
  const client = getSupabaseClient();
  if (!client) throw new Error("PLAYBACK_AUTH_REQUIRED");
  const result = refresh ? await client.auth.refreshSession() : await client.auth.getSession();
  if (result.error || !result.data.session) throw new Error("PLAYBACK_SESSION_EXPIRED");
  const session = result.data.session;
  const claims: unknown = JSON.parse(base64DecodeUtf8(session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  if (!claims || typeof claims !== "object" || !("session_id" in claims) || typeof claims.session_id !== "string") {
    throw new Error("PLAYBACK_SESSION_EXPIRED");
  }
  return { userId: session.user.id, sessionId: claims.session_id, accessToken: session.access_token };
}

const environment: PlaybackEnvironment = {
  userId: () => { const profile = sessionInfoSync(); return profile.mode === "account" ? profile.userId : null; },
  session: playbackSession,
  identity: getPlaybackIdentity,
  saveName: setPlaybackDeviceName,
  uuid: newPlaybackUuid,
  foreground: () => AppState.currentState === "active",
  onForeground: (listener) => {
    const subscription = AppState.addEventListener("change", (state) => listener(state === "active"));
    return () => subscription.remove();
  },
  onProfile: (listener) => onAuthChanged(listener),
  onToken: (listener) => onPlaybackAuthChanged((event) => listener(event)),
  onNetwork: (listener) => NetInfo.addEventListener((state) => listener(state.isConnected !== false && state.isInternetReachable !== false)),
  transport: (identity) => new SupabasePlaybackTransport(identity),
  platform: Platform.OS,
  appVersion: pkg.version || Application.nativeApplicationVersion || "1.31",
};

const terminal = new Set([
  "PLAYBACK_DEVICE_REVOKED",
  "PLAYBACK_INSTANCE_REPLACED",
  "PLAYBACK_SETUP_REQUIRED",
]);

export class MobilePlaybackCoordinator {
  private service: PlaybackSyncService | null = null;
  private transport: MobilePlaybackTransport | null = null;
  private off: (() => void)[] = [];
  private serviceOff: (() => void) | null = null;
  private receiptOff: (() => void) | null = null;
  private channelOff: (() => void) | null = null;
  private listeners = new Set<(state: PlaybackLocalState) => void>();
  private receiptListeners = new Set<(receipt: PlaybackCommandReceipt) => void>();
  private current = signedOut();
  private running = false;
  private foreground = false;
  private networkAvailable = true;
  private generation = 0;
  private instanceId: string | null = null;
  private sessionKey: string | null = null;
  private blockedSession: string | null = null;
  private blockedError: string | null = null;
  private identity: PlaybackIdentity | null = null;
  private heartbeat: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private authTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private connecting: Promise<void> | null = null;
  private topicTask: Promise<void> | null = null;
  private topic: string | null = null;
  private authenticating = false;
  private pendingTokenRefresh = false;
  private forceSessionRefresh = false;
  private resetServiceOnReconnect = false;
  private lastErrorCode: string | null = null;
  private lastHeartbeatMs: number | null = null;
  private channelState: PlaybackChannelState = "idle";
  private preconnectGate: Promise<void> | null = null;
  private stopTask: Promise<void> | null = null;

  constructor(private readonly audio: PlaybackAudioAdapter, private readonly time = clock, private readonly env = environment) {}

  getState = (): PlaybackLocalState => this.current;
  getService(): PlaybackSyncService | null { return this.service; }
  setPreconnectGate(gate: Promise<void>): void { this.preconnectGate = gate; }

  subscribe = (listener: (state: PlaybackLocalState) => void): (() => void) => {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  };

  onReceipt = (listener: (receipt: PlaybackCommandReceipt) => void): (() => void) => {
    this.receiptListeners.add(listener);
    return () => this.receiptListeners.delete(listener);
  };

  start(): () => void {
    if (this.running) throw new Error("PLAYBACK_COORDINATOR_ALREADY_STARTED");
    installPlaybackCrypto();
    this.running = true;
    this.foreground = this.env.foreground();
    this.off = [
      this.env.onProfile(() => {
        if (this.current.phase === "connected" && this.current.state?.userId === this.env.userId()) return;
        if (this.current.state && this.current.state.userId !== this.env.userId()) {
          this.generation += 1;
          this.service?.stop();
        }
        this.deferConnect();
      }),
      this.env.onToken((event) => {
        if (event === "SIGNED_OUT") {
          this.generation += 1;
          this.forceSessionRefresh = false;
          this.service?.stop();
        }
        if (event === "TOKEN_REFRESHED") {
          this.forceSessionRefresh = false;
          if (this.authenticating || this.connecting) this.pendingTokenRefresh = true;
        }
        if (!this.authenticating) this.deferConnect();
      }),
      this.env.onNetwork((available) => {
        const previous = this.networkAvailable;
        this.networkAvailable = available;
        if (!available) {
          this.generation += 1;
          this.cancel("heartbeat"); this.cancel("retryTimer");
          const cached = this.current;
          this.service?.stop();
          void this.dispose().catch((error: unknown) => this.report(error, "network_lost_dispose"));
          this.lastErrorCode = "PLAYBACK_CONNECTION_FAILED";
          this.emit(
            {
              ...cached,
              phase: "reconnecting",
              hasLease: false,
              error: "PLAYBACK_CONNECTION_FAILED",
              lastErrorCode: "PLAYBACK_CONNECTION_FAILED",
            },
            "network_lost",
          );
        } else if (!previous || this.current.phase === "reconnecting" || this.current.phase === "error") {
          this.retryAttempt = 0;
          this.cancel("retryTimer");
          if (this.current.phase === "reconnecting" || this.current.phase === "error") {
            recordPlaybackDiag({
              reason: "network_regained_resync",
              severity: "info",
              from: this.current.phase,
              to: "connecting",
              channelState: this.channelState,
            });
          }
          this.deferConnect();
        }
      }),
      this.env.onForeground((foreground) => {
        const previous = this.foreground;
        this.foreground = foreground;
        if (foreground) {
          this.retryAttempt = 0;
          this.cancel("retryTimer");
          if (!previous || this.current.phase !== "connected") {
            recordPlaybackDiag({
              reason: "foreground_resync",
              severity: "info",
              from: this.current.phase,
              channelState: this.channelState,
            });
          }
          this.deferConnect();
        } else if (!this.activeInBackground()) {
          void this.suspend().catch((error: unknown) => this.report(error, "background_suspend_error"));
        }
      }),
    ];
    this.deferConnect();
    return () => { void this.stop().catch((error: unknown) => console.error("[Gaan] Playback teardown failed:", error)); };
  }

  retry = async (): Promise<void> => {
    this.cancel("authTimer");
    this.cancel("retryTimer");
    this.retryAttempt = 0;
    if (this.blockedSession === this.sessionKey && this.blockedSession !== null) {
      if (this.blockedError === "PLAYBACK_DEVICE_REVOKED") {
        throw new Error(this.blockedError);
      }
      this.blockedSession = null;
      this.blockedError = null;
      this.instanceId = this.env.uuid();
    }
    if (!this.networkAvailable) {
      const err = new Error("PLAYBACK_CONNECTION_FAILED");
      this.report(err, "manual_retry_offline");
      throw err;
    }
    if (this.lastErrorCode === "PLAYBACK_SESSION_EXPIRED" || this.lastErrorCode === "PLAYBACK_AUTH_REQUIRED") {
      this.forceSessionRefresh = true;
    }
    await this.connect();
    if (this.current.phase !== "connected") {
      throw new Error(this.current.error ?? this.lastErrorCode ?? "PLAYBACK_CONNECTION_FAILED");
    }
  };

  transfer = (deviceId: string): Promise<PlaybackResponse> => this.run(() => this.requireService().transfer(deviceId));
  claim(snapshot?: PlaybackSnapshot): Promise<PlaybackResponse> { return this.run(() => this.requireService().claim(snapshot)); }
  async command(type: PlaybackCommandType, payload: Record<string, unknown> = {}): Promise<PlaybackResponse> {
    try {
      return await this.requireService().command(type, payload);
    } catch (error) {
      const code = messageOf(error);
      if (code === "PLAYBACK_INVALID_PAYLOAD" || code === "PLAYBACK_TRACK_UNAVAILABLE") {
        recordPlaybackDiag({
          reason: "command_rejected_nonfatal",
          severity: "warn",
          errorCode: code,
          detail: { type },
        });
        throw error;
      }
      this.report(error, "command_failed");
      throw error;
    }
  }

  async publish(): Promise<PlaybackResponse> {
    try {
      return await this.requireService().publish();
    } catch (error) {
      const code = messageOf(error);
      if (
        code === "PLAYBACK_STALE_STATE" ||
        code === "PLAYBACK_COMMAND_PENDING" ||
        code === "PLAYBACK_LEASE_BLOCKED" ||
        code === "PLAYBACK_SESSION_CHANGED"
      ) {
        recordPlaybackDiag({ reason: "publish_superseded", severity: "info", errorCode: code });
        return await this.run(() => this.requireService().request("get"));
      }
      this.report(error, "publish_failed");
      throw error;
    }
  }

  async renameDevice(value: string): Promise<void> {
    const name = playbackDeviceName(value);
    if (!this.identity) throw new Error("PLAYBACK_DEVICE_REQUIRED");
    const deviceId = this.identity.deviceId;
    await this.run(() => this.requireService().request("rename", { deviceId, name }));
    this.identity = await this.env.saveName(name);
  }

  async removeFromPlaybackDevices(): Promise<void> {
    if (!this.identity) throw new Error("PLAYBACK_DEVICE_REQUIRED");
    const deviceId = this.identity.deviceId;
    await this.run(() => this.requireService().request("remove", { deviceId }));
    this.blockedSession = this.sessionKey;
    this.blockedError = "PLAYBACK_DEVICE_REVOKED";
    await this.dispose();
    this.emit({ ...signedOut(), phase: "error", error: this.blockedError });
  }

  stop(): Promise<void> {
    if (this.stopTask) return this.stopTask;
    this.stopTask = (async () => {
      this.running = false;
      this.generation += 1;
      this.pendingTokenRefresh = false;
      this.forceSessionRefresh = false;
      this.off.forEach((off) => off()); this.off = [];
      this.cancel("authTimer"); this.cancel("heartbeat"); this.cancel("retryTimer");
      await this.dispose();
      this.lastErrorCode = null;
      this.lastHeartbeatMs = null;
      this.channelState = "idle";
      this.retryAttempt = 0;
      this.emit(signedOut(), "coordinator_stopped");
    })();
    return this.stopTask;
  }

  private requireService(): PlaybackSyncService {
    if (!this.service || this.current.phase !== "connected") throw new Error(this.current.error ?? "PLAYBACK_CONNECTION_FAILED");
    return this.service;
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch (error) { this.report(error, "operation_failed"); throw error; }
  }

  private deferConnect(): void {
    if (!this.running || this.authTimer) return;
    // Auth callbacks run under Supabase's lock; defer all nested Auth operations.
    this.authTimer = this.time.schedule(() => {
      this.authTimer = null;
      void this.connect().catch((error: unknown) => this.report(error, "deferred_connect_failed"));
    }, 0);
  }

  private connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    const task = this.connectNow()
      .then(() => {
        if (this.pendingTokenRefresh && this.running) {
          this.pendingTokenRefresh = false;
          this.deferConnect();
        }
      })
      .catch((error: unknown) => {
        this.pendingTokenRefresh = false;
        this.report(error, "connect_failed");
        throw error;
      });
    this.connecting = task;
    void task.then(() => { if (this.connecting === task) this.connecting = null; },
      () => { if (this.connecting === task) this.connecting = null; });
    return task;
  }

  private async connectNow(): Promise<void> {
    if (!this.running) return;
    const gate = this.preconnectGate;
    this.preconnectGate = null;
    if (gate) await gate.catch(() => undefined);
    if (!this.running) return;
    this.cancel("retryTimer"); this.cancel("heartbeat");
    const userId = this.env.userId();
    if (!userId) {
      await this.dispose();
      this.lastErrorCode = null;
      this.lastHeartbeatMs = null;
      this.retryAttempt = 0;
      this.emit(signedOut(), "signed_out");
      return;
    }
    if (!this.networkAvailable || (!this.foreground && !this.activeInBackground())) return;
    const generation = this.generation;
    this.authenticating = true;
    let auth: PlaybackAuthSession;
    try {
      try {
        auth = await this.env.session(this.forceSessionRefresh);
      } catch (sessionError) {
        if (!this.forceSessionRefresh && messageOf(sessionError) === "PLAYBACK_SESSION_EXPIRED") {
          auth = await this.env.session(true);
        } else {
          throw sessionError;
        }
      }
      this.forceSessionRefresh = false;
    } finally {
      this.authenticating = false;
    }
    if (!this.running || generation !== this.generation || userId !== this.env.userId()) throw new Error("PLAYBACK_SESSION_CHANGED");
    if (!this.foreground && !this.activeInBackground()) return;
    if (auth.userId !== userId) throw new Error("PLAYBACK_SESSION_CHANGED");
    const key = `${auth.userId}:${auth.sessionId}`;
    if (key === this.blockedSession) throw new Error(this.blockedError ?? "PLAYBACK_DEVICE_REVOKED");
    if (key !== this.sessionKey) {
      await this.dispose();
      this.sessionKey = key;
      this.instanceId = this.env.uuid();
      this.blockedSession = null; this.blockedError = null;
    }
    this.identity ??= await this.env.identity();
    if (!this.running || generation !== this.generation || userId !== this.env.userId()) throw new Error("PLAYBACK_SESSION_CHANGED");
    if (!this.instanceId) this.instanceId = this.env.uuid();
    if (this.resetServiceOnReconnect) {
      this.resetServiceOnReconnect = false;
      await this.dispose();
      if (!this.running || generation !== this.generation || userId !== this.env.userId()) throw new Error("PLAYBACK_SESSION_CHANGED");
    }
    if (!this.service || !this.transport) {
      this.transport = this.env.transport({ userId, deviceId: this.identity.deviceId, instanceId: this.instanceId });
      this.channelState = this.transport.getChannelState?.() ?? "idle";
      this.channelOff = this.transport.onChannelState?.((channelState) => {
        this.channelState = channelState;
        this.emit({ ...this.current, channelState });
      }) ?? null;
      this.service = new PlaybackSyncService(this.transport, this.audio, this.time);
      this.serviceOff = this.service.subscribe((state) => this.handleServiceState(state));
      this.receiptOff = this.service.onReceipt((receipt) => { for (const listener of this.receiptListeners) listener(receipt); });
    }
    const service = this.service;
    await this.transport.reauthenticate(auth.accessToken);
    this.topic = null;
    const payload = { name: this.identity.name, type: "mobile", platform: this.env.platform, appVersion: this.env.appVersion };
    if (!service.getState().deviceId) await service.start(this.identity.deviceId, this.instanceId, this.identity.name, this.env.platform, this.env.appVersion);
    else await service.request("register", payload);
    if (!this.running || generation !== this.generation || service !== this.service) throw new Error("PLAYBACK_SESSION_CHANGED");
    await this.syncTopic();
    await service.request("get");
    this.retryAttempt = 0;
    this.scheduleHeartbeat();
  }

  private async syncTopic(): Promise<void> {
    if (this.topicTask) { await this.topicTask; return; }
    const task = (async () => {
      let next = this.service?.getState().state?.topic;
      while (next && this.transport && this.topic !== next) {
        const transport = this.transport;
        await transport.subscribeTopic(next);
        if (transport !== this.transport) return;
        this.topic = next;
        await this.service?.request("get");
        next = this.service?.getState().state?.topic;
      }
    })();
    this.topicTask = task;
    try { await task; }
    finally { if (this.topicTask === task) this.topicTask = null; }
  }

  private scheduleHeartbeat(): void {
    this.cancel("heartbeat");
    if (!this.running) return;
    if (!this.foreground && !this.activeInBackground()) {
      void this.suspend().catch((error: unknown) => this.report(error));
      return;
    }
    this.heartbeat = this.time.schedule(() => {
      this.heartbeat = null;
      const service = this.service;
      if (!service) return;
      void service.request("heartbeat").then(async (response) => {
        this.lastHeartbeatMs = Date.now();
        this.emit({ ...this.current, lastHeartbeatMs: this.lastHeartbeatMs });
        const local = response.devices.find((device) => device.deviceId === this.identity?.deviceId);
        if (local && !local.online) await this.connect();
        else { await this.syncTopic(); this.scheduleHeartbeat(); }
      }).catch((error: unknown) => this.report(error, "heartbeat_failed"));
    }, 5000);
  }

  private activeInBackground(): boolean {
    const local = this.current;
    return local.hasLease && local.state?.playing === true && local.state.activeDeviceId === local.deviceId && local.state.activeInstanceId === local.instanceId;
  }

  private async suspend(): Promise<void> {
    this.generation += 1;
    this.cancel("heartbeat"); this.cancel("retryTimer");
    await this.dispose();
    this.emit(signedOut(), "background_suspend");
  }

  private async dispose(): Promise<void> {
    const service = this.service;
    const transport = this.transport;
    this.service = null; this.transport = null; this.topic = null;
    this.serviceOff?.(); this.serviceOff = null;
    this.receiptOff?.(); this.receiptOff = null;
    this.channelOff?.(); this.channelOff = null;
    if (service?.getState().deviceId) {
      try { await service.disconnect(); }
      catch (error) {
        void service.stop().catch(() => undefined);
        console.warn("[Gaan] Playback disconnect failed:", messageOf(error));
      }
    }
    if (transport) {
      await transport.close();
      this.channelState = transport.getChannelState?.() ?? "closed";
    }
  }

  private handleServiceState(state: PlaybackLocalState): void {
    if (state.phase === "error" || state.phase === "reconnecting") {
      this.cancel("heartbeat");
      const code = state.error ?? this.lastErrorCode ?? "PLAYBACK_CONNECTION_FAILED";
      this.lastErrorCode = code;
      if (code === "PLAYBACK_SESSION_EXPIRED" || code === "PLAYBACK_AUTH_REQUIRED") {
        this.forceSessionRefresh = true;
      }
      if (code === "PLAYBACK_AUDIO_TIMEOUT" || code === "PLAYBACK_AUDIO_FAILED") {
        this.resetServiceOnReconnect = true;
      }
      if (terminal.has(code)) {
        this.blockedSession = this.sessionKey;
        this.blockedError = code;
        this.cancel("retryTimer");
        this.serviceOff?.();
        this.serviceOff = null;
        void this.service?.stop().catch(() => undefined);
        this.emit({ ...signedOut(), phase: "error", error: code, lastErrorCode: code }, "service_state");
        return;
      }
      this.emit(state, "service_state");
      this.scheduleRetry();
      return;
    }
    this.emit(state);
  }

  private emit(state: PlaybackLocalState, reason?: string): void {
    const previousPhase = this.current.phase;
    if (state.error) this.lastErrorCode = state.error;
    const nextChannelState = state.channelState ?? this.transport?.getChannelState?.() ?? this.channelState;
    this.channelState = nextChannelState;
    const next: PlaybackLocalState = {
      ...state,
      lastErrorCode: state.phase === "signed-out" && state.error === null ? state.lastErrorCode ?? null : this.lastErrorCode,
      lastHeartbeatMs: this.lastHeartbeatMs,
      channelState: nextChannelState,
      retryAttempt: this.retryAttempt,
    };
    this.current = next;
    if (next.phase !== previousPhase && (next.phase === "error" || next.phase === "reconnecting")) {
      logPlaybackTransition({
        reason: reason ?? `phase_${next.phase}`,
        from: previousPhase,
        to: next.phase,
        errorCode: next.error ?? next.lastErrorCode,
        channelState: next.channelState,
        attempt: this.retryAttempt,
      });
    }
    for (const listener of this.listeners) listener(next);
    if (next.phase === "reconnecting") this.scheduleRetry();
  }

  private report(error: unknown, reason = "coordinator_error"): void {
    const code = messageOf(error);
    if (!this.running || code === "PLAYBACK_SESSION_CHANGED") return;
    this.cancel("heartbeat");
    this.lastErrorCode = code;
    if (code === "PLAYBACK_SESSION_EXPIRED" || code === "PLAYBACK_AUTH_REQUIRED") {
      this.forceSessionRefresh = true;
    }
    if (code === "PLAYBACK_AUDIO_TIMEOUT" || code === "PLAYBACK_AUDIO_FAILED") {
      this.resetServiceOnReconnect = true;
    }
    this.transport?.invalidate(code);
    if (terminal.has(code)) {
      this.blockedSession = this.sessionKey; this.blockedError = code;
      this.cancel("retryTimer");
      this.serviceOff?.();
      this.serviceOff = null;
      void this.service?.stop().catch(() => undefined);
      this.emit({ ...signedOut(), phase: "error", error: code, lastErrorCode: code }, reason);
      return;
    }
    this.emit(
      {
        ...this.current,
        hasLease: false,
        phase: code === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error",
        error: code,
        lastErrorCode: code,
      },
      reason,
    );
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (!this.running || !this.networkAvailable || this.retryTimer || !this.env.userId() || (!this.foreground && !this.activeInBackground()) || (this.blockedSession === this.sessionKey && this.blockedSession !== null)) return;
    const delay = Math.min(1000 * 2 ** this.retryAttempt, 30000) * (1 + Math.random() * 0.2);
    this.retryAttempt = Math.min(this.retryAttempt + 1, 5);
    this.retryTimer = this.time.schedule(() => {
      this.retryTimer = null;
      void this.connect().catch((error: unknown) => this.report(error, "retry_connect_failed"));
    }, delay);
  }

  private cancel(key: "heartbeat" | "retryTimer" | "authTimer"): void {
    if (this[key]) this.time.cancel(this[key]);
    this[key] = null;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "PLAYBACK_CONNECTION_FAILED";
}
