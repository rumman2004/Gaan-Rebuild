import type { Track } from "../../types";
import { sessionInfoSync } from "../auth";
import { getMeasuredPositionSec, silenceAudio, syncPlaybackAudio } from "../audio";
import { usePlayer } from "../../store/player";
import { isPlaybackBackendUnavailable, resetPlaybackStore, usePlayback } from "../../store/playback";
import { inRoom } from "../../store/room";
import { useSettings } from "../../store/settings";
import { useUI } from "../../store/ui";
import { playbackAudioAllowed, setPlaybackAudioAllowed, setPlaybackResumeValidator } from "./audioGate";
import { clearNativePlaybackLease, setNativePlaybackLease, setNativePlaybackLeaseRequired, subscribeAudioEvent } from "../audioBridge";
import { getPlaybackIdentity, playbackDeviceName } from "./identity";
import { recordPlaybackDiag } from "./diagnostics";
import {
  isPlaybackInternal,
  setPlaybackIntentHandler,
  withPlaybackInternal,
  type PlaybackIntent,
} from "./intent";
import { MobilePlaybackCoordinator } from "./lifecycle";
import { PlaybackSyncService, playbackError } from "./service";
import type {
  PlaybackAudioAdapter,
  PlaybackCommandReceipt,
  PlaybackLocalState,
  PlaybackSnapshot,
  PlaybackState,
} from "./types";

let coordinator: MobilePlaybackCoordinator | null = null;
let stopSubscription: ((stopInstance?: boolean) => void) | null = null;
let coordinatorTeardown: Promise<void> = Promise.resolve();
let routingInstalled = false;
let publishTimer: ReturnType<typeof setTimeout> | null = null;
let leaseSyncChain: Promise<void> = Promise.resolve();
const receiptListeners = new Set<(receipt: PlaybackCommandReceipt) => void>();

export function onPlaybackReceipt(listener: (receipt: PlaybackCommandReceipt) => void): () => void {
  receiptListeners.add(listener);
  return () => receiptListeners.delete(listener);
}

const CTRL_CHARS_RE = /[\u0000-\u001f\u007f]/g;

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(CTRL_CHARS_RE, " ").slice(0, max);
}

function safePlayingFrom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(CTRL_CHARS_RE, "").trim().slice(0, 200);
  return trimmed && /^[A-Za-z0-9_:-]+$/.test(trimmed) ? trimmed : null;
}

function wireTrack(track: Track): Track {
  const { id, title, artist, duration, album, albumId, artistId, explicit, episode } = track;
  const cleanTitle = cleanText(title, 300) || cleanText(id, 100) || "Untitled";
  const cleanArtist = cleanText(artist, 300);
  const safeDuration =
    typeof duration === "number" && Number.isFinite(duration) ? Math.max(0, Math.min(86400, duration)) : 0;
  const safeThumb =
    typeof track.thumb === "string" && /^https:\/\/[^/\s]+/.test(track.thumb)
      ? cleanText(track.thumb, 2048)
      : "";
  const safeArtistImage =
    typeof track.artistImage === "string" && /^https:\/\/[^/\s]+/.test(track.artistImage)
      ? cleanText(track.artistImage, 2048)
      : undefined;
  return {
    id,
    title: cleanTitle,
    artist: cleanArtist,
    duration: safeDuration,
    thumb: safeThumb,
    ...(typeof album === "string" ? { album: cleanText(album, 300) } : {}),
    ...(typeof albumId === "string" ? { albumId: cleanText(albumId, 300) } : {}),
    ...(typeof artistId === "string" ? { artistId: cleanText(artistId, 300) } : {}),
    ...(typeof explicit === "boolean" ? { explicit } : {}),
    ...(typeof episode === "boolean" ? { episode } : {}),
    ...(safeArtistImage !== undefined ? { artistImage: safeArtistImage } : {}),
    ...(id.startsWith("local:")
      ? { originDeviceId: track.originDeviceId ?? usePlayback.getState().deviceId ?? undefined }
      : {}),
  };
}

function snapshot(): PlaybackSnapshot {
  const state = usePlayer.getState();
  return {
    queue: state.queue.map(wireTrack),
    index: state.queue.length ? state.index : 0,
    positionMs: Math.round(Math.max(0, getMeasuredPositionSec()) * 1000),
    playing: state.playing && state.queue.length > 0,
    volume: state.volume,
    muted: state.muted,
    shuffle: state.shuffle,
    repeat: state.repeat,
    playbackRate: inRoom() ? 1 : useSettings.getState().playbackSpeed,
    autoplayCount: Math.max(0, Math.min(state.autoplayCount, state.queue.length - state.index - 1)),
    unshuffled: state.unshuffled,
    playingFrom: safePlayingFrom(state.playingFrom),
  };
}

