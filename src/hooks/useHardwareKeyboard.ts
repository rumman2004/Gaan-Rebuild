/**
 * Hardware Keyboard Shortcut Handler — mobile port of SOURCE src/App.tsx keydown shortcuts
 * for attached iPad / Android / Chromebook hardware keyboards (plus native key event bridges).
 *
 * Supported shortcuts:
 *  - Space                Toggle play / pause
 *  - ArrowLeft / Right    Seek -5s / +5s (Shift: prev/next track; Alt: history back/forward)
 *  - ArrowUp / Down       Volume +5% / -5%
 *  - M                    Toggle mute
 *  - S                    Toggle shuffle
 *  - R                    Cycle repeat mode (off → all → one)
 *  - Q                    Toggle Queue right panel
 *  - L                    Toggle Lyrics view
 *  - N                    Toggle fullscreen Now Playing
 *  - [ / ]                Nudge lyrics offset -0.25s / +0.25s when lyrics or Now Playing is open
 *  - / or Ctrl/Cmd+F      Open Search screen
 *  - Ctrl/Cmd+,           Open Settings screen
 *  - Escape               Dismiss topmost overlay (Now Playing, Lyrics, Settings, Right rail)
 */
import { useEffect } from "react";
import { DeviceEventEmitter } from "react-native";
import { LYRICS_NUDGE_STEP, useLyricsNudge } from "../store/lyricsOffset";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";

export interface HardwareKeyEvent {
  code?: string;
  key?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  isTyping?: boolean;
}

export function handleHardwareShortcut(e: HardwareKeyEvent): boolean {
  const key = (e.key ?? "").toLowerCase();
  const code = e.code ?? "";
  const mod = Boolean(e.ctrlKey || e.metaKey);

  if (mod && key === "f") {
    useUI.getState().navigate({ name: "search" });
    return true;
  }
  if (mod && (key === "," || code === "Comma")) {
    useUI.getState().openSettings();
    return true;
  }

  const ui = useUI.getState();
  if (ui.dialog || ui.contextMenu || ui.playlistPickerTracks || ui.accountModal || ui.outputPickerOpen) return false;
  if (e.isTyping) return false;

  if (key === "escape" || code === "Escape") {
    if (ui.nowPlayingOpen) {
      ui.closeNowPlaying();
      return true;
    }
    if (ui.lyricsOpen) {
      ui.toggleLyrics();
      return true;
    }
    if (ui.settingsOpen) {
      ui.closeSettings();
      return true;
    }
    if (!ui.rightRailCollapsed) {
      ui.toggleRightRail();
      return true;
    }
    return false;
  }

  const isPlainArrow =
    !e.shiftKey &&
    !e.altKey &&
    (code === "ArrowRight" || code === "ArrowLeft" || code === "ArrowUp" || code === "ArrowDown");
  if (e.repeat && !isPlainArrow) return false;

  const player = usePlayer.getState();
  switch (code || key) {
    case "Space":
    case " ":
      player.toggle();
      return true;
    case "ArrowRight":
      if (e.altKey) ui.goForward();
      else if (e.shiftKey) player.next(true);
      else player.seek(player.position + 5);
      return true;
    case "ArrowLeft":
      if (e.altKey) ui.goBack();
      else if (e.shiftKey) player.prev();
      else player.seek(Math.max(0, player.position - 5));
      return true;
    case "ArrowUp":
      player.setVolume(player.volume + 0.05);
      return true;
    case "ArrowDown":
      player.setVolume(player.volume - 0.05);
      return true;
    case "KeyM":
    case "m":
      player.toggleMute();
      return true;
    case "KeyS":
    case "s":
      player.toggleShuffle();
      return true;
    case "KeyR":
    case "r":
      player.cycleRepeat();
      return true;
    case "KeyQ":
    case "q":
      ui.toggleQueue();
      return true;
    case "KeyL":
    case "l":
      ui.toggleLyrics();
      return true;
    case "KeyN":
    case "n":
      ui.toggleNowPlaying();
      return true;
    case "BracketLeft":
    case "[": {
      const id = player.queue[player.index]?.id;
      if (!id || (!ui.lyricsOpen && !ui.nowPlayingOpen)) return false;
      useLyricsNudge.getState().nudge(id, -LYRICS_NUDGE_STEP);
      return true;
    }
    case "BracketRight":
    case "]": {
      const id = player.queue[player.index]?.id;
      if (!id || (!ui.lyricsOpen && !ui.nowPlayingOpen)) return false;
      useLyricsNudge.getState().nudge(id, LYRICS_NUDGE_STEP);
      return true;
    }
    case "Slash":
    case "/":
      ui.navigate({ name: "search" });
      return true;
    default:
      return false;
  }
}

export function useHardwareKeyboard(): void {
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("GaanHardwareKeyPress", (payload: HardwareKeyEvent) => {
      if (payload) handleHardwareShortcut(payload);
    });
    return () => sub.remove();
  }, []);
}
