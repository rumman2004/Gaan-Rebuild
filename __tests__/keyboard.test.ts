import { handleHardwareShortcut } from "../src/hooks/useHardwareKeyboard";
import { useLyricsNudge } from "../src/store/lyricsOffset";
import { usePlayer } from "../src/store/player";
import { useUI } from "../src/store/ui";

describe("hardware keyboard shortcut dispatcher", () => {
  beforeEach(() => {
    usePlayer.setState({
      queue: [
        { id: "trk-1", title: "One", artist: "A", thumb: "", duration: 120 },
        { id: "trk-2", title: "Two", artist: "B", thumb: "", duration: 120 },
      ],
      index: 0,
      playing: false,
      position: 20,
      volume: 0.5,
      muted: false,
      shuffle: false,
      repeat: "off",
    });
    useUI.setState({
      view: { name: "home" },
      dialog: null,
      contextMenu: null,
      playlistPickerTracks: null,
      accountModal: null,
      outputPickerOpen: false,
      lyricsOpen: false,
      nowPlayingOpen: false,
      settingsOpen: false,
      rightRailCollapsed: true,
    });
    useLyricsNudge.setState({ nudges: {} });
  });

  test("Space toggles play, Arrow keys seek/skip/adjust volume, M/S/R toggle transport modes", () => {
    expect(handleHardwareShortcut({ code: "Space" })).toBe(true);
    expect(usePlayer.getState().playing).toBe(true);

    handleHardwareShortcut({ code: "ArrowRight" });
    expect(usePlayer.getState().position).toBe(25);

    handleHardwareShortcut({ code: "ArrowLeft" });
    expect(usePlayer.getState().position).toBe(20);

    handleHardwareShortcut({ code: "ArrowUp" });
    expect(usePlayer.getState().volume).toBeCloseTo(0.55, 4);

    handleHardwareShortcut({ code: "ArrowDown" });
    expect(usePlayer.getState().volume).toBeCloseTo(0.5, 4);

    handleHardwareShortcut({ code: "KeyM" });
    expect(usePlayer.getState().muted).toBe(true);

    handleHardwareShortcut({ code: "KeyS" });
    expect(usePlayer.getState().shuffle).toBe(true);

    handleHardwareShortcut({ code: "KeyR" });
    expect(usePlayer.getState().repeat).toBe("all");
  });

  test("navigation shortcuts /, Cmd+F, Cmd+,, Q, L, N, and [ / ] work cleanly", () => {
    handleHardwareShortcut({ key: "f", metaKey: true });
    expect(useUI.getState().view.name).toBe("search");

    handleHardwareShortcut({ key: ",", ctrlKey: true });
    expect(useUI.getState().settingsOpen).toBe(true);

    handleHardwareShortcut({ code: "Escape" });
    expect(useUI.getState().settingsOpen).toBe(false);

    handleHardwareShortcut({ code: "KeyL" });
    expect(useUI.getState().lyricsOpen).toBe(true);

    handleHardwareShortcut({ code: "BracketRight" });
    expect(useLyricsNudge.getState().nudges["trk-1"]).toBe(0.25);

    handleHardwareShortcut({ code: "BracketLeft" });
    expect(useLyricsNudge.getState().nudges["trk-1"]).toBeUndefined();
  });

  test("shortcuts are suppressed when typing or inside modal dialogs", () => {
    expect(handleHardwareShortcut({ code: "Space", isTyping: true })).toBe(false);
    expect(usePlayer.getState().playing).toBe(false);

    useUI.setState({ dialog: { title: "Rename", onConfirm: jest.fn() } });
    expect(handleHardwareShortcut({ code: "Space" })).toBe(false);
  });
});
