import { eqGainFromY, eqY, EQ_RANGE } from "../src/utils/eqScale";
import { collectionFacts, wallCovers } from "../src/utils/collection";
import { parseSongList } from "../src/services/importSongs";
import { visibleLyricLines } from "../src/utils/lyricsLines";
import { romanize } from "../src/utils/romanize";
import type { Track } from "../src/types";

describe("EQ scaling, collection helpers, song list parser & lyrics", () => {
  test("eqY and eqGainFromY roundtrip across +-12 dB", () => {
    const h = 140;
    const thumb = 16;
    for (const gain of [-EQ_RANGE, -6, 0, 6, EQ_RANGE]) {
      const y = eqY(gain, h, thumb);
      expect(eqGainFromY(y, h, thumb)).toBe(gain);
    }
  });

  test("wallCovers cycles distinct artwork URLs to fill grid count", () => {
    expect(wallCovers([null, "a", "a", "b"], 5)).toEqual(["a", "b", "a", "b", "a"]);
    expect(wallCovers([null, undefined], 4)).toEqual([]);
  });

  test("collectionFacts summarizes track count, total duration and top artist (>= 3 tracks)", () => {
    const tracks: Track[] = [
      { id: "1", title: "One", artist: "Artist A", thumb: "", duration: 200 },
      { id: "2", title: "Two", artist: "Artist A", thumb: "", duration: 220 },
      { id: "3", title: "Three", artist: "Artist A", thumb: "", duration: 180 },
      { id: "4", title: "Four", artist: "Artist B", thumb: "", duration: 120 },
    ];
    const facts = collectionFacts(tracks);
    expect(facts.songs).toBe("4 songs");
    expect(facts.length).toBe("12 min");
    expect(facts.topArtist).toEqual({ name: "Artist A", songs: 3 });
  });

  test("parseSongList parses Spotify CSV exports and plain 'Artist - Title' lines", () => {
    const csv = `Track Name,Artist Name(s),Album Name,Track Duration (ms)\n"Blinding Lights","The Weeknd","After Hours",200040\nLevitating,Dua Lipa,Future Nostalgia,203000`;
    expect(parseSongList(csv)).toEqual([
      { title: "Blinding Lights", artist: "The Weeknd", album: "After Hours", duration: 200 },
      { title: "Levitating", artist: "Dua Lipa", album: "Future Nostalgia", duration: 203 },
    ]);

    const plain = `1. Daft Punk - Get Lucky\n- Adele — Hello\nStarboy`;
    expect(parseSongList(plain)).toEqual([
      { artist: "Daft Punk", title: "Get Lucky", duration: 0 },
      { artist: "Adele", title: "Hello", duration: 0 },
      { artist: "", title: "Starboy", duration: 0 },
    ]);
  });

  test("visibleLyricLines strips leading LRC metadata tags and brackets", () => {
    const lines = [
      { time: 0, text: "[ar:Artist]" },
      { time: 1.5, text: "First real line" },
      { time: 5, text: "", gap: true },
      { time: 12, text: "[Chorus]" },
      { time: 14, text: "Second real line" },
    ];
    const visible = visibleLyricLines(lines);
    expect(visible.map((l) => l.text)).toEqual(["First real line", "", "Second real line"]);
  });

  test("romanize transliterates Devanagari, Japanese Kana, and Korean Hangul, and returns null for Latin", () => {
    expect(romanize("नमस्ते")).toMatch(/[a-z]/i);
    expect(romanize("こんにちは")).toMatch(/[a-z]/i);
    expect(romanize("안녕하세요")).toMatch(/[a-z]/i);
    expect(romanize("Hello World")).toBeNull();
  });
});
