/**
 * Mobile Dual-Deck Audio Engine — ported from SOURCE src/lib/audio.ts.
 * Coordinates native dual decks ("A" | "B") in modules/gaan-audio with equal-power + beat-grid
 * smart crossfade (planBlend), BS.1770 loudness leveling + 2s glide, skip-silence head/tail +
 * native silence skipping, 10-band EQ + auto headroom, real-time 32-band FFT fanout, sleep timer
 * fade, headphone disconnect auto-pause, OS Media controls + headset double-tap recognition, and
 * 5s playback telemetry into services/stats & store/journal & store/listening.
 */
import { useEffect, useState } from "react";
import { AppState, AppStateStatus } from "react-native";
import { create } from "zustand";
import { useJournal } from "../store/journal";
import { useLibrary } from "../store/library";
import { useListening } from "../store/listening";
import { usePlayer, upNext } from "../store/player";
import { inRoom, stopHere, useRoom } from "../store/room";
import { EQ_BANDS, useSettings, type LoudnessLevel, type StreamQuality } from "../store/settings";
import { useSleepTimer } from "../store/sleepTimer";
import { useUI } from "../store/ui";
import type { Track } from "../types";
import { analyseTrack, peekAnalysis, type TrackAnalysis } from "../utils/analysis";
import { resolveArtworkUri } from "../utils/artwork";
import { nativeDevicesToChoices, type OutputDeviceChoice } from "../utils/audioOutput";
import { shortTitle } from "../utils/format";
import { createMediaKeyTap } from "../utils/mediaKeyTap";
import { artistKeyOf, isEarlyExit } from "../utils/taste";
import {
  listAudioOutputDevices,
  loadNativeDeck,
  pauseNativeDeck,
  playNativeDeck,
  seekNativeDeck,
  selectAudioOutputDevice,
  hasNativeAudio,
  setNativeDeckVolume,
  setNativeEq,
  setNativePlaybackRate,
  setNativeSkipSilence,
  stopNativeDeck,
  subscribeAudioEvent,
  updateNativeNowPlaying,
  type FftBinsEvent,
  type PlaybackProgressEvent,
  type RemoteMediaActionEvent,
} from "./audioBridge";
import { downloadedFileExists } from "./downloadsOrchestrator";
import { localTrackUrl } from "./localLibrary";
import { localGainDb, resolveStream, retryStream } from "./musicService";
import { createClientEventId, emitPlayEvent, emitPlayOutcome } from "./playbackEvents";

export { EQ_BANDS };

export const LOUDNESS_TARGETS: Readonly<Record<Exclude<LoudnessLevel, "off">, number>> = {
  quiet: -19,
  normal: -14,
  loud: -11,
};

export const FALLBACK_LUFS = -9;

export const STREAM_MAX_KBPS: Record<StreamQuality, number | undefined> = {
  low: 64,
  medium: 128,
  high: 256,
  lossless: undefined,
};

export function gainForLufs(lufs: number, target = -14): number {
  return Math.min(1, Math.max(0.05, Math.pow(10, (target - lufs) / 20)));
}

export function compressorMakeupDb(thresholdDb: number, ratio: number): number {
  const fullRangeDb = thresholdDb + (0 - thresholdDb) / ratio;
  return -0.6 * fullRangeDb;
}

export function headroomDb(peakDb: number, level: number): number {
  if (!(level > 0) || !Number.isFinite(peakDb) || peakDb <= 0) return 0;
  return Math.max(0, peakDb + 20 * Math.log10(Math.min(1, level)));
}

export function planBlend(
  out: TrackAnalysis | null,
  outDuration: number,
  inc: TrackAnalysis | null,
  blendSec: number,
  edges: boolean,
  beats: boolean
): { outAt: number; inAt: number } {
  const inAt = edges ? inc?.head ?? 0 : 0;
  let outAt = outDuration - (edges ? out?.tail ?? 0 : 0) - blendSec;
  const outro = beats ? out?.outro : null;
  const intro = beats ? inc?.intro : null;
  if (outro && outro.bpm > 0) {
    const beat = 60 / outro.bpm;
    let lands = inAt;
    if (intro && intro.bpm > 0 && Math.abs(intro.bpm - outro.bpm) / outro.bpm <= 0.04) {
      const ib = 60 / intro.bpm;
      lands = intro.at + Math.max(0, Math.round((inAt + blendSec / 2 - intro.at) / ib)) * ib;
    }
    const slip = (((outAt + lands - inAt - outro.at) % beat) + beat) % beat;
    outAt -= slip;
  }
  return { outAt: Math.max(0, outAt), inAt };
}

const STREAM_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

const nowMs = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();

/* ------------------- reactive 32-band FFT spectrum store ------------------- */
export const useSpectrumBins = create<{ bins: number[] }>(() => ({
  bins: new Array(32).fill(0),
}));

type DeckId = "A" | "B";

const ARM_LEAD_MS = 4000;
const MAX_SKIPS = 3;
const MASTER_TRIM = 1.0;
const LOCAL_MISSING = "local file missing";
const LUFS_MAX = 400;
const LEVEL_GLIDE_MS = 2000;
const PP_RAMP_MS = 150;
const PROGRESS_EVERY_MS = 10_000;

let initialized = false;
let mainDeck: DeckId = "A";
let appState: AppStateStatus = (
  AppState.currentState && AppState.currentState !== "unknown" ? AppState.currentState : "active"
) as AppStateStatus;
const deckPos: Record<DeckId, number> = { A: 0, B: 0 };
const deckDur: Record<DeckId, number> = { A: 0, B: 0 };
const deckEnded: Record<DeckId, boolean> = { A: false, B: false };
const deckUri: Record<DeckId, string | null> = { A: null, B: null };

let loadedId: string | null = null;
let historyForId: string | null = null;
let advancingToId: string | null = null;
let pendingSeek = 0;
let pendingSeekSync: { deck: DeckId; target: number; at: number } | null = null;
let retryCount = 0;
let retriedAt = -Infinity;
let consecutiveFailures = 0;
let localMissingToasted = false;
let loadSeq = 0;
let loadingTask: { id: string; promise: Promise<void> } | null = null;
let mainPlaying = false;
let transitionToken = 0;
let settling = false;

