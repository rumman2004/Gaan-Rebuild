/**
 * Listen-Together Room Controller — mobile port of SOURCE src/lib/rooms.ts.
 * Syncs player transitions, 600ms clock lead anchor, 5s drift check, and queue stash/unstash.
 */
import { usePlayer, type RepeatMode } from "../store/player";
import { inRoom, stoppingHere, useRoom, type LocalStop } from "../store/room";
import { errorMessage } from "../store/spotify";
import { useUI } from "../store/ui";
import type { RoomChange, RoomView, Track } from "../types";
import { MAX_ROOM_QUEUE, offBy, roomCodeIn, roomPosition } from "../utils/roomSync";
import * as roomsSvc from "./rooms";

const isLocal = (t: Track | null | undefined): boolean => !!t && (t.id.startsWith("local:") || !!t.localPath);
const ids = (list: readonly Track[]): string => list.map((t) => t.id).join(" ");
const toast = (text: string, kind: "info" | "error" = "info"): void => {
  useUI.getState().toast(text, kind);
};

const roomQueue = (p: { queue: Track[]; index: number }): Track[] =>
  p.queue
    .slice(p.index + 1)
    .filter((t) => !isLocal(t))
    .slice(0, MAX_ROOM_QUEUE);

let applying = false;
let startTimer: ReturnType<typeof setTimeout> | null = null;
let sittingOut: LocalStop | null = null;

function cancelStart(): void {
  if (startTimer !== null) clearTimeout(startTimer);
  startTimer = null;
}

function quietly(change: () => void): void {
  applying = true;
  try {
    change();
  } finally {
    applying = false;
  }
}

function apply(view: RoomView): void {
  const s = view.state;
  if (!s) return;
  cancelStart();
  if (sittingOut?.until === "next song" && sittingOut.song !== s.track?.id) sittingOut = null;
  const at = roomPosition(s, Date.now() + view.offsetMs);
  const playing = s.playing && !sittingOut;
  const startNow = playing && at.startsInMs === 0;
  quietly(() => {
    const p = usePlayer.getState();
    const current = p.queue[p.index];
    if (!s.track) {
      if (p.playing) p.setPlaying(false);
      return;
    }
    if (current?.id !== s.track.id) {
      usePlayer.setState({
        queue: [s.track, ...s.queue],
        index: 0,
        position: at.ms / 1000,
        playing: startNow,
        error: null,
        autoplayCount: 0,
        awaitingAutoplay: false,
        contextId: p.contextId + 1,
        playingFrom: null,
        unshuffled: null,
      });
    } else {
      if (ids(p.queue.slice(p.index + 1)) !== ids(s.queue)) {
        usePlayer.setState({ queue: [...p.queue.slice(0, p.index + 1), ...s.queue], autoplayCount: 0 });
      }
      if (offBy(p.position * 1000, at.ms)) p.seek(at.ms / 1000);
      if (p.playing !== startNow) usePlayer.getState().setPlaying(startNow);
    }
  });
  if (playing && at.startsInMs > 0) {
    startTimer = setTimeout(() => {
      startTimer = null;
      if (useRoom.getState().view.state?.seq === s.seq && !sittingOut) {
        quietly(() => usePlayer.getState().setPlaying(true));
      }
    }, at.startsInMs);
  }
}

let intent: { lead: boolean; note: string; says: string[] } | null = null;
let sending: Promise<void> = Promise.resolve();
let inFlight = false;

function propose(lead: boolean, note: string, says: string[] = []): void {
  const first = !intent;
  intent = intent
    ? { lead: intent.lead || lead, note: note || intent.note, says: [...new Set([...intent.says, ...says])] }
    : { lead, note, says };
  if (first) queueMicrotask(() => (sending = sending.then(send)));
}

