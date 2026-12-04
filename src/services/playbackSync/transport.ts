import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient, sessionInfoSync } from "../auth";
import { recordPlaybackDiag } from "./diagnostics";
import { playbackError } from "./service";
import type { PlaybackAction, PlaybackChannelState, PlaybackEvent, PlaybackRequestTransport } from "./types";
import { assertQueuePage, assertResponse, validReceipt, validState } from "./validation";

export interface PlaybackProcessIdentity {
  deviceId: string;
  instanceId: string;
  userId: string;
}

export interface MobilePlaybackTransport extends PlaybackRequestTransport {
  subscribeTopic(topic: string): Promise<void>;
  reauthenticate(accessToken: string): Promise<void>;
  invalidate(error: string): void;
  close(): Promise<void>;
  getChannelState?(): PlaybackChannelState;
  onChannelState?(listener: (state: PlaybackChannelState) => void): () => void;
}

export class SupabasePlaybackTransport implements MobilePlaybackTransport {
  private channel: RealtimeChannel | null = null;
  private topic: string | null = null;
  private topicTask: Promise<void> | null = null;
  private generation = 0;
  private closed = false;
  private cancelSubscription: (() => void) | null = null;
  private listeners = new Set<(event: PlaybackEvent) => void>();

  private channelStateValue: PlaybackChannelState = "idle";
  private channelStateListeners = new Set<(state: PlaybackChannelState) => void>();

  constructor(
    private readonly identity: PlaybackProcessIdentity,
    private readonly clientProvider: () => SupabaseClient | null = getSupabaseClient,
    private readonly userProvider: () => string | null = () => {
      const profile = sessionInfoSync();
      return profile.mode === "account" ? profile.userId : null;
    },
  ) {}

