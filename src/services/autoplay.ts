/**
 * Endless AutoPlay — ported from SOURCE src/lib/autoplay.ts.
 * Keeps YTM's song radio queued behind the listener's own songs with refill ahead of time.
 */
import { create } from "zustand";
import { useLibrary } from "../store/library";
import { autoplayTail, isRadioSeed, usePlayer } from "../store/player";
import { inRoom } from "../store/room";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import type { RadioPage, Track } from "../types";
import { artistKey, pickSuggestions, recordingKey, type RadioCandidate } from "../utils/radioFilter";
import { getHome, getRadio } from "./musicService";
import { playbackAudioAllowed } from "./playbackSync/audioGate";
import { readData, writeData } from "./storage";

const LOW_WATER = 5;
const MAX_TAIL = 25;
const MAX_PAGES = 3;
const RETRY_AFTER_MS = 60_000;
const OFFER_KEY = "autoplay-offered";

export const useAutoplayInfo = create<{ seedTitle: string | null; loading: boolean }>(() => ({
  seedTitle: null,
  loading: false,
}));

let generation = 0;
let inflight: Promise<void> | null = null;
let seed: Track | null = null;
let token: string | null = null;
let failedAt = 0;
let started = false;
let lastContext = -1;
let offeredFlag: boolean | null = null;

const blocked = new Set<string>();
const blockedKeys = new Set<string>();
const playedIds = new Set<string>();
const playedKeys = new Set<string>();

function addKeys(tracks: readonly Track[], ids: Set<string>, keys: Set<string>): void {
  for (const t of tracks) {
    ids.add(t.id);
    const key = recordingKey(t.title, t.artist);
    if (key) keys.add(key);
  }
}

function wantsMore(): boolean {
  const p = usePlayer.getState();
  if (!playbackAudioAllowed() || !useSettings.getState().autoplay || inRoom() || p.repeat !== "off") return false;
  const newest = p.queue[p.queue.length - 1];
  if (!isRadioSeed(newest?.id) || newest?.episode) return false;
  if (p.awaitingAutoplay) return true;
  if (!p.playing || Date.now() - failedAt < RETRY_AFTER_MS) return false;
  const tail = autoplayTail(p);
  const ownLeft = p.queue.length - tail - p.index - 1;
  return ownLeft <= 1 && tail < LOW_WATER;
}

function radio(id: string, next?: string | null): Promise<RadioPage | null> {
  return getRadio(id, next ?? undefined).catch(() => null);
}

async function fetchBatch(gen: number): Promise<Track[]> {
  const p = usePlayer.getState();
  const excludeIds = new Set([...playedIds, ...blocked]);
  const excludeKeys = new Set([...playedKeys, ...blockedKeys]);
  addKeys(p.queue, excludeIds, excludeKeys);
  if (useSettings.getState().dontRepeatSuggestions) {
    for (const t of useLibrary.getState().history) excludeIds.add(t.id);
  }
  const limit = MAX_TAIL - autoplayTail(p);
  const pick = (tracks: RadioCandidate[], seedArtist?: string): Track[] =>
    pickSuggestions(tracks, { excludeIds, excludeKeys, seedArtist, limit });

  const newest = p.queue[p.queue.length - 1];
  if (!seed || !token) {
    seed = newest;
    token = null;
  }
  useAutoplayInfo.setState({ seedTitle: seed.title });
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await radio(seed.id, token);
    if (gen !== generation) return [];
    token = res?.next ?? null;
    if (!res) break;
    const picked = pick(res.tracks, res.seed?.artistId || artistKey(res.seed?.artist ?? seed.artist));
    if (picked.length) return picked;
    if (!token) break;
  }

  const cur = p.queue[p.index];
  if (cur && cur.id !== seed.id && isRadioSeed(cur.id)) {
    seed = cur;
    useAutoplayInfo.setState({ seedTitle: cur.title });
    const res = await radio(cur.id);
    if (gen !== generation) return [];
    token = res?.next ?? null;
    const picked = res ? pick(res.tracks, res.seed?.artistId || artistKey(cur.artist)) : [];
    if (picked.length) return picked;
  }

  useAutoplayInfo.setState({ seedTitle: null });
  const shelves = await getHome().catch(() => null);
  if (gen !== generation) return [];
  const pool: Track[] = [];
  for (const shelf of shelves ?? []) {
    for (const item of shelf.items ?? []) if (item.kind === "track" && item.track) pool.push(item.track);
  }
  return pick(pool).slice(0, 10);
}