let armed: { toId: string } | null = null;
let fade: {
  fromId: string;
  toId: string;
  to: Track;
  startTs: number;
  durMs: number;
  pausedAt: number | null;
  crossed?: boolean;
} | null = null;
let failedBlend: { fromId: string | null; toId: string } | null = null;
let fadeTimer: ReturnType<typeof setInterval> | null = null;
let ppRamp: { dir: 0 | 1; from: number; startTs: number; timer: ReturnType<typeof setInterval> } | null = null;
let glideTimer: ReturnType<typeof setInterval> | null = null;
let silenceTailTimer: ReturnType<typeof setInterval> | null = null;

interface Accum {
  id: string;
  clientEventId: string;
  playedMs: number;
  pendingMs: number;
  lastPos: number;
}
let accum: Accum | null = null;

const loudnessLufs = new Map<string, number>();
const glides = new Map<string, { from: number; at: number }>();

const standbyDeck = (): DeckId => (mainDeck === "A" ? "B" : "A");

function playbackSettings() {
  const s = useSettings.getState();
  if (inRoom()) {
    return {
      ...s,
      crossfadeSeconds: 0,
      smartFade: false,
      skipSilence: false,
      playbackSpeed: 1,
    };
  }
  return s;
}

const transitioning = (): boolean => fade !== null || armed !== null;
const blendEdges = (): boolean => {
  const s = playbackSettings();
  return s.smartFade || s.skipSilence;
};

function rememberLufs(trackId: string, lufs: number): void {
  loudnessLufs.delete(trackId);
  loudnessLufs.set(trackId, lufs);
  while (loudnessLufs.size > LUFS_MAX) {
    const first = loudnessLufs.keys().next().value;
    if (first === undefined) break;
    loudnessLufs.delete(first);
  }
}

function gainForTrack(trackId: string | null): number {
  const known = trackId ? loudnessLufs.get(trackId) : undefined;
  const target = LOUDNESS_TARGETS[useSettings.getState().loudnessLevel as Exclude<LoudnessLevel, "off">];
  if (target === undefined) return MASTER_TRIM;
  return gainForLufs(known ?? FALLBACK_LUFS, target) * MASTER_TRIM;
}

function levelOf(trackId: string | null): number {
  const target = gainForTrack(trackId);
  const g = trackId ? glides.get(trackId) : undefined;
  if (!g) return target;
  const p = Math.min(1, (nowMs() - g.at) / LEVEL_GLIDE_MS);
  return g.from + ((target - g.from) * (1 - Math.cos(Math.PI * p))) / 2;
}

function tickGlides(): void {
  const now = nowMs();
  for (const [id, g] of glides) if (now - g.at >= LEVEL_GLIDE_MS) glides.delete(id);
  refreshVolumes();
  if (!glides.size && glideTimer != null) {
    clearInterval(glideTimer);
    glideTimer = null;
  }
}

function setLoudness(trackId: string, lufs: number): void {
  if (loudnessLufs.get(trackId) === lufs) {
    rememberLufs(trackId, lufs);
    return;
  }
  const st = usePlayer.getState();
  const isCurrent = st.queue[st.index]?.id === trackId && loadedId === trackId;
  const from = isCurrent ? levelOf(trackId) : null;
  rememberLufs(trackId, lufs);
  if (from !== null && deckPos[mainDeck] > 0.3) {
    glides.set(trackId, { from, at: nowMs() });
    if (glideTimer == null) glideTimer = setInterval(tickGlides, 50);
  }
  refreshVolumes();
}

async function fetchLoudness(track: Track): Promise<void> {
  if (!track?.id || loudnessLufs.has(track.id)) return;
  try {
    const res = await resolveStream(track.id, false, STREAM_MAX_KBPS[useSettings.getState().streamingQuality]);
    if (res.lufs != null && Number.isFinite(res.lufs)) setLoudness(track.id, res.lufs);
  } catch {
    /* keep fallback */
  }
}

export type LocalAudioSource = { uri: string; kind: "local" | "downloaded" };

/**
 * Resolve the local file URI for either a scanned Local Music track or a finished offline
 * download in `useLibrary.downloads`. Matches Desktop's stream-proxy lookup so playing a
 * downloaded song from Liked Songs, Playlists, Home, Search, or queue auto-next skips
 * network stream resolution whenever its saved file exists on disk.
 */
export function resolveLocalAudioSource(track: Track | null | undefined): LocalAudioSource | null {
  if (!track) return null;
  if (track.id.startsWith("local:")) {
    const uri = track.localPath ?? localTrackUrl(track.id);
    return uri ? { uri, kind: "local" } : null;
  }
  const dl = useLibrary.getState().downloads[track.id];
  if (dl?.status === "done" && dl.path) {
    if (downloadedFileExists(dl)) return { uri: dl.path, kind: "downloaded" };
    // Saved file was removed from disk externally: ignore stale snapshot paths matching
    // `dl.path` so playback falls back to streaming online instead of failing as missing Local Music.
    if (!track.localPath || track.localPath === dl.path) return null;
  }
  if (track.localPath) {
    return { uri: track.localPath, kind: "local" };
  }
  return null;
}

function levelLocal(track: Track): void {
  const db = localGainDb(track.id);
  if (db != null && Number.isFinite(db)) {
    setLoudness(track.id, -14 - db);
    return;
  }
  const existing = peekAnalysis(track.id);
  if (existing?.lufs != null) {
    setLoudness(track.id, existing.lufs);
  }
}

function prefetchLoudness(nextTrack: Track | null): void {
  if (!nextTrack) return;
  if (resolveLocalAudioSource(nextTrack)) {
    levelLocal(nextTrack);
  } else {
    void fetchLoudness(nextTrack);
    void resolveStream(nextTrack.id, false, STREAM_MAX_KBPS[useSettings.getState().streamingQuality]).catch(() => undefined);
  }
}