async function send(): Promise<void> {
  const want = intent;
  intent = null;
  const room = useRoom.getState().view;
  const s = room.state;
  if (!want || !s) return;
  if (s.hostOnly && room.me !== s.hostId) {
    toast("Only the host controls the music in this room");
    apply(room);
    return;
  }
  const p = usePlayer.getState();
  const track = p.queue[p.index] ?? null;
  if (isLocal(track)) {
    toast("Songs from this device can't play in a room");
    apply(room);
    return;
  }
  for (const text of want.says) toast(text);
  const queue = roomQueue(p);
  const playing = p.playing || (s.playing && (startTimer !== null || sittingOut !== null));
  if (!want.lead && !want.note && track?.id === s.track?.id && playing === s.playing && ids(queue) === ids(s.queue)) {
    apply(room);
    return;
  }
  const change: RoomChange = {
    baseSeq: s.seq,
    track,
    positionMs: Math.round(p.position * 1000),
    playing,
    queue,
    lead: want.lead && playing,
    note: want.note,
  };
  if (change.lead) quietly(() => usePlayer.getState().setPlaying(false));
  inFlight = true;
  try {
    const view = await roomsSvc.updateRoom(change);
    useRoom.setState({ view });
    inFlight = false;
    apply(view);
  } catch (err) {
    inFlight = false;
    toast(errorMessage(err, "The room didn't take that"), "error");
    apply(useRoom.getState().view);
  }
}

function watchPlayer(): () => void {
  return usePlayer.subscribe((p, prev) => {
    if (applying || !inRoom()) return;
    const here = stoppingHere();
    if (here) {
      if (prev.playing && !p.playing) sittingOut = here;
      return;
    }
    if (p.playing && !prev.playing) sittingOut = null;
    const cur = p.queue[p.index];
    const before = prev.queue[prev.index];
    const ended = !!before && prev.duration > 0 && prev.position >= prev.duration - 2;
    if (cur?.id !== before?.id) {
      propose(!ended, ended ? "" : `played ${cur?.title ?? "a song"}`);
    } else if (p.seekNonce !== prev.seekNonce) {
      propose(true, "");
    } else if (p.playing !== prev.playing) {
      const s = useRoom.getState().view.state;
      if (p.playing && s?.playing && s.track?.id === cur?.id) {
        queueMicrotask(() => apply(useRoom.getState().view));
        return;
      }
      propose(p.playing, p.playing ? "pressed play" : ended ? "" : "paused");
    } else if (ids(p.queue.slice(p.index + 1)) !== ids(prev.queue.slice(prev.index + 1))) {
      const had = new Set(prev.queue.slice(p.index + 1).map((t) => t.id));
      const added = p.queue.slice(p.index + 1).filter((t) => !had.has(t.id));
      const shared = added.filter((t) => !isLocal(t));
      const fit = roomQueue(p).filter((t) => !had.has(t.id));
      const note =
        fit.length === 1
          ? `added ${fit[0].title}`
          : fit.length > 1
          ? `added ${fit.length} songs`
          : added.length
          ? ""
          : "changed the queue";
      const says: string[] = [];
      if (shared.length < added.length) says.push("Songs from this device stay out of the room's queue");
      if (fit.length < shared.length) says.push(`The room's queue is full (${MAX_ROOM_QUEUE} songs)`);
      propose(false, note, says);
    }
  });
}

const END_GRACE_MS = 10_000;

function watchDrift(): () => void {
  const timer = setInterval(() => {
    const view = useRoom.getState().view;
    const s = view.state;
    const p = usePlayer.getState();
    if (!s?.track || applying || intent || inFlight) return;
    const at = roomPosition(s, Date.now() + view.offsetMs);
    if (s.playing && s.track.duration > 0 && at.ms >= s.track.duration * 1000 + END_GRACE_MS) return moveOn(view);
    if (p.queue[p.index]?.id !== s.track.id) return apply(view);
    if (s.playing && at.startsInMs === 0 && p.playing && offBy(p.position * 1000, at.ms)) {
      quietly(() => p.seek(at.ms / 1000));
    }
  }, 5000);
  return () => clearInterval(timer);
}

function moveOn(view: RoomView): void {
  const s = view.state;
  if (!s?.track) return;
  const [next, ...rest] = s.queue;
  const change: RoomChange = next
    ? { baseSeq: s.seq, track: next, positionMs: 0, playing: true, queue: rest, lead: false, note: "" }
    : { baseSeq: s.seq, track: s.track, positionMs: 0, playing: false, queue: [], lead: false, note: "" };
  inFlight = true;
  sending = sending.then(async () => {
    try {
      const answer = await roomsSvc.updateRoom(change);
      useRoom.setState({ view: answer });
      inFlight = false;
      apply(answer);
    } catch {
      inFlight = false;
      apply(useRoom.getState().view);
    }
  });
}

interface Snapshot {
  queue: Track[];
  index: number;
  position: number;
  shuffle: boolean;
  repeat: RepeatMode;
  playingFrom: string | null;
}

