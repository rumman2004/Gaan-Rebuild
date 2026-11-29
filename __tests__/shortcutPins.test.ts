import { isPinned, SINGLE_KEYS, useLibrary, type PinnedSingles } from "../src/store/library";
import { mergeLibrary } from "../src/utils/syncMerge";

const pinsOf = (pins: PinnedSingles | undefined) =>
  Object.fromEntries(SINGLE_KEYS.map((k) => [k, isPinned(pins, k)]));

const NEW_DEFAULTS = { liked: true, spotify: true, replay: true, downloads: false, local: false };

describe("shortcut pins & library sync migration", () => {
  beforeEach(() => {
    useLibrary.setState({
      liked: [],
      playlists: [],
      folders: [],
      followedArtists: [],
      history: [],
      downloads: {},
      pinnedSingles: {},
      deletionSync: { schema: 1, clock: 0, floor: 0, adds: {}, deletes: {}, edits: {}, clears: {} },
    });
  });

  test("a new install: Liked, Spotify and Replay pinned; Downloads and Local Music not", () => {
    expect([...SINGLE_KEYS]).toEqual(["liked", "spotify", "replay", "downloads", "local"]);
    expect(pinsOf(useLibrary.getState().pinnedSingles)).toEqual(NEW_DEFAULTS);
    expect(pinsOf(undefined)).toEqual(NEW_DEFAULTS);
  });

  test("an older install's saved pins: unpins stay", () => {
    expect(pinsOf({ liked: true, downloads: true, local: true })).toEqual(NEW_DEFAULTS);
    expect(pinsOf({ liked: false, downloads: true, local: true })).toEqual({ ...NEW_DEFAULTS, liked: false });
  });

  test("toggling writes the whole set as chosen (v2)", () => {
    useLibrary.setState({ pinnedSingles: { liked: true, downloads: true, local: true } });
    useLibrary.getState().togglePinSingle("local");
    const pins = useLibrary.getState().pinnedSingles;
    expect(pins.v2).toBe(true);
    expect(pinsOf(pins)).toEqual({ ...NEW_DEFAULTS, local: true });
    useLibrary.getState().togglePinSingle("spotify");
    expect(pinsOf(useLibrary.getState().pinnedSingles)).toEqual({
      ...NEW_DEFAULTS,
      local: true,
      spotify: false,
    });
  });

  test("sync: chosen set from cloud overrides old unversioned defaults", () => {
    const lib = (pinnedSingles: PinnedSingles | undefined) => ({
      state: { liked: [], playlists: [], folders: [], followedArtists: [], history: [], downloads: {}, pinnedSingles },
      version: 1,
    });
    const chosen = { liked: true, spotify: false, replay: true, downloads: true, local: false, v2: true };
    const old = { liked: true, downloads: true, local: true };
    expect(mergeLibrary(lib(old), lib(chosen), {}).state.pinnedSingles).toEqual(chosen);
    const mine = { ...chosen, replay: false };
    expect(mergeLibrary(lib(mine), lib(chosen), {}).state.pinnedSingles).toEqual(mine);
    expect(mergeLibrary(lib(mine), lib(old), {}).state.pinnedSingles).toEqual({ ...old, ...mine });
  });
});