function silenceEdges(trackId: string | undefined): { head: number; tail: number } | null {
  if (!trackId || !playbackSettings().skipSilence) return null;
  const a = peekAnalysis(trackId);
  if (!a) return null;
  return { head: a.head, tail: a.tail };
}

function analyse(track: Track): void {
  const edges = playbackSettings().smartFade || playbackSettings().skipSilence;
  const needMeasure =
    !loudnessLufs.has(track.id) && (!!resolveLocalAudioSource(track) || track.id.startsWith("local:"));
  if (!edges && !needMeasure) return;
  void analyseTrack(track)
    .then((a) => {
      if (a?.lufs != null) setLoudness(track.id, a.lufs);
      const trim = silenceEdges(track.id);
      const st = usePlayer.getState();
      if (!trim || st.queue[st.index]?.id !== track.id || loadedId !== track.id) return;
      if (trim.head > 0.05 && deckPos[mainDeck] < Math.max(0.6, trim.head)) {
        void seekNativeDeck(mainDeck, trim.head);
      }
      if (trim.tail > 0.05 && st.playing) armSilenceTail(trim.tail);
    })
    .catch(() => undefined);
}

function userVolume(): number {
  const s = usePlayer.getState();
  return s.muted ? 0 : s.volume;
}

function stopPpRamp(): void {
  if (ppRamp) {
    clearInterval(ppRamp.timer);
    ppRamp = null;
  }
}

function ppRampGain(): number {
  if (!ppRamp) return 1;
  const p = Math.min(1, Math.max(0, (nowMs() - ppRamp.startTs) / PP_RAMP_MS));
  const eased = (1 - Math.cos(Math.PI * p)) / 2;
  return ppRamp.dir === 0 ? ppRamp.from * (1 - eased) : ppRamp.from + (1 - ppRamp.from) * eased;
}

function startPpRamp(dir: 0 | 1): void {
  const from = ppRamp ? ppRampGain() : dir === 1 ? 0 : 1;
  stopPpRamp();
  if (!initialized) return;
  ppRamp = {
    dir,
    from,
    startTs: nowMs(),
    timer: setInterval(() => {
      if (!ppRamp || !initialized) {
        stopPpRamp();
        return;
      }
      if (fade) {
        stopPpRamp();
        return;
      }
      const d = ppRamp.dir;
      if ((d === 0 && ppRampGain() <= 0) || (d === 1 && ppRampGain() >= 1)) {
        stopPpRamp();
        if (d === 0 && !usePlayer.getState().playing) void pauseNativeDeck(mainDeck);
        refreshVolumes();
        return;
      }
      refreshVolumes();
    }, 25),
  };
}

function refreshVolumes(): void {
  if (fade) {
    const clock = fade.pausedAt ?? nowMs();
    const p = Math.min(1, Math.max(0, (clock - fade.startTs) / fade.durMs));
    const theta = p * (Math.PI / 2);
    applyDeckVolumes(Math.cos(theta), Math.sin(theta));
  } else {
    applyDeckVolumes(ppRampGain(), 0);
  }
}

function applyDeckVolumes(mainGain: number, standbyGain: number): void {
  if (!initialized) return;
  const v = userVolume() * useSleepTimer.getState().level;
  const state = usePlayer.getState();
  const mainId = state.queue[state.index]?.id ?? null;
  const standbyId = fade?.toId ?? null;
  const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
  void setNativeDeckVolume(mainDeck, clamp01(v * mainGain * levelOf(mainId)));
  void setNativeDeckVolume(standbyDeck(), clamp01(v * standbyGain * levelOf(standbyId)));
}

function applySpeed(): void {
  if (!initialized) return;
  const rate = playbackSettings().playbackSpeed || 1;
  void setNativePlaybackRate(rate);
}

function applySkipSilence(): void {
  if (!initialized) return;
  void setNativeSkipSilence(playbackSettings().skipSilence);
}

function applyEq(): void {
  if (!initialized) return;
  const { eqEnabled, eqGains, eqAutoHeadroom } = useSettings.getState();
  void setNativeEq(eqEnabled, eqEnabled ? eqGains : EQ_BANDS.map(() => 0), eqAutoHeadroom);
}

function fadeMsForNext(): number {
  const s = playbackSettings();
  const fallback = s.smartFade ? 6 : 0;
  return Math.max(0, Math.round((s.crossfadeSeconds || fallback) * 1000));
}

function maybeArmTransition(): void {
  if (fade || armed) return;
  if (useSleepTimer.getState().endOfSong) return;
  const fadeMs = fadeMsForNext();
  if (fadeMs < 500) return;
  const state = usePlayer.getState();
  const nextTrack = upNext(state);
  if (!nextTrack) return;
  const duration = deckDur[mainDeck] || state.duration || 0;
  const curPos = deckPos[mainDeck];
  if (!duration || !state.playing) return;
  const tail = blendEdges() ? peekAnalysis(state.queue[state.index].id)?.tail ?? 0 : 0;
  const remainingMs = (duration - tail - curPos) * 1000;
  if (remainingMs > fadeMs + ARM_LEAD_MS || remainingMs <= 250) return;
  if (nextTrack.id === state.queue[state.index].id) return;
  if (failedBlend?.fromId !== loadedId) failedBlend = null;
  if (failedBlend?.toId === nextTrack.id) return;
  armed = { toId: nextTrack.id };
  void beginFade(nextTrack, fadeMs);
}