function waitForAudio(): Promise<void> {
  const initial = usePlayer.getState();
  if (initial.error) return Promise.reject(new Error("PLAYBACK_AUDIO_FAILED"));
  if (!playbackAudioAllowed()) return Promise.reject(new Error("PLAYBACK_LEASE_EXPIRED"));
  if (!initial.buffering) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      const latest = usePlayer.getState();
      if (latest.error) {
        reject(new Error("PLAYBACK_AUDIO_FAILED"));
        return;
      }
      if (!playbackAudioAllowed()) {
        reject(new Error("PLAYBACK_LEASE_EXPIRED"));
        return;
      }
      recordPlaybackDiag({
        reason: "audio_buffer_wait_elapsed",
        severity: "warn",
        detail: { trackId: latest.queue[latest.index]?.id ?? null, playing: latest.playing },
      });
      latest._setBuffering(false);
      resolve();
    }, 20000);
    const off = usePlayer.subscribe((state) => {
      if (!state.error && state.buffering && playbackAudioAllowed()) return;
      clearTimeout(timer);
      off();
      if (state.error) reject(new Error("PLAYBACK_AUDIO_FAILED"));
      else if (!playbackAudioAllowed()) reject(new Error("PLAYBACK_LEASE_EXPIRED"));
      else resolve();
    });
  });
}

async function applyState(
  _state: PlaybackState,
  audible: boolean,
  desired: PlaybackSnapshot
): Promise<void | false> {
  if (inRoom()) {
    setPlaybackAudioAllowed(audible);
    if (!audible) {
      void silenceAudio().catch((error: unknown) => {
        recordPlaybackDiag({
          reason: "room_silence_failed",
          severity: "warn",
          errorCode: playbackError(error),
        });
      });
    }
    return false;
  }
  const wasAudible = playbackAudioAllowed();
  setPlaybackAudioAllowed(audible);
  const current = usePlayer.getState();
  if (audible && !wasAudible && current.playing) {
    withPlaybackInternal(() => usePlayer.setState({ playing: false }));
  }
  const sameTrack =
    current.queue[current.index]?.id === desired.queue[desired.index]?.id &&
    current.index === desired.index;
  withPlaybackInternal(() =>
    usePlayer.setState({
      queue: desired.queue,
      index: desired.index,
      playing: desired.playing,
      position: desired.positionMs / 1000,
      volume: desired.volume,
      muted: desired.muted,
      shuffle: desired.shuffle,
      repeat: desired.repeat,
      autoplayCount: desired.autoplayCount ?? 0,
      unshuffled: desired.unshuffled ?? null,
      playingFrom: desired.playingFrom ?? null,
      awaitingAutoplay: false,
      error: null,
      blendInto: null,
      buffering: audible ? current.buffering : false,
      duration: desired.queue[desired.index]?.duration || (sameTrack ? current.duration : 0),
      seekNonce:
        current.seekNonce +
        (!sameTrack || Math.abs(current.position * 1000 - desired.positionMs) > 1200 ? 1 : 0),
    })
  );
  if (audible) {
    if (useSettings.getState().playbackSpeed !== desired.playbackRate) {
      useSettings.setState({ playbackSpeed: desired.playbackRate });
    }
    const baseState = coordinator?.getState() ?? usePlayback.getState();
    await syncNativePlaybackLease({ ...baseState, state: _state, hasLease: true });
    await syncPlaybackAudio(desired.queue[desired.index] ?? null, desired.playing);
    if (desired.playing) await waitForAudio();
  }
}

export function createPlaybackAudioAdapter(): PlaybackAudioAdapter {
  return {
    snapshot,
    applyState,
    silence: async () => {
      setPlaybackAudioAllowed(false);
      await silenceAudio();
    },
    publishSnapshot: snapshot,
  };
}

function showError(error: unknown): void {
  const code = playbackError(error);
  const readable = code.replace(/^PLAYBACK_/, "").replaceAll("_", " ").toLowerCase();
  const formatted = readable.charAt(0).toUpperCase() + readable.slice(1);
  useUI.getState().toast(formatted, "error");
}

