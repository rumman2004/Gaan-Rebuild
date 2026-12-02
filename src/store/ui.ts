/**
 * UI, Navigation, Modal, Toast & Overlay State Store — mobile port of SOURCE src/stores/ui.ts.
 */
import type { ComponentType } from "react";
import { create } from "zustand";
import type { Track } from "../types";

export type ViewName =
  | "home"
  | "explore"
  | "search"
  | "library"
  | "playlists"
  | "playlist"
  | "folder"
  | "album"
  | "artist"
  | "mood"
  | "ytplaylist"
  | "import"
  | "downloads"
  | "local"
  | "replay"
  | "spotify"
  | "podcasts"
  | "podcast";

export interface View {
  name: ViewName;
  param?: string;
}

export type SettingsCategory =
  | "account"
  | "playback"
  | "ai"
  | "sound"
  | "lyrics"
  | "display"
  | "library"
  | "data"
  | "about";

export type RightPanelMode = "details" | "queue" | "room";

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
  duration: number;
  action?: { label: string; onPress: () => void };
}

export interface MenuSubject {
  title: string;
  subtitle?: string;
  thumb?: string;
  round?: boolean;
}

export interface MenuItem {
  label?: string;
  icon?: ComponentType<any>;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  header?: boolean;
  separatorBefore?: boolean;
  action?: () => void;
  submenu?: MenuItem[];
  subject?: MenuSubject;
}

export interface DialogOptions {
  title: string;
  body?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  notice?: boolean;
  onConfirm: (value: string) => void;
}

export type AccountModalMode = "signin" | "signup" | "username" | "profile" | null;

let toastSeq = 0;
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

export interface UIState {
  view: View;
  history: View[];
  historyIndex: number;
  searchQuery: string;
  rightPanel: RightPanelMode;
  rightRailCollapsed: boolean;
  sidebarCollapsed: boolean;
  lyricsOpen: boolean;
  nowPlayingOpen: boolean;
  settingsOpen: boolean;
  settingsCategory: SettingsCategory;
  dialog: DialogOptions | null;
  contextMenu: { x: number; y: number; items: MenuItem[] } | null;
  playlistPickerTracks: Track[] | null;
  createMenuOpen: boolean;
  accountModal: AccountModalMode;
  outputPickerOpen: boolean;
  devicePickerOpen: boolean;
  toasts: ToastItem[];
  hoverArt: string | null;
  homeReloadNonce: number;

  navigate(next: View): void;
  goBack(): boolean;
  goForward(): boolean;
  canBack(): boolean;
  canForward(): boolean;
  setSearchQuery(q: string): void;
  setRightPanel(mode: RightPanelMode): void;
  toggleRightRail(): void;
  toggleSidebar(): void;
  toggleQueue(): void;
  toggleLyrics(): void;
  toggleNowPlaying(): void;
  openNowPlaying(): void;
  closeNowPlaying(): void;
  openSettings(category?: SettingsCategory): void;
  closeSettings(): void;
  openDialog(opts: DialogOptions): void;
  closeDialog(): void;
  openContextMenu(x: number, y: number, items: MenuItem[]): void;
  closeContextMenu(): void;
  openPlaylistPicker(tracks: Track[]): void;
  closePlaylistPicker(): void;
  setCreateMenuOpen(open: boolean): void;
  openAccountModal(mode: AccountModalMode): void;
  closeAccountModal(): void;
  setOutputPickerOpen(open: boolean): void;
  openDevicePicker(): void;
  closeDevicePicker(): void;
  toast(
    message: string,
    kind?: ToastKind,
    duration?: number,
    action?: { label: string; onPress: () => void }
  ): string;
  dismissToast(id: string): void;
  setHoverArt(url: string | null): void;
  bumpHomeReload(): void;
}

function sameView(a: View, b: View): boolean {
  return a.name === b.name && (a.param ?? "") === (b.param ?? "");
}