async function beginFade(nextTrack: Track, fadeMs: number): Promise<void> {
  const stand = standbyDeck();
  const token = ++transitionToken;
  const stale = (): boolean => token !== transitionToken;
  try {
    const local = resolveLocalAudioSource(nextTrack);
    const resolvedNext = local
      ? null
      : await resolveStream(nextTrack.id, false, STREAM_MAX_KBPS[useSettings.getState().streamingQuality]);
    const uri = local ? local.uri : resolvedNext?.url ?? null;
    if (!uri) throw new Error("next track has no source");
    if (local) levelLocal(nextTrack);
    else void fetchLoudness(nextTrack);

    const cur = usePlayer.getState().queue[usePlayer.getState().index];
    if (stale() || !armed || armed.toId !== nextTrack.id || fade || cur?.id === nextTrack.id) {
      armed = null;
      return;
    }

    const edges = blendEdges();
    if (edges) {
      await Promise.race([analyseTrack(nextTrack).catch(() => null), new Promise<void>((r) => setTimeout(r, 2200))]);
    }
    if (stale() || !armed || armed.toId !== nextTrack.id || fade) {
      armed = null;
      return;
    }
    const plan = planBlend(
      peekAnalysis(usePlayer.getState().queue[usePlayer.getState().index]?.id ?? ""),
      deckDur[mainDeck] || usePlayer.getState().duration || 0,
      peekAnalysis(nextTrack.id),
      fadeMs / 1000,
      edges,
      playbackSettings().smartFade
    );

    deckUri[stand] = uri;
    deckEnded[stand] = false;
    await loadNativeDeck(stand, uri, local ? {} : resolvedNext?.headers ?? STREAM_HEADERS, plan.inAt);
    if (stale()) {
      void stopNativeDeck(stand);
      deckUri[stand] = null;
      armed = null;
      return;
    }
    deckPos[stand] = plan.inAt;
    applySpeed();

    const rate = playbackSettings().playbackSpeed || 1;
    const waitMs = ((plan.outAt - deckPos[mainDeck]) * 1000) / rate;
    if (waitMs > 30) await new Promise<void>((r) => setTimeout(r, waitMs));
    if (stale() || fade) return;

    const s2 = usePlayer.getState();
    if (upNext(s2)?.id !== nextTrack.id || !s2.playing) {
      if (upNext(s2)?.id !== nextTrack.id) abortFade(false);
      else armed = null;
      return;
    }

    const late = deckPos[mainDeck] - plan.outAt;
    if (late > 0.03) {
      await seekNativeDeck(stand, plan.inAt + late).catch(() => undefined);
      deckPos[stand] = plan.inAt + late;
    }
    if (stale()) {
      void stopNativeDeck(stand);
      deckUri[stand] = null;
      armed = null;
      return;
    }

    armed = null;
    fade = {
      fromId: s2.queue[s2.index].id,
      toId: nextTrack.id,
      to: nextTrack,
      startTs: nowMs(),
      durMs: fadeMs,
      pausedAt: null,
    };
    stopPpRamp();
    applyDeckVolumes(1, 0);
    await playNativeDeck(stand).catch(() => {
      failedBlend = { fromId: loadedId, toId: nextTrack.id };
      abortFade(false);
    });
    driveFade();
  } catch {
    armed = null;
  }
}

function driveFade(): void {
  if (fadeTimer != null) return;
  fadeTimer = setInterval(() => {
    if (!fade || !initialized) {
      stopFadeTimer();
      return;
    }
    const state = usePlayer.getState();
    const cur = state.queue[state.index];
    if (!cur || cur.id !== fade.fromId) {
      abortFade(false);
      return;
    }
    if (deckEnded[standbyDeck()]) {
      completeTransition("incoming-ended");
      return;
    }
    const clock = fade.pausedAt ?? nowMs();
    const p = Math.min(1, Math.max(0, (clock - fade.startTs) / fade.durMs));
    const theta = p * (Math.PI / 2);
    applyDeckVolumes(Math.cos(theta), Math.sin(theta));
    if (p >= 0.5 && !fade.crossed) {
      fade.crossed = true;
      usePlayer.setState({ blendInto: fade.to });
    }
    if (p >= 1) {
      if (!state.playing) return;
      completeTransition("blend-complete");
    }
  }, 25);
}

function stopFadeTimer(): void {
  if (fadeTimer != null) {
    clearInterval(fadeTimer);
    fadeTimer = null;
  }
}

function completeTransition(
  reason: "blend-complete" | "outgoing-ended" | "incoming-ended",
  knownIndex?: number
): void {
  if (settling) return;
  const f = fade;
  if (!f) return;
  settling = true;
  fade = null;
  armed = null;
  stopFadeTimer();
  try {
    const state = usePlayer.getState();
    const known = knownIndex !== undefined && state.queue[knownIndex]?.id === f.toId;
    const follows = !known && upNext(state)?.id === f.toId;
    const ni = known ? knownIndex : state.queue.findIndex((t) => t.id === f.toId);
    if (ni < 0) {
      const orphan = standbyDeck();
      deckUri[orphan] = null;
      void stopNativeDeck(orphan);
      applyDeckVolumes(1, 0);
      if (usePlayer.getState().blendInto) usePlayer.setState({ blendInto: null });
      if (reason === "outgoing-ended") usePlayer.getState().next(false);
      return;
    }
    const oldMain = mainDeck;
    mainDeck = standbyDeck();
    loadedId = f.toId;
    mainPlaying = true;
    historyForId = f.toId;
    deckUri[oldMain] = null;
    void stopNativeDeck(oldMain);

    const pos = Math.max(0, deckPos[mainDeck]);
    flushAccum("stop");
    accum = { id: f.toId, clientEventId: createClientEventId(), playedMs: 0, pendingMs: 0, lastPos: pos };
    emitPlayEvent("start", f.to, pos, 0, 0);
    useLibrary.getState().pushHistory(f.to);
    advancingToId = f.toId;
    if (follows) usePlayer.getState().finishBlend(f.toId, pos);
    else usePlayer.setState({ index: ni, position: pos, playing: true, error: null, blendInto: null });
    advancingToId = null;

    applyDeckVolumes(1, 0);
    updateMediaSession(f.to, true, pos);
    prefetchLoudness(upNext(usePlayer.getState()));
    if (!f.to.duration) analyse(f.to);
    const edges = silenceEdges(f.toId);
    if (edges && edges.tail > 0.05) armSilenceTail(edges.tail);
  } finally {
    settling = false;
    transitionToken += 1;
  }
  if (reason === "incoming-ended") onTrackEnded();
}