  onEvent(listener: (event: PlaybackEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getChannelState(): PlaybackChannelState {
    return this.channelStateValue;
  }

  onChannelState(listener: (state: PlaybackChannelState) => void): () => void {
    this.channelStateListeners.add(listener);
    return () => this.channelStateListeners.delete(listener);
  }

  private setChannelState(next: PlaybackChannelState): void {
    if (this.channelStateValue === next) return;
    this.channelStateValue = next;
    for (const listener of this.channelStateListeners) listener(next);
  }

  async request(action: PlaybackAction, payload: Record<string, unknown>, requestId: string): Promise<unknown> {
    const client = this.requireClient();
    const generation = this.generation;
    const { deviceId, instanceId } = this.identity;
    const envelope = {
      p_device_id: deviceId,
      p_instance_id: instanceId,
      p_action: action,
      p_payload: action === "register" ? { ...payload, type: "mobile" } : payload,
      p_request_id: requestId,
    };
    let result = await client.rpc("playback_request", envelope);
    if (result.status === 401) {
      this.requireClient();
      const refresh = await client.auth.refreshSession();
      this.requireClient();
      if (refresh.error || !refresh.data.session || refresh.data.session.user.id !== this.identity.userId) {
        throw new Error("PLAYBACK_SESSION_EXPIRED");
      }
      await client.realtime.setAuth(refresh.data.session.access_token);
      this.requireClient();
      result = await client.rpc("playback_request", envelope);
    }
    const { data, error, status } = result;
    this.requireClient();
    if (generation !== this.generation) throw new Error("PLAYBACK_SESSION_CHANGED");
    if (error) {
      const mapped = rpcError(error, status);
      recordPlaybackDiag({
        reason: "rpc_error",
        severity: "warn",
        errorCode: mapped.message,
        channelState: this.channelStateValue,
        detail: { action, status: status ?? -1 },
      });
      throw mapped;
    }
    if (action === "queue") return assertQueuePage(data);
    // Postgres evaluates `d.device_id = s.active_device_id` as SQL NULL when no device is active yet.
    if (data && typeof data === "object" && !Array.isArray(data)) {
      const rec = data as Record<string, unknown>;
      if (Array.isArray(rec.devices)) {
        for (const item of rec.devices) {
          if (item && typeof item === "object" && (item as Record<string, unknown>).active === null) {
            (item as Record<string, unknown>).active = false;
          }
        }
      }
    }
    let response;
    try {
      response = assertResponse(data);
    } catch (err) {
      const rec = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      const diag: string[] = [];
      if (rec) {
        const st = rec.state && typeof rec.state === "object" ? (rec.state as Record<string, unknown>) : null;
        if (!validState(st)) {
          const badState = st
            ? Object.entries(st)
                .filter(([, val]) => val === undefined)
                .map(([k]) => `${k}:undef`)
            : ["not-obj"];
          diag.push(
            `validState=false(${badState.join(",")};track=${st?.track === null ? "null" : typeof st?.track};qp=${Array.isArray(st?.queuePreview) ? st.queuePreview.length : typeof st?.queuePreview})`
          );
        }
        if (rec.command !== undefined && !validReceipt(rec.command)) {
          diag.push(`validCommand=false(${rec.command === null ? "null" : typeof rec.command})`);
        }
        if (Array.isArray(rec.devices)) {
          const devSummary = rec.devices.map((d) => {
            if (!d || typeof d !== "object") return typeof d;
            const o = d as Record<string, unknown>;
            return `{type=${String(o.type)},plat=${typeof o.platform}:${String(o.platform ?? "").length},ver=${typeof o.appVersion}:${String(o.appVersion ?? "").length},nameLen=${String(o.name ?? "").length},vol=${typeof o.volume},seen=${typeof o.lastSeenMs},on=${typeof o.online},act=${typeof o.active}}`;
          });
          diag.push(`devices=${rec.devices.length}:${devSummary.join("|")}`);
        } else {
          diag.push(`devices=${typeof rec.devices}`);
        }
        if (Array.isArray(rec.commands)) {
          const badCmds = rec.commands.filter((c) => !validReceipt(c)).length;
          if (badCmds > 0) diag.push(`badCmds=${badCmds}/${rec.commands.length}`);
        } else {
          diag.push(`commands=${typeof rec.commands}`);
        }
        diag.push(`serverMs=${typeof rec.serverMs}:${String(rec.serverMs)}`);
      }
      if (__DEV__) {
        console.warn(
          `[Gaan] playback_request(${action}) invalid response shape:`,
          rec ? `keys=${Object.keys(rec).join(",")} ${diag.join(" ")}` : typeof data
        );
      }
      recordPlaybackDiag({
        reason: "invalid_rpc_response",
        severity: "error",
        errorCode: "PLAYBACK_INVALID_RESPONSE",
        channelState: this.channelStateValue,
        detail: { action },
      });
      throw err;
    }
    if (response.state.userId !== this.identity.userId ||
        response.state.topic !== `playback:${this.identity.userId}:${response.state.transportEpoch}`) {
      recordPlaybackDiag({
        reason: "invalid_rpc_topic_or_user",
        severity: "error",
        errorCode: "PLAYBACK_INVALID_RESPONSE",
        channelState: this.channelStateValue,
        detail: { action },
      });
      throw new Error("PLAYBACK_INVALID_RESPONSE");
    }
    return response;
  }

  async subscribeTopic(topic: string): Promise<void> {
    if (!topic.startsWith(`playback:${this.identity.userId}:`) ||
        !/^playback:[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(topic)) throw new Error("PLAYBACK_INVALID_RESPONSE");
    if (this.topicTask) await this.topicTask;
    const client = this.requireClient();
    if (this.topic === topic && this.channel) return;
    const task = this.subscribe(client, topic);
    this.topicTask = task;
    try { await task; }
    finally { if (this.topicTask === task) this.topicTask = null; }
  }

  async reauthenticate(accessToken: string): Promise<void> {
    const client = this.requireClient();
    await client.realtime.setAuth(accessToken);
    this.requireClient();
    await this.leaveChannel(client);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.generation += 1;
    this.listeners.clear();
    await this.leaveChannel(this.clientProvider());
    this.setChannelState("closed");
    this.channelStateListeners.clear();
  }

  invalidate(error: string): void {
    const phase = error === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error";
    recordPlaybackDiag({
      reason: "transport_invalidated",
      severity: phase === "error" ? "error" : "warn",
      to: phase,
      errorCode: error,
      channelState: this.channelStateValue,
    });
    this.emit({ event: "connection", payload: { phase, error } });
  }

  private requireClient(): SupabaseClient {
    if (this.closed || this.userProvider() !== this.identity.userId) throw new Error("PLAYBACK_SESSION_CHANGED");
    const client = this.clientProvider();
    if (!client) throw new Error("PLAYBACK_AUTH_REQUIRED");
    return client;
  }

  private async subscribe(client: SupabaseClient, topic: string): Promise<void> {
    await this.leaveChannel(client);
    this.requireClient();
    const channel = client.channel(topic, { config: { private: true } });
    this.channel = channel;
    const current = (): boolean => !this.closed && this.channel === channel && this.userProvider() === this.identity.userId;
    channel.on("broadcast", { event: "state" }, (message) => {
      if (!current()) return;
      if (!validState(message.payload) || message.payload.userId !== this.identity.userId || message.payload.topic !== topic) {
        this.emitError("PLAYBACK_INVALID_RESPONSE");
      } else this.emit({ event: "state", payload: message.payload });
    });
    channel.on("broadcast", { event: "command" }, (message) => {
      if (!current()) return;
      if (!validReceipt(message.payload)) this.emitError("PLAYBACK_INVALID_RESPONSE");
      else this.emit({ event: "command", payload: message.payload });
    });

    try {
      this.setChannelState("subscribing");
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.cancelSubscription = null;
          if (error) reject(error);
          else resolve();
        };
        const timer = setTimeout(() => {
          this.setChannelState("timed_out");
          recordPlaybackDiag({
            reason: "realtime_subscribe_timeout",
            severity: "warn",
            to: "reconnecting",
            errorCode: "PLAYBACK_CONNECTION_FAILED",
            channelState: "timed_out",
          });
          finish(new Error("PLAYBACK_CONNECTION_FAILED"));
        }, 10000);
        this.cancelSubscription = () => finish(new Error("PLAYBACK_SESSION_CHANGED"));
        channel.subscribe((status) => {
          if (!current()) return;
          if (status === "SUBSCRIBED") {
            this.topic = topic;
            this.setChannelState("subscribed");
            finish();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            const mappedState: PlaybackChannelState =
              status === "CHANNEL_ERROR" ? "error" : status === "TIMED_OUT" ? "timed_out" : "closed";
            this.topic = null;
            this.setChannelState(mappedState);
            recordPlaybackDiag({
              reason: `realtime_channel_${mappedState}`,
              severity: "warn",
              to: "reconnecting",
              errorCode: "PLAYBACK_CONNECTION_FAILED",
              channelState: mappedState,
            });
            this.emit({ event: "connection", payload: { phase: "reconnecting", error: "PLAYBACK_CONNECTION_FAILED" } });
            finish(new Error("PLAYBACK_CONNECTION_FAILED"));
          }
        });
      });
    } catch (error) {
      if (this.channel === channel) await this.leaveChannel(client);
      throw error;
    }
  }

