/**
 * Session Store — mobile port of SOURCE src/lib/session.ts.
 * Mirrors local auth profile (mode, userId, username, displayName) from services/auth.ts.
 */
import { create } from "zustand";
import * as auth from "../services/auth";
import type { SessionInfo } from "../types";

export type { SessionInfo };

interface SessionState extends SessionInfo {
  loaded: boolean;
  refresh(): Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  mode: null,
  userId: null,
  username: null,
  displayName: null,
  avatarPath: null,
  avatarUpdatedAt: null,
  suggestedDisplayName: undefined,
  freshInstall: false,
  needsUsername: false,
  loaded: false,

  refresh: async () => {
    try {
      const info = await auth.initAuth().catch(() => auth.sessionInfoSync());
      set({
        mode: info?.mode ?? null,
        userId: info?.userId ?? null,
        username: info?.username ?? null,
        displayName: typeof info?.displayName === "string" ? info.displayName : null,
        avatarPath: typeof info?.avatarPath === "string" ? info.avatarPath : null,
        avatarUpdatedAt: typeof info?.avatarUpdatedAt === "string" ? info.avatarUpdatedAt : null,
        suggestedDisplayName: typeof info?.suggestedDisplayName === "string" ? info.suggestedDisplayName : undefined,
        freshInstall: info?.freshInstall === true,
        needsUsername: info?.needsUsername === true,
        loaded: true,
      });
    } catch {
      set({ loaded: true });
    }
  },
}));

export function shownName(s: Pick<SessionInfo, "mode" | "username" | "displayName">): string | null {
  return s.displayName?.trim() || (s.mode === "account" ? s.username?.trim() || null : null);
}

export function watchSession(): () => void {
  const off = auth.onAuthChanged((info) => {
    useSession.setState({
      mode: info.mode ?? null,
      userId: info.userId ?? null,
      username: info.username ?? null,
      displayName: typeof info.displayName === "string" ? info.displayName : null,
      avatarPath: typeof info.avatarPath === "string" ? info.avatarPath : null,
      avatarUpdatedAt: typeof info.avatarUpdatedAt === "string" ? info.avatarUpdatedAt : null,
      suggestedDisplayName: typeof info.suggestedDisplayName === "string" ? info.suggestedDisplayName : undefined,
      freshInstall: info.freshInstall === true,
      needsUsername: info.needsUsername === true,
      loaded: true,
    });
  });
  void useSession.getState().refresh();
  return off;
}