function abortFade(keepRoles: boolean): void {
  const f = fade;
  const wasArmed = armed;
  fade = null;
  armed = null;
  stopFadeTimer();
  transitionToken += 1;
  if (usePlayer.getState().blendInto) usePlayer.setState({ blendInto: null });
  if ((!f && !wasArmed) || !initialized) return;
  const oldStand = standbyDeck();
  deckUri[oldStand] = null;
  void stopNativeDeck(oldStand);
  if (!keepRoles) applyDeckVolumes(1, 0);
}

function accumulate(trackId: string, nowPos: number): void {
  const state = usePlayer.getState();
  if (!state.playing) return;
  const track = state.queue[state.index];
  if (!track || track.id !== trackId) return;
  if (!accum || accum.id !== trackId) accum = { id: trackId, clientEventId: createClientEventId(), playedMs: 0, pendingMs: 0, lastPos: nowPos };
  const delta = nowPos - accum.lastPos;
  if (delta > 0 && delta < 2.5) {
    accum.playedMs += delta * 1000;
    accum.pendingMs += delta * 1000;
  }
  accum.lastPos = nowPos;
  if (accum.pendingMs >= PROGRESS_EVERY_MS) {
    emitPlayEvent("progress", track, nowPos, accum.playedMs / 1000, Math.round(accum.pendingMs));
    accum.pendingMs = 0;
  }
}

function flushAccum(type: "stop" | "pause"): void {
  if (!accum) return;
  const track = usePlayer.getState().queue.find((t) => t.id === accum!.id) ?? null;
  if (track && accum.pendingMs >= 500) {
    emitPlayEvent(type, track, accum.lastPos, accum.playedMs / 1000, Math.round(accum.pendingMs));
    accum.pendingMs = 0;
  }
  if (type === "stop") {
    if (track && isEarlyExit(accum.playedMs / 1000, track.duration)) {
      useListening.getState().recordSkip(track);
    }
    if (track) useJournal.getState().record(track, accum.playedMs / 1000);
    if (track) emitPlayOutcome(track, accum.playedMs / 1000, accum.clientEventId);
    accum = null;
  }
}

function armSilenceTail(tailSec: number): void {
  disarmSilenceTail();
  const check = (): void => {
    if (!usePlayer.getState().playing || transitioning()) return;
    const dur = deckDur[mainDeck];
    if (!dur || !Number.isFinite(dur)) return;
    if (deckPos[mainDeck] >= dur - tailSec - 0.05) onTrackEnded();
  };
  silenceTailTimer = setInterval(check, 500);
  check();
}

function disarmSilenceTail(): void {
  if (silenceTailTimer != null) {
    clearInterval(silenceTailTimer);
    silenceTailTimer = null;
  }
}

export function getHeadTrim(trackId: string): number {
  return silenceEdges(trackId)?.head ?? 0;
}

function sleepStopsHere(): boolean {
  const sleep = useSleepTimer.getState();
  if (!sleep.endOfSong) return false;
  sleep.cancel();
  stopHere({ until: "play" }, () => usePlayer.getState().setPlaying(false));
  return true;
}

function onTrackEnded(): void {
  const state = usePlayer.getState();
  const current = state.queue[state.index] ?? null;
  if (!current || loadedId !== current.id) return;
  if (fade && fade.fromId === current.id) {
    completeTransition("outgoing-ended");
    return;
  }
  if (sleepStopsHere()) return;
  if (state.repeat === "one" || (state.repeat === "all" && state.queue.length === 1)) {
    deckPos[mainDeck] = 0;
    void seekNativeDeck(mainDeck, 0).then(() => playNativeDeck(mainDeck));
    return;
  }
  state.next(false);
}

function updateMediaSession(track: Track | null, playing?: boolean, pos?: number): void {
  const st = usePlayer.getState();
  const isPlaying = playing ?? st.playing;
  const position = pos ?? deckPos[mainDeck] ?? st.position;
  const meta = track
    ? {
        title: track.title,
        artist: track.artist,
        album: track.album || "GAAN",
        artworkUri: resolveArtworkUri(track.thumb, 544) || undefined,
        duration: deckDur[mainDeck] || track.duration || st.duration || 0,
      }
    : null;
  void updateNativeNowPlaying(meta, isPlaying, position);
}

async function loadTrack(track: Track | null, autoplay: boolean): Promise<void> {
  if (!initialized) return;
  disarmSilenceTail();
  transitionToken += 1;
  armed = null;
  if (!track) {
    pendingSeekSync = null;
    loadedId = null;
    historyForId = null;
    deckUri[mainDeck] = null;
    deckPos[mainDeck] = 0;
    deckDur[mainDeck] = 0;
    await stopNativeDeck(mainDeck);
    usePlayer.setState({ position: 0, duration: 0, buffered: 0, buffering: false, error: null });
    updateMediaSession(null, false, 0);
    return;
  }
  // Stop the outgoing song as soon as the queue selection changes. Stream resolution can take
  // time, and leaving the old deck playing during that wait makes Next feel delayed.
  pendingSeekSync = null;
  void pauseNativeDeck(mainDeck);
  loadedId = null;
  mainPlaying = false;
  historyForId = null;
  glides.clear();
  retryCount = 0;
  retriedAt = -Infinity;
  pendingSeek = usePlayer.getState().position;
  usePlayer.setState({ position: 0, buffered: 0, buffering: true, error: null, duration: track.duration || 0 });
  const promise = loadUrl(track, autoplay, false).finally(() => {
    if (loadingTask?.promise === promise) loadingTask = null;
  });
  loadingTask = { id: track.id, promise };
  await promise;
  const st = usePlayer.getState();
  if (st.queue[st.index]?.id === track.id) {
    // Run native track analysis after the deck has loaded/started so codec decode
    // doesn't contend with initial file open & playback startup.
    if (loadedId === track.id) analyse(track);
    prefetchLoudness(upNext(st));
  }
}

