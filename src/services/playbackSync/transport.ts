import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseClient, sessionInfoSync } from "../auth";
import { playbackError } from "./service";
import type { PlaybackAction, PlaybackEvent, PlaybackRequestTransport } from "./types";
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
}

export class SupabasePlaybackTransport implements MobilePlaybackTransport {
  private channel: RealtimeChannel | null = null;
  private topic: string | null = null;
  private topicTask: Promise<void> | null = null;
  private generation = 0;
  private closed = false;
  private cancelSubscription: (() => void) | null = null;
  private listeners = new Set<(event: PlaybackEvent) => void>();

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
    if (error) throw rpcError(error, status);
    if (action === "queue") return assertQueuePage(data);
    const response = assertResponse(data);
    if (response.state.userId !== this.identity.userId ||
        response.state.topic !== `playback:${this.identity.userId}:${response.state.transportEpoch}`) {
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
  }

  invalidate(error: string): void {
    this.emit({ event: "connection", payload: { phase: error === "PLAYBACK_CONNECTION_FAILED" ? "reconnecting" : "error", error } });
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
        const timer = setTimeout(() => finish(new Error("PLAYBACK_CONNECTION_FAILED")), 10000);
        this.cancelSubscription = () => finish(new Error("PLAYBACK_SESSION_CHANGED"));
        channel.subscribe((status) => {
          if (!current()) return;
          if (status === "SUBSCRIBED") {
            this.topic = topic;
            finish();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            this.topic = null;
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
    this.cancelSubscription?.();
    this.cancelSubscription = null;
    if (channel && client) {
      const result = await client.removeChannel(channel);
      if (result !== "ok") throw new Error("PLAYBACK_CHANNEL_CLOSE_FAILED");
    }
  }

  private emitError(error: string): void {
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
  if (status === 0 || /fetch|network/i.test(error.message)) return new Error("PLAYBACK_CONNECTION_FAILED");
  return new Error(`PLAYBACK_RPC_FAILED: ${error.message.slice(0, 240)}`);
}
