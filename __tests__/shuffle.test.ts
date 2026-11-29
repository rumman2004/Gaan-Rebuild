import { autoplayTail, nextPass, usePlayer } from "../src/store/player";
import type { Track } from "../src/types";

const track = (id: string, duration = 120): Track => ({
  id,
  title: id,
  artist: "Test Artist",
  thumb: `https://example.com/${id}.jpg`,
  duration,
});

const songs = (names: string[], dur = 120) => names.map((n) => track(n, dur));
const ids = () => usePlayer.getState().queue.map((t) => t.id);

describe("shuffle, unshuffle, autoplay isolation & repeat-all wrap", () => {
  beforeEach(() => {
    usePlayer.setState({
      queue: [],
      index: 0,
      playing: false,
      buffering: false,
      position: 0,
      duration: 0,
      shuffle: false,
      unshuffled: null,
      repeat: "off",
      autoplayCount: 0,
      blendInto: null,
      playingFrom: null,
    });
  });

  test("shuffle mixes only upcoming own songs; played history, current song and AutoPlay tail stay put", () => {
    const p = usePlayer.getState();
    p.playQueue(songs(["a", "b", "c", "d", "e", "f", "g", "h"]), 2);
    usePlayer.getState().appendAutoplay(songs(["s1", "s2"]));
    usePlayer.getState().toggleShuffle();

    const q = ids();
    expect(q.slice(0, 3)).toEqual(["a", "b", "c"]);
    expect(usePlayer.getState().index).toBe(2);
    expect([...q.slice(3, 8)].sort()).toEqual(["d", "e", "f", "g", "h"]);
    expect(q.slice(8)).toEqual(["s1", "s2"]);
    expect(autoplayTail(usePlayer.getState())).toBe(2);
  });

  test("shuffled, the queue is the play order: Next walks forward and Previous walks back", () => {
    usePlayer.getState().playQueue(songs(["a", "b", "c", "d", "e"]), 0);
    usePlayer.getState().toggleShuffle();
    const order = ids();
    const seen = [usePlayer.getState().queue[usePlayer.getState().index].id];
    for (let i = 0; i < 4; i++) {
      usePlayer.getState().next(true);
      seen.push(usePlayer.getState().queue[usePlayer.getState().index].id);
    }
    expect(seen).toEqual(order);
    for (let i = 3; i >= 0; i--) {
      usePlayer.getState().prev();
      expect(usePlayer.getState().queue[usePlayer.getState().index].id).toBe(order[i]);
    }
  });

  test("shuffle off restores original order with Play next staying next and Add to queue after", () => {
    usePlayer.getState().playQueue(songs(["a", "b", "c", "d", "e", "f"]), 0);
    usePlayer.getState().toggleShuffle();
    usePlayer.getState().next(true);
    const playing = usePlayer.getState().queue[usePlayer.getState().index].id;
    usePlayer.getState().addToQueue(track("x"), true);
    usePlayer.getState().addToQueue(track("y"));
    usePlayer.getState().toggleShuffle();

    const q = ids();
    const i = usePlayer.getState().index;
    expect(q[i]).toBe(playing);
    const rest = q.slice(i + 1);
    expect(rest[0]).toBe("x");
    expect(rest.at(-1)).toBe("y");

    const order = ["a", "b", "c", "d", "e", "f"];
    const k = order.indexOf(playing);
    const onFrom = [...order.slice(k + 1), ...order.slice(0, k)].filter((n) => n !== "a");
    expect(rest.slice(1, -1)).toEqual(onFrom);
    expect(usePlayer.getState().unshuffled).toBeNull();
  });

  test("playing a list with shuffle on starts on the chosen song and shuffles the rest", () => {
    usePlayer.setState({ shuffle: true });
    usePlayer.getState().playQueue(songs(["a", "b", "c", "d", "e"]), 3);
    const q = ids();
    expect(usePlayer.getState().index).toBe(0);
    expect(q[0]).toBe("d");
    expect([...q.slice(1)].sort()).toEqual(["a", "b", "c", "e"]);
    expect(usePlayer.getState().unshuffled).toEqual(["d", "e", "a", "b", "c"]);
  });

  test("nextPass is deterministic for repeat-all wrap and avoids repeating last track when >= 2 items", () => {
    const q = songs(["a", "b", "c", "d"]);
    const lastId = q[q.length - 1].id;
    const p1 = nextPass(q, lastId).map((t) => t.id);
    const p2 = nextPass(q, lastId).map((t) => t.id);
    expect(p1).toEqual(p2);
    expect([...p1].sort()).toEqual(["a", "b", "c", "d"]);
    expect(p1[0]).not.toBe(lastId);
  });
});