async function loadUrl(track: Track, autoplay: boolean, forceRotate: boolean): Promise<void> {
  if (!initialized) return;
  const seq = ++loadSeq;
  try {
    const local = resolveLocalAudioSource(track);
    const useLocal =
      track.id.startsWith("local:") || (local !== null && !(forceRotate && local.kind === "downloaded"));
    if (useLocal) {
      const src = local?.uri ?? null;
      if (seq !== loadSeq) return;
      if (!src) throw new Error(LOCAL_MISSING);
      levelLocal(track);
      refreshVolumes();
      const trim = silenceEdges(track.id);
      const startAt = pendingSeek > 0 ? pendingSeek : trim && trim.head > 0.05 ? trim.head : 0;
      pendingSeek = 0;
      deckUri[mainDeck] = src;
      deckEnded[mainDeck] = false;
      deckPos[mainDeck] = startAt;
      deckDur[mainDeck] = track.duration || 0;
      await loadNativeDeck(mainDeck, src, {}, startAt);
      if (seq !== loadSeq) return;
      loadedId = track.id;
      applySpeed();
      const shouldPlay = usePlayer.getState().playing && (autoplay || loadedId === track.id);
      updateMediaSession(track, shouldPlay, startAt);
      if (shouldPlay) {
        await playNativeDeck(mainDeck);
        onStartedPlaying(track);
      } else {
        usePlayer.setState({ buffering: false });
      }
      if (trim && trim.tail > 0.05 && usePlayer.getState().playing) armSilenceTail(trim.tail);
      return;
    }

    if (forceRotate) retryStream(track.id);
    const resolved = await resolveStream(
      track.id,
      forceRotate,
      STREAM_MAX_KBPS[useSettings.getState().streamingQuality]
    );
    const cur = usePlayer.getState().queue[usePlayer.getState().index];
    if (cur?.id !== track.id || seq !== loadSeq) {
      if (seq === loadSeq) usePlayer.setState({ buffering: false });
      return;
    }
    if (resolved.lufs != null) setLoudness(track.id, resolved.lufs);

    refreshVolumes();
    const trim = silenceEdges(track.id);
    const startAt = pendingSeek > 0 ? pendingSeek : trim && trim.head > 0.05 ? trim.head : 0;
    pendingSeek = 0;
    deckUri[mainDeck] = resolved.url;
    deckEnded[mainDeck] = false;
    deckPos[mainDeck] = startAt;
    deckDur[mainDeck] = track.duration || 0;
    await loadNativeDeck(mainDeck, resolved.url, resolved.headers ?? STREAM_HEADERS, startAt);
    if (seq !== loadSeq) return;
    loadedId = track.id;
    applySpeed();
    const shouldPlay = usePlayer.getState().playing && (autoplay || loadedId === track.id);
    updateMediaSession(track, shouldPlay, startAt);
    if (shouldPlay) {
      await playNativeDeck(mainDeck);
      onStartedPlaying(track);
    } else {
      usePlayer.setState({ buffering: false });
    }
    if (trim && trim.tail > 0.05 && usePlayer.getState().playing) armSilenceTail(trim.tail);
  } catch (err) {
    const cur = usePlayer.getState().queue[usePlayer.getState().index];
    if (cur?.id !== track.id || seq !== loadSeq) {
      if (seq === loadSeq) usePlayer.setState({ buffering: false });
      return;
    }
    handleFailure(track, err, forceRotate);
  }
}

function onStartedPlaying(cur: Track): void {
  mainPlaying = true;
  usePlayer.getState()._setBuffering(false);
  consecutiveFailures = 0;
  localMissingToasted = false;
  if (historyForId !== cur.id) {
    historyForId = cur.id;
    useLibrary.getState().pushHistory(cur);
    accum = { id: cur.id, clientEventId: createClientEventId(), playedMs: 0, pendingMs: 0, lastPos: deckPos[mainDeck] };
    emitPlayEvent("start", cur, deckPos[mainDeck], 0, 0);
  } else {
    emitPlayEvent("resume", cur, deckPos[mainDeck], (accum?.playedMs ?? 0) / 1000, 0);
  }
}

function handleFailure(track: Track, err?: unknown, alreadyRotated = false): void {
  const errMsg = err instanceof Error ? err.message : String(err ?? "unknown error");
  console.warn(`[GAAN] playback failure for ${track.id}:`, errMsg);
  const state = usePlayer.getState();
  if (state.queue[state.index]?.id !== track.id) {
    usePlayer.setState({ buffering: false });
    return;
  }
  usePlayer.setState({ buffering: false });
  if (!state.playing) return;
  const deckAt = deckPos[mainDeck];
  const at = deckAt > 1 ? deckAt : state.position;
  // Retry when a track hasn't exhausted stream client rotation yet (e.g. ExoPlayer HTTP 403 Source error).
  const maxRetries = errMsg.includes("Source error") ? 2 : 1;
  const retryable = !alreadyRotated && (retryCount < maxRetries || at - retriedAt > 30);
  if (retryable && !(err instanceof Error && err.message.startsWith("Stream resolution failed:"))) {
    retryCount += 1;
    retriedAt = at;
    pendingSeek = at;
    usePlayer.setState({ buffering: true });
    void loadUrl(track, true, true);
    return;
  }
  if (inRoom()) {
    console.warn(`[GAAN] playback failed for ${track.id} (in a room)`, err);
    useUI.getState().toast(`Couldn't play "${shortTitle(track.title)}" on this device. The room plays on.`, "error");
    stopHere({ until: "next song", song: track.id }, () => usePlayer.getState().setPlaying(false));
    return;
  }
  consecutiveFailures += 1;
  const local = resolveLocalAudioSource(track);
  const isLocal = local?.kind === "local" || track.id.startsWith("local:");
  const unreadable = isLocal && !(err instanceof Error && err.message === LOCAL_MISSING);
  const localGoneMsg = unreadable
    ? `Couldn't play "${shortTitle(track.title)}": GAAN can't play this file's format.`
    : `Couldn't play "${track.title}" — its local file can't be reached on this device. Re-add the folder in Local Music to relink your songs.`;
  if (state.playing && consecutiveFailures <= MAX_SKIPS) {
    if (isLocal) {
      if (!localMissingToasted) {
        localMissingToasted = true;
        useUI.getState().toast(localGoneMsg, "warning", 7000);
      }
    } else {
      useUI.getState().toast(`Couldn't play "${shortTitle(track.title)}" — skipping`, "error");
    }
    state.next(false);
  } else {
    usePlayer.setState({ playing: false, error: "Playback failed" });
    if (isLocal) {
      localMissingToasted = false;
      useUI.getState().toast(localGoneMsg, "warning", 7000);
    } else {
      useUI.getState().toast(`Couldn't play "${shortTitle(track.title)}"`, "error");
    }
  }
}

