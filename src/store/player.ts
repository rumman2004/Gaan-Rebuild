/**
 * Player Store — ported from SOURCE src/stores/player.ts.
 * Queue management, deterministic seeded shuffle + unshuffle order tracking,
 * AutoPlay suggestion tail isolation, repeat modes, and seamless blend handoff.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { coalescedStorage } from "../services/storage";
import type { Track } from "../types";
import { seededShuffle } from "../utils/seeded";

export type RepeatMode = "off" | "all" | "one";
export const HISTORY_KEEP = 80;
export const HISTORY_CAP = 120;

let seedSeq = 0;
function randomSeed(): number {
  seedSeq = (seedSeq + 1) >>> 0;
  return (Date.now() ^ (Math.random() * 0xffffffff) ^ (seedSeq * 2654435761)) >>> 0;
}

export function isRadioSeed(id: string | undefined | null): boolean {
  return Boolean(id && !id.startsWith("local:"));
}

export function autoplayTail(s: { queue: readonly Track[]; index: number; autoplayCount: number }): number {
  if (!s.queue.length || s.autoplayCount <= 0) return 0;
  const after = Math.max(0, s.queue.length - s.index - 1);
  return Math.min(s.autoplayCount, after);
}

export function autoplayContinues(queue: readonly Track[], repeat: RepeatMode): boolean {
  if (repeat === "all") return false;
  const last = queue[queue.length - 1];
  return Boolean(last && isRadioSeed(last.id) && !last.episode);
}

function orderFrom(tracks: readonly Track[], start: number): string[] {
  return [...tracks.slice(start), ...tracks.slice(0, start)].map((t) => t.id);
}

function fromPlaying(order: readonly string[], s: { queue: readonly Track[]; index: number; autoplayCount: number }): string[] {
  const { from, own } = placesIn(order, s);
  const k = own ? from : from + 1;
  const cycle = [...order.slice(k), ...order.slice(0, k)];
  return own ? cycle : [s.queue[s.index].id, ...cycle];
}

function placesIn(
  order: readonly string[],
  s: { queue: readonly Track[]; index: number; autoplayCount: number }
): { from: number; own: boolean; at: number[]; spare: number[] } {
  const end = s.queue.length - autoplayTail(s);
  const first = new Map<string, number>();
  const left = new Map<string, number>();
  order.forEach((id, p) => {
    if (!first.has(id)) first.set(id, p);
    left.set(id, (left.get(id) ?? 0) + 1);
  });
  let j = Math.min(s.index, s.queue.length - 1);
  while (j >= 0 && !first.has(s.queue[j].id)) j--;
  const from = j < 0 ? -1 : first.get(s.queue[j].id)!;
  const own = j === s.index;
  if (own) left.set(s.queue[j].id, left.get(s.queue[j].id)! - 1);
  const free = new Map<string, number[]>();
  for (let k = 1; k <= order.length; k++) {
    const p = (from + k) % order.length;
    const n = left.get(order[p]) ?? 0;
    if (n <= 0) continue;
    left.set(order[p], n - 1);
    const list = free.get(order[p]);
    if (list) list.push(p);
    else free.set(order[p], [p]);
  }
  const at = s.queue.slice(s.index + 1, end).map((t) => free.get(t.id)?.shift() ?? -1);
  return { from, own, at, spare: [...free.values()].flat() };
}

function reorder(order: readonly string[], drop: ReadonlySet<number>, ids: readonly string[], after: number): string[] {
  const out = after < 0 ? [...ids] : [];
  order.forEach((id, p) => {
    if (!drop.has(p)) out.push(id);
    if (p === after) out.push(...ids);
  });
  return out;
}

function shuffledUpcoming(s: { queue: readonly Track[]; index: number; autoplayCount: number }): Track[] {
  const tail = autoplayTail(s);
  const firstSuggestion = s.queue.length - tail;
  const before = s.queue.slice(0, s.index + 1);
  const own = s.queue.slice(s.index + 1, firstSuggestion);
  const suggestions = s.queue.slice(firstSuggestion);
  return [...before, ...seededShuffle(own, randomSeed()), ...suggestions];
}

function inYourOrder(
  s: { queue: readonly Track[]; index: number; autoplayCount: number },
  order: readonly string[]
): Track[] {
  const end = s.queue.length - autoplayTail(s);
  const { from, at } = placesIn(order, s);
  const n = order.length;
  const rank = (p: number): number => (p < 0 ? n : (p - from - 1 + n) % n);
  const upcoming = s.queue
    .slice(s.index + 1, end)
    .map((t, k) => ({ t, r: rank(at[k]) }))
    .sort((a, b) => a.r - b.r)
    .map((u) => u.t);
  return [...s.queue.slice(0, s.index + 1), ...upcoming, ...s.queue.slice(end)];
}

function wrapSeed(queue: readonly Track[]): number {
  return queue.reduce((acc, t, i) => (acc ^ (t.id.charCodeAt(0) * (i + 17))) >>> 0, queue.length * 2654435761) >>> 0;
}

export function nextPass(queue: readonly Track[], lastId?: string): Track[] {
  if (queue.length <= 1) return [...queue];
  const last = lastId ?? queue[queue.length - 1]?.id;
  let shuffled = seededShuffle(queue, wrapSeed(queue));
  if (shuffled.length > 1 && shuffled[0].id === last) {
    const swapIdx = shuffled.findIndex((t, i) => i > 0 && t.id !== last);
    if (swapIdx > 0) {
      shuffled = [...shuffled];
      const [picked] = shuffled.splice(swapIdx, 1);
      shuffled.unshift(picked);
    }
  }
  return shuffled;
}

export function upNext(s: {
  queue: readonly Track[];
  index: number;
  repeat: RepeatMode;
  shuffle: boolean;
}): Track | null {
  if (!s.queue.length) return null;
  if (s.index + 1 < s.queue.length) return s.queue[s.index + 1] ?? null;
  if (s.repeat !== "all") return null;
  return s.shuffle ? nextPass(s.queue)[0] ?? null : s.queue[0] ?? null;
}

function advance(s: {
  queue: Track[];
  index: number;
  repeat: RepeatMode;
  shuffle: boolean;
}): { queue: Track[]; index: number } {
  if (s.index + 1 < s.queue.length) return { queue: s.queue, index: s.index + 1 };
  if (s.repeat === "all" && s.queue.length > 0) {
    if (s.shuffle) return { queue: nextPass(s.queue), index: 0 };
    return { queue: s.queue, index: 0 };
  }
  return { queue: s.queue, index: s.index };
}

export interface PlayerState {
  queue: Track[];
  index: number;
  playing: boolean;
  buffering: boolean;
  position: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  seekNonce: number;
  error: string | null;
  autoplayCount: number;
  awaitingAutoplay: boolean;
  contextId: number;
  playingFrom: string | null;
  unshuffled: string[] | null;
  blendInto: Track | null;

  current(): Track | null;
  playQueue(tracks: Track[], startIndex?: number, from?: string): void;
  playTrack(track: Track): void;
  jumpTo(i: number): void;
  addToQueue(tracks: Track | Track[], playNext?: boolean): number;
  moveUpcoming(from: number, to: number): void;
  removeAt(i: number): void;
  clearUpcoming(): void;
  appendAutoplay(incoming: Track[]): void;
  dropAutoplay(): void;
  stopAwaiting(): void;
  next(manual?: boolean): void;
  finishBlend(id: string, position: number): boolean;
  prev(): void;
  toggle(): void;
  setPlaying(playing: boolean): void;
  seek(sec: number): void;
  setVolume(v: number): void;
  toggleMute(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  _setTime(position: number, duration?: number): void;
  _setBuffered(buffered: number): void;
  _setBuffering(buffering: boolean): void;
  _setError(error: string | null): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => ({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      position: 0,
      duration: 0,
      buffered: 0,
      volume: 0.8,
      muted: false,
      shuffle: false,
      repeat: "off",
      seekNonce: 0,
      error: null,
      autoplayCount: 0,
      awaitingAutoplay: false,
      contextId: 0,
      playingFrom: null,
      unshuffled: null,
      blendInto: null,

      current() {
        const { queue, index } = get();
        return queue[index] ?? null;
      },

      playQueue(tracks, startIndex = 0, from) {
        if (!tracks.length) return;
        const start = clamp(startIndex, 0, tracks.length - 1);
        const shuffle = get().shuffle;
        set({
          queue: shuffle
            ? [tracks[start], ...seededShuffle([...tracks.slice(0, start), ...tracks.slice(start + 1)], randomSeed())]
            : tracks,
          index: shuffle ? 0 : start,
          unshuffled: shuffle ? orderFrom(tracks, start) : null,
          playing: true,
          position: 0,
          error: null,
          autoplayCount: 0,
          awaitingAutoplay: false,
          contextId: get().contextId + 1,
          playingFrom: from ?? null,
        });
      },

      playTrack(track) {
        const { queue, index } = get();
        const at = queue.findIndex((t, i) => i >= index && t.id === track.id);
        if (queue.length && at >= 0) {
          set({ index: at, playing: true, position: 0, error: null, awaitingAutoplay: false });
          return;
        }
        const own = queue.slice(0, queue.length - autoplayTail(get()));
        const at2 = own.length ? index + 1 : 0;
        set({
          queue: [...own.slice(0, at2), track, ...own.slice(at2)],
          index: at2,
          playing: true,
          position: 0,
          error: null,
          autoplayCount: 0,
          awaitingAutoplay: false,
          contextId: get().contextId + 1,
          playingFrom: null,
        });
      },

      jumpTo(i) {
        if (i < 0 || i >= get().queue.length) return;
        set({ index: i, playing: true, position: 0, error: null, awaitingAutoplay: false });
      },

      addToQueue(tracks, playNext = false) {
        const seenIn = new Set<string>();
        const list = (Array.isArray(tracks) ? tracks : [tracks]).filter((t) => !seenIn.has(t.id) && seenIn.add(t.id));
        if (!list.length) return 0;
        const { queue, index, awaitingAutoplay, shuffle, unshuffled } = get();
        if (!queue.length) {
          set({
            queue: shuffle ? [list[0], ...seededShuffle(list.slice(1), randomSeed())] : list,
            unshuffled: shuffle ? list.map((t) => t.id) : null,
            index: 0,
            playing: false,
            position: 0,
            autoplayCount: 0,
          });
          return list.length;
        }
        let tail = autoplayTail(get());
        const ownUpcoming = new Set(queue.slice(index + 1, queue.length - tail).map((t) => t.id));
        const add = playNext ? list : list.filter((t) => !ownUpcoming.has(t.id));
        if (!add.length) return 0;
        const addIds = new Set(add.map((t) => t.id));
        const firstSuggestion = queue.length - tail;
        let adopted = 0;
        const q = queue.filter((t, j) => {
          if (j <= index || !addIds.has(t.id)) return true;
          if (j >= firstSuggestion) {
            adopted++;
            return false;
          }
          return false;
        });
        tail -= adopted;
        const at = playNext ? index + 1 : q.length - tail;
        let order = unshuffled;
        if (shuffle && unshuffled) {
          const base = fromPlaying(unshuffled, get());
          const { at: places, spare } = placesIn(base, get());
          const drop = new Set(spare.filter((p) => addIds.has(base[p])));
          if (playNext) places.forEach((p, k) => p >= 0 && addIds.has(queue[index + 1 + k].id) && drop.add(p));
          order = reorder(base, drop, playNext ? add.map((t) => t.id) : [], 0);
        }
        set({ queue: [...q.slice(0, at), ...add, ...q.slice(at)], autoplayCount: tail, unshuffled: order });
        if (awaitingAutoplay) set({ index: at, playing: true, position: 0, error: null, awaitingAutoplay: false });
        return add.length;
      },

      moveUpcoming(from, to) {
        const s = get();
        const tail = autoplayTail(s);
        const firstSuggestion = s.queue.length - tail;
        if (from <= s.index || from >= s.queue.length) return;
        const [lo, hi] =
          from < firstSuggestion ? [s.index + 1, firstSuggestion - 1] : [firstSuggestion, s.queue.length - 1];
        const at = Math.min(Math.max(to, lo), hi);
        if (at === from) return;
        const q = [...s.queue];
        q.splice(at, 0, ...q.splice(from, 1));
        let order = s.unshuffled;
        if (s.shuffle && order && from < firstSuggestion) {
          const base = fromPlaying(order, s);
          const { at: places, spare } = placesIn(base, s);
          const id = s.queue[from].id;
          const drop = new Set([places[from - s.index - 1], ...spare.filter((p) => base[p] === id)]);
          const after = at === s.index + 1 ? 0 : places[(at < from ? at - 1 : at) - s.index - 1];
          order = reorder(base, drop, after >= 0 ? [id] : [], after);
        }
        set({ queue: q, autoplayCount: tail, unshuffled: order });
      },

      removeAt(i) {
        const s = get();
        const { queue, index } = s;
        if (i < 0 || i >= queue.length) return;
        const tail = autoplayTail(s);
        const q = queue.filter((_, j) => j !== i);
        let ni = index;
        if (i < index) ni = index - 1;
        else if (i === index) ni = Math.min(index, Math.max(q.length - 1, 0));
        set({
          queue: q,
          index: ni,
          autoplayCount: i >= queue.length - tail ? tail - 1 : tail,
          ...(i === index ? { position: 0 } : {}),
          ...(i === index && s.awaitingAutoplay ? { awaitingAutoplay: false, playing: false } : {}),
        });
      },

      clearUpcoming() {
        const s = get();
        const tail = autoplayTail(s);
        set({ queue: [...s.queue.slice(0, s.index + 1), ...s.queue.slice(s.queue.length - tail)], autoplayCount: tail });
      },

      appendAutoplay(incoming) {
        const s = get();
        const present = new Set(s.queue.slice(s.index).map((t) => t.id));
        const tracks = incoming.filter((t) => !present.has(t.id) && present.add(t.id));
        if (!tracks.length) return;
        const tail = autoplayTail(s);
        const cut = Math.max(0, s.index - HISTORY_KEEP);
        const queue = [...s.queue.slice(cut), ...tracks];
        const index = s.index - cut;
        if (s.awaitingAutoplay) {
          set({
            queue,
            index: queue.length - tracks.length,
            autoplayCount: tail + tracks.length,
            playing: true,
            position: 0,
            error: null,
            awaitingAutoplay: false,
          });
          return;
        }
        set({ queue, index, autoplayCount: tail + tracks.length });
      },

      dropAutoplay() {
        const s = get();
        const tail = autoplayTail(s);
        if (!tail && !s.autoplayCount && !s.awaitingAutoplay) return;
        set({
          queue: s.queue.slice(0, s.queue.length - tail),
          autoplayCount: 0,
          awaitingAutoplay: false,
          ...(s.awaitingAutoplay ? { playing: false } : {}),
        });
      },

      stopAwaiting() {
        if (get().awaitingAutoplay) set({ awaitingAutoplay: false, playing: false });
      },

      next(manual = false) {
        const s = get();
        if (!s.queue.length) {
          set({ playing: false });
          return;
        }
        if (s.index + 1 >= s.queue.length && s.repeat !== "all") {
          if (autoplayContinues(s.queue, s.repeat)) {
            set({ awaitingAutoplay: true });
            return;
          }
          if (!manual) {
            set({ playing: false, position: 0 });
            return;
          }
        }
        const to = advance(s);
        set({
          ...(to.queue !== s.queue ? { queue: to.queue } : {}),
          index: to.index,
          playing: true,
          position: 0,
          error: null,
          awaitingAutoplay: false,
        });
      },

      finishBlend(id, position) {
        const s = get();
        if (upNext(s)?.id !== id) return false;
        const to = advance(s);
        set({
          ...(to.queue !== s.queue ? { queue: to.queue } : {}),
          index: to.index,
          position,
          playing: true,
          error: null,
          awaitingAutoplay: false,
          blendInto: null,
        });
        return true;
      },

      prev() {
        if (get().position > 3) {
          set({ position: 0, seekNonce: get().seekNonce + 1 });
          return;
        }
        const s = get();
        const { queue, index } = s;
        if (!queue.length) return;
        const ni = index > 0 ? index - 1 : Math.max(0, queue.length - autoplayTail(s) - 1);
        set({ index: ni, playing: true, position: 0, error: null, awaitingAutoplay: false });
      },

      toggle() {
        if (!get().queue.length) return;
        const playing = !get().playing;
        set(playing ? { playing } : { playing, awaitingAutoplay: false });
      },

      setPlaying(playing) {
        if (playing && !get().queue.length) return;
        set(playing ? { playing } : { playing, awaitingAutoplay: false });
      },

      seek(sec) {
        const { duration } = get();
        set({
          position: clamp(sec, 0, duration > 0 ? duration : sec),
          seekNonce: get().seekNonce + 1,
        });
      },

      setVolume(v) {
        set({ volume: clamp(v, 0, 1), muted: false });
      },

      toggleMute() {
        set({ muted: !get().muted });
      },

      toggleShuffle() {
        const s = get();
        const tail = autoplayTail(s);
        if (!s.shuffle) {
          set({
            shuffle: true,
            unshuffled: orderFrom(s.queue.slice(0, s.queue.length - tail), s.index),
            queue: shuffledUpcoming(s),
            autoplayCount: tail,
          });
        } else {
          set({ shuffle: false, unshuffled: null, queue: inYourOrder(s, s.unshuffled ?? []), autoplayCount: tail });
        }
      },

      cycleRepeat() {
        const order: RepeatMode[] = ["off", "all", "one"];
        set({ repeat: order[(order.indexOf(get().repeat) + 1) % order.length] });
      },

      _setTime(position, duration) {
        const d = Number.isFinite(duration) && (duration ?? 0) > 0 ? (duration as number) : get().duration;
        set({ position, duration: d });
      },

      _setBuffered(buffered) {
        if (Math.abs(get().buffered - buffered) > 0.005) set({ buffered });
      },

      _setBuffering(buffering) {
        set({ buffering });
      },

      _setError(error) {
        set({ error });
      },
    }),
    {
      name: "player",
      storage: coalescedStorage,
      partialize: (s) =>
        ({
          queue: s.queue,
          index: s.index,
          position: s.position,
          volume: s.volume,
          muted: s.muted,
          shuffle: s.shuffle,
          repeat: s.repeat,
          autoplayCount: s.autoplayCount,
          unshuffled: s.unshuffled,
          playingFrom: s.playingFrom,
        }) as unknown as PlayerState,
      merge: (persisted, current) => {
        const s = { ...current, ...(persisted as Partial<PlayerState>) };
        if (s.shuffle && Array.isArray(s.queue) && !Array.isArray(s.unshuffled)) {
          return {
            ...s,
            unshuffled: orderFrom(s.queue.slice(0, s.queue.length - autoplayTail(s)), s.index),
            queue: shuffledUpcoming(s),
          };
        }
        return s;
      },
    }
  )
);

usePlayer.subscribe((s) => {
  if (s.playingFrom !== null && s.index >= s.queue.length - s.autoplayCount) usePlayer.setState({ playingFrom: null });
});

export function playingFromRow(s: { playing: boolean; playingFrom: string | null }): string | null {
  return s.playing ? s.playingFrom : null;
}

export function shownTrack(s: Pick<PlayerState, "blendInto" | "queue" | "index">): Track | null {
  return s.blendInto ?? s.queue[s.index] ?? null;
}

export function useTrackPlayback(id: string): "playing" | "paused" | null {
  return usePlayer((s) => (s.queue[s.index]?.id === id ? (s.playing ? "playing" : "paused") : null));
}