function applyIntent(intent: PlaybackIntent): void {
  const player = usePlayer.getState();
  withPlaybackInternal(() => {
    switch (intent.type) {
      case "play_queue":
        player.playQueue(intent.queue, intent.index, intent.playingFrom ?? undefined);
        break;
      case "play_track":
        player.playTrack(intent.track);
        break;
      case "play":
      case "resume":
        player.setPlaying(true);
        break;
      case "pause":
        player.setPlaying(false);
        break;
      case "next":
        player.next(true);
        break;
      case "previous":
        player.prev();
        break;
      case "seek":
        player.seek(intent.positionMs / 1000);
        break;
      case "volume":
        player.setVolume(intent.value);
        break;
      case "volume_up":
        player.setVolume(player.volume + (intent.step ?? 0.05));
        break;
      case "volume_down":
        player.setVolume(player.volume - (intent.step ?? 0.05));
        break;
      case "mute":
        usePlayer.setState({ muted: intent.value });
        break;
      case "shuffle":
        if (player.shuffle !== intent.value) player.toggleShuffle();
        break;
      case "repeat":
        usePlayer.setState({ repeat: intent.value });
        break;
      case "queue_add":
        player.addToQueue(intent.tracks, intent.next);
        break;
      case "queue_move":
        player.moveUpcoming(intent.from, intent.to);
        break;
      case "queue_remove":
        player.removeAt(intent.index);
        break;
      case "queue_clear":
        player.clearUpcoming();
        break;
    }
  });
}

async function send(intent: PlaybackIntent): Promise<void> {
  if (publishTimer) {
    clearTimeout(publishTimer);
    publishTimer = null;
  }
  const activeCoordinator = coordinator;
  if (!activeCoordinator || inRoom()) return;
  const playback = activeCoordinator.getState();
  if (playback.phase !== "connected") {
    throw new Error(playback.error ?? "PLAYBACK_CONNECTION_FAILED");
  }
  const localFile =
    intent.type === "play_track"
      ? intent.track.id.startsWith("local:")
      : intent.type === "play_queue" && intent.queue[intent.index]?.id.startsWith("local:");
  if (!playback.state?.activeDeviceId || localFile) {
    setPlaybackAudioAllowed(false);
    applyIntent(intent);
    await activeCoordinator.claim();
    return;
  }
  const values: Record<string, unknown> = {};
  if (intent.type === "seek") values.positionMs = intent.positionMs;
  if (
    intent.type === "volume" ||
    intent.type === "mute" ||
    intent.type === "shuffle" ||
    intent.type === "repeat"
  ) {
    values.value = intent.value;
  }
  if ((intent.type === "volume_up" || intent.type === "volume_down") && intent.step !== undefined) {
    values.step = intent.step;
  }
  if (intent.type === "play_track") values.track = wireTrack(intent.track);
  if (intent.type === "play_queue") {
    Object.assign(values, {
      queue: intent.queue.map(wireTrack),
      index: intent.index,
      playingFrom: safePlayingFrom(intent.playingFrom),
    });
  }
  if (intent.type === "queue_add") {
    Object.assign(values, { tracks: intent.tracks.map(wireTrack), next: intent.next });
  }
  if (intent.type === "queue_move") Object.assign(values, { from: intent.from, to: intent.to });
  if (intent.type === "queue_remove") values.index = intent.index;
  if (intent.type === "queue_move" || intent.type === "queue_remove" || intent.type === "queue_clear") {
    values.expectedSeq = playback.state.seq;
  }
  await activeCoordinator.command(intent.type, values);
}

function route(intent: PlaybackIntent): boolean {
  if (isPlaybackInternal() || !coordinator || inRoom()) return false;
  const playback = usePlayback.getState();
  if (sessionInfoSync().mode !== "account" && playback.phase === "signed-out") return false;
  if (isPlaybackBackendUnavailable(playback)) return false;
  void send(intent).catch(showError);
  return true;
}