async function setAside(): Promise<void> {
  const p = usePlayer.getState();
  const snapshot: Snapshot = {
    queue: p.queue,
    index: p.index,
    position: p.position,
    shuffle: p.shuffle,
    repeat: p.repeat,
    playingFrom: p.playingFrom,
  };
  await roomsSvc.roomStash(snapshot);
}

async function bringBack(): Promise<void> {
  const s = (await roomsSvc.roomUnstash().catch(() => null)) as Snapshot | null;
  if (!s || !Array.isArray(s.queue) || !s.queue.every((t) => t && typeof t.id === "string")) return;
  cancelStart();
  quietly(() =>
    usePlayer.setState({
      queue: s.queue,
      index: Math.min(Math.max(0, Number(s.index) || 0), Math.max(0, s.queue.length - 1)),
      position: Number(s.position) || 0,
      playing: false,
      shuffle: s.shuffle === true,
      repeat: s.repeat === "all" || s.repeat === "one" ? s.repeat : "off",
      playingFrom: typeof s.playingFrom === "string" ? s.playingFrom : null,
      unshuffled: null,
      autoplayCount: 0,
      contextId: usePlayer.getState().contextId + 1,
    })
  );
}

async function enter(open: () => Promise<RoomView>, starting: boolean): Promise<void> {
  if (useRoom.getState().busy) return;
  useRoom.setState({ busy: true });
  sittingOut = null;
  try {
    await setAside();
    const view = await open();
    useRoom.setState({ view });
    quietly(() => {
      usePlayer.getState().dropAutoplay();
      usePlayer.setState({ shuffle: false, repeat: "off", unshuffled: null });
    });
    const p = usePlayer.getState();
    const mine = p.queue[p.index];
    if (starting && view.state && !view.state.track && mine && !isLocal(mine)) {
      propose(false, `played ${mine.title}`);
    } else {
      apply(view);
    }
    useUI.setState({ rightPanel: "room", rightRailCollapsed: false });
  } catch (err) {
    toast(errorMessage(err, "Couldn't open the room"), "error");
    if (!inRoom()) await roomsSvc.roomUnstash().catch(() => undefined);
  } finally {
    useRoom.setState({ busy: false });
  }
}

export const startRoom = (): Promise<void> => enter(() => roomsSvc.createRoom(), true);
export const joinRoom = (code: string): Promise<void> => enter(() => roomsSvc.joinRoom(code), false);

export async function leaveRoom(): Promise<void> {
  useRoom.setState({ busy: true });
  try {
    await roomsSvc.leaveRoom();
  } finally {
    useRoom.setState({ busy: false });
  }
}

function received(view: RoomView): void {
  const was = inRoom();
  useRoom.setState({ view });
  if (view.state) {
    if (!intent && !inFlight) apply(view);
  } else if (was) {
    cancelStart();
    sittingOut = null;
    if (view.problem) toast(view.problem);
    void bringBack();
  }
}

async function takeInvite(): Promise<void> {
  const code = roomsSvc.takeRoomInvite();
  if (!code || !roomCodeIn(code)) return;
  if (useRoom.getState().view.state?.code === code) {
    useUI.setState({ rightPanel: "room", rightRailCollapsed: false });
    return;
  }
  useUI.getState().openDialog({
    title: `Join room ${code}?`,
    body: inRoom()
      ? "You'll leave the room you're in. What you were playing before stays aside until you leave this one."
      : "Everyone in a room hears the same song at the same moment. What you're playing is set aside and comes back when you leave.",
    confirmLabel: "Join",
    onConfirm: () => void joinRoom(code),
  });
}

export function handleRoomInviteCode(code: string): void {
  roomsSvc.queueRoomInvite(code);
  void takeInvite();
}

export function listenForRooms(): () => void {
  const stops = [
    watchPlayer(),
    watchDrift(),
    roomsSvc.onRoomChange(received),
    roomsSvc.onRoomInvite(() => void takeInvite()),
  ];
  void roomsSvc
    .recoverAbandonedRoom()
    .then(() => {
      const view = roomsSvc.roomView();
      useRoom.setState({ view });
      if (view.state) apply(view);
      else return bringBack();
    })
    .then(() => takeInvite())
    .catch(() => undefined);

  return () => {
    cancelStart();
    for (const stop of stops) stop();
  };
}
