import { useLibrary } from "../src/store/library";
import { useRecents } from "../src/store/recents";
import { mergeLibrary, mergeRecentSearches } from "../src/utils/syncMerge";
import type { Track } from "../src/types";

const track = (id: string): Track => ({ id, title: id, artist: "Test", thumb: "", duration: 60 });
const snap = <T>(s: T) => ({ state: JSON.parse(JSON.stringify(s)), version: 1 });
const key = (group: string, id: string, parent?: string) =>
  JSON.stringify(group === "tracks" ? [group, parent, id] : [group, id]);

describe("deletion sync stores (library & recents)", () => {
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
    useRecents.setState({
      searches: [],
      deletionSync: { schema: 1, clock: 0, floor: 0, adds: {}, deletes: {}, edits: {}, clears: {} },
    });
  });

  test("library likes, playlist membership, folders, follows, and history tombstones merge safely", () => {
    const s = useLibrary.getState;
    s().toggleLike(track("liked"));
    const likedSnap = snap(s());
    s().toggleLike(track("liked"));
    expect(mergeLibrary(snap(s()), likedSnap, {}).state.liked).toEqual([]);
    expect(s().deletionSync.deletes[key("liked", "liked")]).toBeTruthy();

    const deletedSnap = snap(s());
    s().toggleLike(track("liked"));
    expect((mergeLibrary(snap(s()), deletedSnap, {}).state.liked as Track[]).length).toBe(1);

    const p = s().createPlaylist("P");
    const other = s().createPlaylist("Other");
    expect(s().addToPlaylist("missing", track("x"))).toBe(false);
    s().addToPlaylist(p.id, track("x"));
    s().addToPlaylist(other.id, track("x"));
    const beforeRemove = snap(s());
    s().removeFromPlaylist(p.id, "x");
    const mergedPlaylists = mergeLibrary(snap(s()), beforeRemove, {}).state.playlists as Array<{ id: string; tracks: Track[] }>;
    expect(mergedPlaylists.find((x) => x.id === p.id)?.tracks.length).toBe(0);
    expect(mergedPlaylists.find((x) => x.id === other.id)?.tracks.length).toBe(1);

    const f = s().createFolder("Folder");
    s().setPlaylistFolder(other.id, f.id);
    const beforeFolderDel = snap(s());
    s().deleteFolder(f.id);
    const afterFolderDel = mergeLibrary(snap(s()), beforeFolderDel, {});
    expect((afterFolderDel.state.folders as unknown[]).length).toBe(0);

    s().followArtist({ id: "artist", name: "A" });
    const followed = snap(s());
    s().unfollowArtist("artist");
    expect((mergeLibrary(snap(s()), followed, {}).state.followedArtists as unknown[]).length).toBe(0);

    s().pushHistory(track("old"));
    const histSnap = snap(s());
    s().clearHistory();
    expect((mergeLibrary(snap(s()), histSnap, {}).state.history as unknown[]).length).toBe(0);
  });

  test("playlist import deduplicates tracks and stamps additions without overwriting name clashes", () => {
    const s = useLibrary.getState;
    const mine = s().createPlaylist("Chill");
    s().addToPlaylist(mine.id, track("mine"));
    const imported = s().importPlaylist("chill ", [track("a"), track("b"), track("a")]);
    expect(imported.id).not.toBe(mine.id);
    expect(imported.name).toBe("chill (2)");
    expect(imported.tracks.map((t) => t.id)).toEqual(["a", "b"]);
    const adds = s().deletionSync.adds;
    expect(adds[key("playlists", imported.id)]).toBeTruthy();
    expect(adds[key("tracks", "a", imported.id)]).toBeTruthy();
    expect(adds[key("tracks", "b", imported.id)]).toBeTruthy();
  });

  test("recent searches remove/clear are case-insensitive and survive sync merge", () => {
    const s = useRecents.getState;
    s().pushSearch("  Hello  ");
    const before = snap(s());
    s().removeSearch("hELLo");
    expect(mergeRecentSearches(snap(s()), before).state.searches).toEqual([]);
    const deleted = snap(s());
    s().pushSearch("HELLO");
    expect(mergeRecentSearches(snap(s()), deleted).state.searches).toEqual(["HELLO"]);
    s().clearSearches();
    expect(mergeRecentSearches(snap(s()), before).state.searches).toEqual([]);
    for (let i = 0; i < 20; i++) s().pushSearch(`q${i}`);
    expect(s().searches.length).toBe(8);
  });
});