export const useUI = create<UIState>((set, get) => ({
  view: { name: "home" },
  history: [{ name: "home" }],
  historyIndex: 0,
  searchQuery: "",
  rightPanel: "details",
  rightRailCollapsed: false,
  sidebarCollapsed: false,
  lyricsOpen: false,
  nowPlayingOpen: false,
  settingsOpen: false,
  settingsCategory: "account",
  dialog: null,
  contextMenu: null,
  playlistPickerTracks: null,
  createMenuOpen: false,
  accountModal: null,
  outputPickerOpen: false,
  devicePickerOpen: false,
  toasts: [],
  hoverArt: null,
  homeReloadNonce: 0,

  navigate(next) {
    const s = get();
    set({
      settingsOpen: false,
      lyricsOpen: false,
    });
    if (sameView(s.view, next)) return;
    const truncated = s.history.slice(0, s.historyIndex + 1);
    const history = [...truncated, next].slice(-50);
    set({
      view: next,
      history,
      historyIndex: history.length - 1,
    });
  },

  goBack() {
    const s = get();
    if (s.nowPlayingOpen) {
      set({ nowPlayingOpen: false });
      return true;
    }
    if (s.settingsOpen) {
      set({ settingsOpen: false });
      return true;
    }
    if (s.lyricsOpen) {
      set({ lyricsOpen: false });
      return true;
    }
    if (s.historyIndex <= 0) return false;
    const historyIndex = s.historyIndex - 1;
    set({
      historyIndex,
      view: s.history[historyIndex],
    });
    return true;
  },

  goForward() {
    const s = get();
    if (s.historyIndex + 1 >= s.history.length) return false;
    const historyIndex = s.historyIndex + 1;
    set({
      historyIndex,
      view: s.history[historyIndex],
      settingsOpen: false,
    });
    return true;
  },

  canBack() {
    const s = get();
    return s.historyIndex > 0 || s.settingsOpen || s.lyricsOpen || s.nowPlayingOpen;
  },

  canForward() {
    const s = get();
    return s.historyIndex + 1 < s.history.length;
  },

  setSearchQuery(searchQuery) {
    set({ searchQuery });
  },

  setRightPanel(rightPanel) {
    set({ rightPanel, rightRailCollapsed: false });
  },

  toggleRightRail() {
    set((s) => ({ rightRailCollapsed: !s.rightRailCollapsed }));
  },

  toggleSidebar() {
    set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
  },

  toggleQueue() {
    const s = get();
    if (s.rightPanel === "queue" && !s.rightRailCollapsed) {
      set({ rightPanel: "details" });
    } else {
      set({ rightPanel: "queue", rightRailCollapsed: false });
    }
  },

  toggleLyrics() {
    set((s) => ({ lyricsOpen: !s.lyricsOpen, settingsOpen: false }));
  },

  toggleNowPlaying() {
    set((s) => ({ nowPlayingOpen: !s.nowPlayingOpen }));
  },

  openNowPlaying() {
    set({ nowPlayingOpen: true });
  },

  closeNowPlaying() {
    set({ nowPlayingOpen: false });
  },

  openSettings(category) {
    set((s) => ({
      settingsOpen: true,
      settingsCategory: category ?? s.settingsCategory,
      nowPlayingOpen: false,
    }));
  },

  closeSettings() {
    set({ settingsOpen: false });
  },

  openDialog(dialog) {
    set({ dialog });
  },

  closeDialog() {
    set({ dialog: null });
  },

  openContextMenu(x, y, items) {
    set({ contextMenu: { x, y, items } });
  },

  closeContextMenu() {
    set({ contextMenu: null });
  },

  openPlaylistPicker(tracks) {
    set({ playlistPickerTracks: tracks });
  },

  closePlaylistPicker() {
    set({ playlistPickerTracks: null });
  },

  setCreateMenuOpen(createMenuOpen) {
    set({ createMenuOpen });
  },

  openAccountModal(accountModal) {
    set({ accountModal });
  },

  closeAccountModal() {
    set({ accountModal: null });
  },

  setOutputPickerOpen(outputPickerOpen) {
    set({ outputPickerOpen });
  },

  openDevicePicker() {
    set({ devicePickerOpen: true });
  },

  closeDevicePicker() {
    set({ devicePickerOpen: false });
  },

  toast(message, kind = "info", duration = 3500, action) {
    const id = `t_${++toastSeq}`;
    const item: ToastItem = { id, message, kind, duration, action };
    set((s) => ({ toasts: [...s.toasts.slice(-3), item] }));
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      get().dismissToast(id);
    }, duration);
    toastTimers.set(id, timer);
    return id;
  },

  dismissToast(id) {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  setHoverArt(hoverArt) {
    set({ hoverArt });
  },

  bumpHomeReload() {
    set((s) => ({ homeReloadNonce: s.homeReloadNonce + 1 }));
  },
}));

/** Mobile press-tint helper matching desktop's CoverGlow hover reactivity. */
export function tintHoverHandlers(thumb: string | null | undefined) {
  return {
    onPressIn: () => useUI.getState().setHoverArt(thumb ?? null),
    onPressOut: () => useUI.getState().setHoverArt(null),
  };
}
