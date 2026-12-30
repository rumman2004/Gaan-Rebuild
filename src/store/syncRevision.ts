/** Reactive revision counters bumped when synced stores or listening stats update. */
import { create } from "zustand";

interface SyncRevisionState {
  statsVersion: number;
  libraryVersion: number;
  bumpStats: () => void;
  bumpLibrary: () => void;
}

export const useSyncRevision = create<SyncRevisionState>((set) => ({
  statsVersion: 0,
  libraryVersion: 0,
  bumpStats: () => set((s) => ({ statsVersion: s.statsVersion + 1 })),
  bumpLibrary: () => set((s) => ({ libraryVersion: s.libraryVersion + 1 })),
}));