export async function listOutputDevices(): Promise<OutputDeviceChoice[]> {
  return nativeDevicesToChoices(await listAudioOutputDevices());
}

export async function setOutputDevice(deviceId: string): Promise<boolean> {
  const ok = await selectAudioOutputDevice(deviceId);
  if (ok) useSettings.getState().setAudioSinkId(deviceId);
  return ok;
}

export function initAudioEngine(): void {
  if (initialized) return;
  initialized = true;
  appState = (
    AppState.currentState && AppState.currentState !== "unknown" ? AppState.currentState : "active"
  ) as AppStateStatus;
  if (!hasNativeAudio() && typeof __DEV__ !== "undefined" && __DEV__) {
    console.warn("[GAAN] GaanAudio native module is unavailable; audio requires the Dev Client or APK build.");
  }
  applyDeckVolumes(1, 0);
  applySpeed();
  applySkipSilence();
  applyEq();

  /* Track AppState so we can gate progress events and refresh position on foreground. */
  AppState.addEventListener("change", (next: AppStateStatus) => {
    const prev = appState;
    appState = next;
    // When the app returns to the foreground, native progress ticks may have been
    // missed while backgrounded. Estimate the current position from elapsed time
    // and push it into the player store so the now playing screen updates.
    if (prev !== "active" && next === "active") {
      void refreshPositionOnForeground();
    }
  });

  const tap = createMediaKeyTap(
    {
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      },
    },
    {
      single: (kind) => usePlayer.getState().setPlaying(kind === "play"),
      multi: () => usePlayer.getState().next(true),
    }
  );

  subscribeAudioEvent<PlaybackProgressEvent>("onProgress", (ev) => {
    // Ignore progress ticks while the app is backgrounded — native ticks may be
    // delayed or dropped, and we don't want stale position updates queued up.
    if (appState !== "active") return;
    const d = ev.deck;
    if (d !== "A" && d !== "B") return;
    deckPos[d] = ev.position;
    if (ev.duration > 0) deckDur[d] = ev.duration;
    if (d !== mainDeck) return;
    const state = usePlayer.getState();
    const cur = state.queue[state.index];
    // Ignore late ticks from the outgoing item while its replacement is resolving/loading.
    if (!cur || loadedId !== cur.id) return;
    const pending = pendingSeekSync;
    if (pending?.deck === d) {
      if (Math.abs(ev.position - pending.target) <= 1.25) {
        pendingSeekSync = null;
      } else if (nowMs() - pending.at < 1800) {
        // Native players may emit one or more old-position ticks before applying the seek.
        return;
      } else {
        pendingSeekSync = null;
      }
    }
    usePlayer.getState()._setTime(ev.position, ev.duration > 0 ? ev.duration : undefined);
    lastProgressTickMs = nowMs();
    usePlayer.getState()._setBuffering(false);
    if (cur) {
      accumulate(cur.id, ev.position);
      if (!cur.duration && ev.duration > 0 && loadedId === cur.id) analyse(cur);
    }
    maybeArmTransition();
  });

  subscribeAudioEvent<{ deck: DeckId }>("onEnded", (ev) => {
    if (ev.deck === "A" || ev.deck === "B") deckEnded[ev.deck] = true;
    if (ev.deck === mainDeck) onTrackEnded();
  });

  subscribeAudioEvent<{ deck: DeckId; message?: string }>("onError", (ev) => {
    if (ev.deck !== mainDeck) {
      const toId = fade?.toId ?? armed?.toId;
      if (toId) {
        failedBlend = { fromId: loadedId, toId };
        abortFade(false);
      }
      return;
    }
    const cur = usePlayer.getState().queue[usePlayer.getState().index];
    if (!cur || loadedId !== cur.id) return;
    handleFailure(cur, new Error(ev.message || "Native deck error"));
  });

  subscribeAudioEvent<RemoteMediaActionEvent>("onRemoteAction", (a) => {
    switch (a.action) {
      case "play":
        tap.press("play");
        break;
      case "pause":
        tap.press("pause");
        break;
      case "toggle":
        usePlayer.getState().toggle();
        break;
      case "previous":
        tap.cancelPending();
        usePlayer.getState().prev();
        break;
      case "next":
        tap.cancelPending();
        usePlayer.getState().next(true);
        break;
      case "stop":
        tap.cancelPending();
        usePlayer.getState().setPlaying(false);
        break;
      case "seek":
        tap.cancelPending();
        if (typeof a.seekTime === "number") usePlayer.getState().seek(a.seekTime);
        break;
      case "resumeRequested":
        tap.press("play");
        break;
    }
  });

  subscribeAudioEvent<FftBinsEvent>("onFftBins", (ev) => {
    if (Array.isArray(ev.bins) && ev.bins.length) useSpectrumBins.setState({ bins: ev.bins.slice(0, 32) });
  });

  let prevHadExternal = false;
  subscribeAudioEvent("onDeviceChange", () => {
    void listAudioOutputDevices().then((devices) => {
      const hasExternal = devices.some((d) => d.active && (d.type === "bluetooth" || d.type === "wired"));
      if (prevHadExternal && !hasExternal && usePlayer.getState().playing) {
        stopHere({ until: "play" }, () => usePlayer.getState().setPlaying(false));
      }
      prevHadExternal = hasExternal;
    });
  });

  usePlayer.subscribe((state, prev) => {
    if (!initialized) return;
    const cur = state.queue[state.index] ?? null;
    const prevCur = prev.queue[prev.index] ?? null;

    if (cur?.id !== prevCur?.id || (state.queue === prev.queue && state.index !== prev.index)) {
      if (advancingToId && cur && advancingToId === cur.id) return;
      if (fade && cur && cur.id === fade.toId) {
        completeTransition("outgoing-ended", state.index);
        return;
      }
      abortFade(false);
      stopPpRamp();
      flushAccum("stop");
      void loadTrack(cur, state.playing);
      return;
    }

    const blendTo = fade?.toId ?? armed?.toId;
    if (blendTo && (state.seekNonce !== prev.seekNonce || upNext(state)?.id !== blendTo)) {
      abortFade(false);
    }

    if (state.queue !== prev.queue && cur && cur.id === prevCur?.id && state.position === 0 && prev.position > 3) {
      deckPos[mainDeck] = 0;
      void seekNativeDeck(mainDeck, 0);
    }

    if (state.queue !== prev.queue && cur && loadedId === cur.id) {
      const following = upNext(state);
      if (following && following.id !== upNext(prev)?.id) prefetchLoudness(following);
    }

    if (state.playing !== prev.playing) {
      if (state.playing) {
        const f = fade;
        if (f && f.pausedAt != null) {
          fade = { ...f, startTs: f.startTs + (nowMs() - f.pausedAt), pausedAt: null };
          if (deckUri[standbyDeck()]) void playNativeDeck(standbyDeck());
        }
        if (loadedId === cur?.id && deckUri[mainDeck]) {
          void playNativeDeck(mainDeck);
          if (cur) onStartedPlaying(cur);
          if (!fade) startPpRamp(1);
          updateMediaSession(cur, true);
        } else if (cur) {
          stopPpRamp();
          void loadTrack(cur, true);
        }
      } else {
        mainPlaying = false;
        flushAccum("pause");
        const f = fade;
        if (f) {
          stopPpRamp();
          void pauseNativeDeck(mainDeck);
          f.pausedAt = nowMs();
          void pauseNativeDeck(standbyDeck());
          const t = Math.min(1, Math.max(0, (f.pausedAt - f.startTs) / f.durMs));
          const theta = t * (Math.PI / 2);
          applyDeckVolumes(Math.cos(theta), Math.sin(theta));
        } else {
          startPpRamp(0);
        }
        if (state.position === 0 && state.duration === 0) disarmSilenceTail();
        updateMediaSession(cur, false);
      }
    }

    refreshVolumes();

    if (state.seekNonce !== prev.seekNonce) {
      disarmSilenceTail();
      deckPos[mainDeck] = state.position;
      pendingSeekSync = { deck: mainDeck, target: state.position, at: nowMs() };
      void seekNativeDeck(mainDeck, state.position);
      if (cur) emitPlayEvent("progress", cur, state.position, (accum?.playedMs ?? 0) / 1000, 0);
      const edges = silenceEdges(cur?.id);
      if (edges && edges.tail > 0.05 && state.playing) armSilenceTail(edges.tail);
      updateMediaSession(cur, state.playing, state.position);
    }
  });

  useSettings.subscribe((st, prev) => {
    if (st.playbackSpeed !== prev.playbackSpeed) applySpeed();
    if (st.skipSilence !== prev.skipSilence) applySkipSilence();
    if (st.audioSinkId !== prev.audioSinkId) void selectAudioOutputDevice(st.audioSinkId || "");
    if (st.eqEnabled !== prev.eqEnabled || st.eqGains !== prev.eqGains || st.eqAutoHeadroom !== prev.eqAutoHeadroom) {
      applyEq();
    }
    if (st.loudnessLevel !== prev.loudnessLevel) {
      glides.clear();
      refreshVolumes();
    }
  });

  useRoom.subscribe((s, prev) => {
    if (!s.view.state === !prev.view.state) return;
    applySpeed();
    applySkipSilence();
    if (s.view.state && (fade || armed)) abortFade(false);
  });

  useSleepTimer.subscribe((s, prev) => {
    if (s.level !== prev.level) refreshVolumes();
    if (s.endOfSong && !prev.endOfSong && (fade || armed)) abortFade(false);
  });
}