function refill(): Promise<void> {
  if (inflight) return inflight;
  const gen = generation;
  inflight = (async () => {
    useAutoplayInfo.setState({ loading: true });
    try {
      const batch = await fetchBatch(gen);
      if (gen !== generation) return;
      if (batch.length) {
        failedAt = 0;
        usePlayer.getState().appendAutoplay(batch);
        return;
      }
      failedAt = Date.now();
      giveUp();
    } catch {
      if (gen === generation) {
        failedAt = Date.now();
        giveUp();
      }
    } finally {
      inflight = null;
      useAutoplayInfo.setState({ loading: false });
      if (gen !== generation && wantsMore()) void refill();
    }
  })();
  return inflight;
}

function giveUp(): void {
  useAutoplayInfo.setState({ seedTitle: null });
  const p = usePlayer.getState();
  if (!p.awaitingAutoplay) return;
  p.stopAwaiting();
  useUI.getState().toast("AutoPlay couldn't find more songs right now", "info");
}

function reset(): void {
  generation += 1;
  seed = null;
  token = null;
  failedAt = 0;
  useAutoplayInfo.setState({ seedTitle: null });
}

export function dontPlay(index: number): void {
  const p = usePlayer.getState();
  const track = p.queue[index];
  if (!track) return;
  blocked.add(track.id);
  const key = recordingKey(track.title, track.artist);
  if (key) blockedKeys.add(key);
  p.removeAt(index);
}

function maybeOffer(): void {
  if (useSettings.getState().autoplay || offeredFlag === true || inRoom()) return;
  if (useUI.getState().dialog) return;
  markOffered();
  useUI.getState().openDialog({
    title: "Keep the music going?",
    body: "When your songs run out, AutoPlay keeps playing music like what you just heard. You can turn it off anytime in Settings.",
    confirmLabel: "Turn on AutoPlay",
    cancelLabel: "Not now",
    onConfirm: () => {
      useSettings.getState().setAutoplay(true);
      usePlayer.getState().next(false);
    },
  });
}

function markOffered(): void {
  offeredFlag = true;
  void writeData(OFFER_KEY, { offered: true }).catch(() => undefined);
}

export function initAutoplay(): void {
  if (started) return;
  started = true;
  void readData(OFFER_KEY)
    .then((v: any) => {
      if (offeredFlag === null) offeredFlag = Boolean(v?.offered);
    })
    .catch(() => undefined);

  if (!useSettings.getState().autoplay || usePlayer.getState().repeat !== "off") {
    usePlayer.getState().dropAutoplay();
  }

  usePlayer.subscribe((s, prev) => {
    const cur = s.queue[s.index];
    if (cur && cur.id !== prev.queue[prev.index]?.id) addKeys([cur], playedIds, playedKeys);
    if (s.contextId !== lastContext) {
      lastContext = s.contextId;
      reset();
    }
    if (s.repeat !== prev.repeat && s.repeat !== "off") {
      reset();
      const waiting = s.awaitingAutoplay;
      usePlayer.getState().dropAutoplay();
      if (waiting && s.repeat === "all") usePlayer.getState().next(false);
      return;
    }
    if (
      prev.playing &&
      !s.playing &&
      !s.error &&
      s.position === 0 &&
      prev.duration > 0 &&
      prev.position >= prev.duration - 15 &&
      s.queue.length > 0 &&
      s.index === s.queue.length - 1 &&
      isRadioSeed(s.queue[s.index]?.id)
    ) {
      maybeOffer();
    }
    if (wantsMore()) void refill();
  });

  useSettings.subscribe((s, prev) => {
    if (s.autoplay === prev.autoplay) return;
    markOffered();
    reset();
    if (!s.autoplay) usePlayer.getState().dropAutoplay();
    else if (wantsMore()) void refill();
  });
}