export function installPlayerRouting(): void {
  if (routingInstalled) return;
  routingInstalled = true;
  const player = usePlayer.getState();
  usePlayer.setState({
    playQueue: (queue, index = 0, from) => {
      if (!route({ type: "play_queue", queue, index, playingFrom: from })) {
        player.playQueue(queue, index, from);
      }
    },
    playTrack: (track) => {
      if (!route({ type: "play_track", track })) player.playTrack(track);
    },
    jumpTo: (index) => {
      const p = usePlayer.getState();
      if (!route({ type: "play_queue", queue: p.queue, index, playingFrom: p.playingFrom })) {
        player.jumpTo(index);
      }
    },
    next: (manual) => {
      if ((manual === false && coordinator?.getState().hasLease) || !route({ type: "next" })) {
        player.next(manual);
      }
    },
    prev: () => {
      if (!route({ type: "previous" })) player.prev();
    },
    toggle: () => {
      if (!route({ type: usePlayer.getState().playing ? "pause" : "play" })) player.toggle();
    },
    setPlaying: (playing) => {
      if (!route({ type: playing ? "play" : "pause" })) player.setPlaying(playing);
    },
    seek: (position) => {
      if (!route({ type: "seek", positionMs: Math.round(position * 1000) })) player.seek(position);
    },
    setVolume: (value) => {
      if (!route({ type: "volume", value })) player.setVolume(value);
    },
    toggleMute: () => {
      if (!route({ type: "mute", value: !usePlayer.getState().muted })) player.toggleMute();
    },
    toggleShuffle: () => {
      if (!route({ type: "shuffle", value: !usePlayer.getState().shuffle })) player.toggleShuffle();
    },
    cycleRepeat: () => {
      const repeat = usePlayer.getState().repeat;
      const nextRepeat = repeat === "off" ? "all" : repeat === "all" ? "one" : "off";
      if (!route({ type: "repeat", value: nextRepeat })) player.cycleRepeat();
    },
    addToQueue: (tracks, next = false) => {
      if (route({ type: "queue_add", tracks: Array.isArray(tracks) ? tracks : [tracks], next })) return 0;
      return player.addToQueue(tracks, next);
    },
    moveUpcoming: (from, to) => {
      if (
        !route({
          type: "queue_move",
          from,
          to,
          expectedSeq: usePlayback.getState().state?.seq ?? 0,
        })
      ) {
        player.moveUpcoming(from, to);
      }
    },
    removeAt: (index) => {
      if (!route({ type: "queue_remove", index, expectedSeq: usePlayback.getState().state?.seq ?? 0 })) {
        player.removeAt(index);
      }
    },
    clearUpcoming: () => {
      if (!route({ type: "queue_clear", expectedSeq: usePlayback.getState().state?.seq ?? 0 })) {
        player.clearUpcoming();
      }
    },
  });

  usePlayer.subscribe((state, previous) => {
    if (
      isPlaybackInternal() ||
      !coordinator?.getState().hasLease ||
      inRoom() ||
      (state.queue === previous.queue &&
        state.index === previous.index &&
        state.playing === previous.playing &&
        state.seekNonce === previous.seekNonce &&
        state.volume === previous.volume &&
        state.muted === previous.muted &&
        state.shuffle === previous.shuffle &&
        state.repeat === previous.repeat &&
        state.error === previous.error)
    ) {
      return;
    }
    if (publishTimer) clearTimeout(publishTimer);
    const activeCoordinator = coordinator;
    publishTimer = setTimeout(() => {
      publishTimer = null;
      if (coordinator === activeCoordinator && activeCoordinator.getState().hasLease) {
        void activeCoordinator.publish().catch(showError);
      }
    }, 250);
  });
}

function handleCoordinatorState(next: PlaybackLocalState): void {
  const isAccount = sessionInfoSync().mode === "account";
  const localFallback = isPlaybackBackendUnavailable(next);
  if ((next.phase === "signed-out" && !isAccount) || localFallback) {
    setPlaybackAudioAllowed(true);
  } else if (!next.hasLease) {
    setPlaybackAudioAllowed(false);
  }
  const activeDeviceName =
    next.devices.find((d) => d.deviceId === next.deviceId)?.name ??
    usePlayback.getState().deviceName;
  usePlayback.setState({ ...next, deviceName: activeDeviceName ?? null });
  void syncNativePlaybackLease(next);
}

function syncNativePlaybackLease(next: PlaybackLocalState): Promise<void> {
  const run = leaseSyncChain.then(async () => {
    const account = sessionInfoSync().mode === "account" && !isPlaybackBackendUnavailable(next);
    await setNativePlaybackLeaseRequired(account);
    if (
      account &&
      next.hasLease &&
      next.state &&
      next.deviceId &&
      next.instanceId &&
      next.state.activeDeviceId === next.deviceId &&
      next.state.activeInstanceId === next.instanceId
    ) {
      // service emits { hasLease: true } one tick before updated { state } during lease().
      if (next.state.leaseUntilMs === null) return;
      const durationMs = next.state.leaseUntilMs - next.state.serverMs - 1500;
      if (durationMs > 0) {
        await setNativePlaybackLease(next.state.userId, next.instanceId, next.state.ownerEpoch, durationMs);
      } else {
        await clearNativePlaybackLease();
      }
    } else {
      await clearNativePlaybackLease();
    }
  });
  leaseSyncChain = run.catch(() => undefined);
  return run;
}