  private async leaveChannel(client: SupabaseClient | null): Promise<void> {
    const channel = this.channel;
    this.channel = null;
    this.topic = null;
    if (!this.closed && this.channelStateValue === "subscribed") {
      this.setChannelState("idle");
    } else if (!this.closed && this.channelStateValue === "subscribing") {
      this.setChannelState("idle");
    }
    this.cancelSubscription?.();
    this.cancelSubscription = null;
    if (channel && client) {
      try {
        const result = await client.removeChannel(channel);
        if (result !== "ok") {
          recordPlaybackDiag({
            reason: "channel_close_non_ok",
            severity: "warn",
            channelState: this.channelStateValue,
            detail: { result: String(result) },
          });
        }
      } catch (err) {
        recordPlaybackDiag({
          reason: "channel_close_error",
          severity: "warn",
          channelState: this.channelStateValue,
          detail: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    }
  }

  private emitError(error: string): void {
    recordPlaybackDiag({
      reason: "realtime_payload_error",
      severity: "error",
      to: "error",
      errorCode: error,
      channelState: this.channelStateValue,
    });
    this.emit({ event: "connection", payload: { phase: "error", error } });
  }

  private emit(event: PlaybackEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

function rpcError(error: { message: string; code?: string }, status: number): Error {
  if (/PLAYBACK_[A-Z0-9_]+/.test(error.message)) return new Error(playbackError(new Error(error.message)));
  if (status === 401) return new Error("PLAYBACK_SESSION_EXPIRED");
  if (error.code === "PGRST202" || error.code === "42883") return new Error("PLAYBACK_SETUP_REQUIRED");
  if (
    status === 0 ||
    status === 408 ||
    status === 429 ||
    status >= 500 ||
    /fetch|network|timeout|timed out|abort/i.test(error.message)
  ) {
    return new Error("PLAYBACK_CONNECTION_FAILED");
  }
  return new Error(`PLAYBACK_RPC_FAILED: ${error.message.slice(0, 240)}`);
}