export function getMeasuredPositionSec(): number {
  const fallback = usePlayer.getState().position;
  const raw = deckUri[mainDeck] ? deckPos[mainDeck] : fallback;
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/* When the app returns to the foreground, estimate the current playback position
 * from elapsed time since the last native tick and push it into the player store.
 * This ensures the now playing screen / SeekBar updates immediately instead of
 * showing a frozen position after the app was backgrounded. */
async function refreshPositionOnForeground(): Promise<void> {
  const state = usePlayer.getState();
  const cur = state.queue[state.index] ?? null;
  if (!cur || !state.playing || state.position <= 0) return;
  const last = deckPos[mainDeck];
  if (!Number.isFinite(last) || last <= 0) return;
  const elapsedSec = (nowMs() - lastProgressTickMs) / 1000;
  const estimated = Math.min(last + elapsedSec, state.duration || last);
  usePlayer.getState()._setTime(estimated, state.duration);
  deckPos[mainDeck] = estimated;
  updateMediaSession(cur, true, estimated);
}

/* Timestamp of the last processed onProgress tick, used to estimate position
 * after the app returns from the background. */
let lastProgressTickMs = nowMs();

export function engineBoot(): void {
  initAudioEngine();
  const state = usePlayer.getState();
  const cur = state.queue[state.index] ?? null;
  if (cur) void loadTrack(cur, false);
}

export function useOutputDevices(): { devices: OutputDeviceChoice[]; refresh: () => Promise<void> } {
  const [devices, setDevices] = useState<OutputDeviceChoice[]>([]);
  const refresh = async () => {
    setDevices(await listOutputDevices());
  };
  useEffect(() => {
    void refresh();
    const off = subscribeAudioEvent("onDeviceChange", () => void refresh());
    return off;
  }, []);
  return { devices, refresh };
}
