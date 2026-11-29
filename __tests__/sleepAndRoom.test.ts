import {
  formatSleepLeft,
  parseSleepMinutes,
  sleepFadeLevel,
  useSleepTimer,
} from "../src/store/sleepTimer";
import { inRoom, stopHere, stoppingHere, useRoom } from "../src/store/room";
import { usePlayer } from "../src/store/player";

describe("sleepTimer & room local stop isolation", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useSleepTimer.getState().cancel();
    useRoom.setState({ view: { state: null, me: null, offsetMs: 0 }, busy: false });
    usePlayer.setState({ playing: false, position: 0, duration: 100 });
  });

  afterEach(() => {
    useSleepTimer.getState().cancel();
    jest.useRealTimers();
  });

  test("parseSleepMinutes & formatSleepLeft handle minutes, clock and compound hours/minutes", () => {
    expect(parseSleepMinutes("90")).toBe(90);
    expect(parseSleepMinutes("1:30")).toBe(90);
    expect(parseSleepMinutes("1h 30m")).toBe(90);
    expect(parseSleepMinutes("2h")).toBe(120);
    expect(parseSleepMinutes("45 min")).toBe(45);
    expect(parseSleepMinutes("soon")).toBeNull();
    expect(parseSleepMinutes("")).toBeNull();
    expect(formatSleepLeft(65_000)).toBe("1:05");
    expect(formatSleepLeft(3_723_000)).toBe("1:02:03");
  });

  test("sleepFadeLevel ramps linearly across the last 10s", () => {
    expect(sleepFadeLevel(15_000)).toBe(1);
    expect(sleepFadeLevel(10_000)).toBe(1);
    expect(sleepFadeLevel(5_000)).toBeCloseTo(0.5, 4);
    expect(sleepFadeLevel(0)).toBe(0);
    expect(sleepFadeLevel(-500)).toBe(0);
  });

  test("room stopHere exposes localStopReason only for the duration of pauseLocal when in a room", () => {
    expect(inRoom()).toBe(false);
    let capturedOutOfRoom: unknown = "unset";
    stopHere({ until: "play" }, () => {
      capturedOutOfRoom = stoppingHere();
    });
    expect(capturedOutOfRoom).toBeNull();

    useRoom.setState({
      view: {
        state: {
          code: "ROOM1",
          hostId: "u1",
          members: [{ userId: "u1", name: "Me" }],
          track: null,
          queue: [],
          index: 0,
          playing: true,
          position: 0,
          updatedAt: Date.now(),
        } as any,
        me: "u1",
        offsetMs: 0,
      },
    });
    expect(inRoom()).toBe(true);

    let capturedInRoom: unknown = null;
    stopHere({ until: "next song", song: "track-1" }, () => {
      capturedInRoom = stoppingHere();
    });
    expect(capturedInRoom).toEqual({ until: "next song", song: "track-1" });
    expect(stoppingHere()).toBeNull();
  });
});