export function startPlaybackCoordinator(
  customCoordinator?: MobilePlaybackCoordinator
): () => void {
  if (stopSubscription) {
    stopSubscription();
    stopSubscription = null;
  }
  const instance = customCoordinator ?? new MobilePlaybackCoordinator(createPlaybackAudioAdapter());
  instance.setPreconnectGate?.(coordinatorTeardown);
  coordinator = instance;
  void setNativePlaybackLeaseRequired(sessionInfoSync().mode === "account");
  setPlaybackResumeValidator(() => {
    const state = instance.getState();
    return (
      sessionInfoSync().mode !== "account" ||
      isPlaybackBackendUnavailable(state) ||
      (state.phase === "connected" && state.hasLease && state.state?.activeDeviceId === state.deviceId &&
        state.state.activeInstanceId === state.instanceId)
    );
  });
  setPlaybackIntentHandler((intent) => {
    void send(intent).catch(showError);
  });

  const offState = instance.subscribe(handleCoordinatorState);
  const offReceipt = instance.onReceipt((receipt) => {
    for (const listener of receiptListeners) listener(receipt);
  });
  const offStart = instance.start();
  const offLeaseExpired = subscribeAudioEvent("onLeaseExpired", () => {
    setPlaybackAudioAllowed(false);
    void silenceAudio().catch((error: unknown) => console.warn("[Gaan] Native lease expiry silence failed:", error));
    void instance.getService()?.request("get").catch(() => undefined);
  });

  void getPlaybackIdentity()
    .then((identity) => {
      if (coordinator === instance && !usePlayback.getState().deviceName) {
        usePlayback.setState({ deviceName: identity.name });
      }
    })
    .catch(() => undefined);

  const cleanup = (stopInstance = true) => {
    if (publishTimer) {
      clearTimeout(publishTimer);
      publishTimer = null;
    }
    setPlaybackIntentHandler(null);
    offState();
    offReceipt();
    if (stopInstance) {
      offStart();
      if (typeof instance.stop === "function") {
        coordinatorTeardown = coordinatorTeardown
          .then(() => instance.stop())
          .catch(() => undefined);
      }
    }
    offLeaseExpired();
    setPlaybackResumeValidator(null);
    void clearNativePlaybackLease();
    void setNativePlaybackLeaseRequired(false);
    if (coordinator === instance) {
      coordinator = null;
      resetPlaybackStore();
    }
    setPlaybackAudioAllowed(sessionInfoSync().mode !== "account");
  };
  stopSubscription = cleanup;
  return cleanup;
}

export async function stopPlaybackCoordinator(allowGuest = false): Promise<void> {
  if (publishTimer) {
    clearTimeout(publishTimer);
    publishTimer = null;
  }
  setPlaybackIntentHandler(null);
  const active = coordinator;
  const cleanup = stopSubscription;
  coordinator = null;
  stopSubscription = null;
  if (active) {
    const stopping = active.stop().catch(() => undefined);
    coordinatorTeardown = coordinatorTeardown.then(() => stopping);
    await stopping;
  }
  cleanup?.(false);
  setPlaybackAudioAllowed(allowGuest);
  resetPlaybackStore();
}

export function getPlaybackCoordinator(): MobilePlaybackCoordinator | null {
  return coordinator;
}

export function getPlaybackService(): PlaybackSyncService | null {
  return coordinator?.getService() ?? null;
}

export function claimPlayback(): Promise<void> {
  if (!coordinator) return Promise.reject(new Error("PLAYBACK_DEVICE_REQUIRED"));
  return coordinator.claim().then(() => undefined);
}

export function transferPlayback(deviceId: string): Promise<void> {
  if (!coordinator) return Promise.reject(new Error("PLAYBACK_DEVICE_REQUIRED"));
  return coordinator.transfer(deviceId).then(() => undefined);
}

export async function renameCurrentDevice(name: string): Promise<string> {
  const validName = playbackDeviceName(name);
  if (!coordinator) throw new Error("PLAYBACK_DEVICE_REQUIRED");
  await coordinator.renameDevice(validName);
  usePlayback.setState({ deviceName: validName });
  return validName;
}

export async function removePlaybackDevice(): Promise<void> {
  if (!coordinator) throw new Error("PLAYBACK_DEVICE_REQUIRED");
  await coordinator.removeFromPlaybackDevices();
}

export async function removeOtherPlaybackDevices(): Promise<void> {
  const service = coordinator?.getService();
  if (!service || coordinator?.getState().phase !== "connected") {
    throw new Error("PLAYBACK_CONNECTION_FAILED");
  }
  await service.request("remove_others");
}

export function retryPlaybackConnection(): Promise<void> {
  if (!coordinator) return Promise.reject(new Error("PLAYBACK_DEVICE_REQUIRED"));
  return coordinator.retry();
}
