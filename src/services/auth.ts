/**
 * Supabase Auth & Profile Service — mobile port of SOURCE electron/supabase.ts.
 * Supports username+password (synthetic email), Google OAuth PKCE via expo-web-browser
 * + gaan://oauth/callback, guest mode, display names, and Keystore/Keychain token sealing.
 */
import "react-native-url-polyfill/auto";
import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from "@supabase/supabase-js";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import type { AuthMode, SessionInfo } from "../types";
import {
  DISPLAY_NAME_MAX,
  displayNameProblem,
  normalizeDisplayName,
  normalizeUsername,
  passwordProblem,
  usernameProblem,
} from "../utils/accountValidators";
import { OAUTH_REDIRECT, SUPABASE_ANON_KEY, SUPABASE_URL, syntheticEmail } from "../utils/config";
import { deleteSecret, getSecret, setSecret } from "./secure";
import { newDeviceId, readData, readDataSync, writeData } from "./storage";

WebBrowser.maybeCompleteAuthSession();

export interface LocalProfile {
  mode: AuthMode;
  userId?: string;
  username?: string;
  pendingUsername?: boolean;
  displayName?: string;
  displayNamePending?: boolean;
  suggestedDisplayName?: string;
  deviceId: string;
  createdAt: number;
}

const AUTH_SECRET_KEY = "supabase_session";
let client: SupabaseClient | null = null;
let currentSession: Session | null = null;
let freshInstall = false;
let carriedName: string | null = null;
const authListeners = new Set<(info: SessionInfo) => void>();
const playbackAuthListeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();

export function onAuthChanged(cb: (info: SessionInfo) => void): () => void {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

export function onPlaybackAuthChanged(cb: (event: AuthChangeEvent, session: Session | null) => void): () => void {
  playbackAuthListeners.add(cb);
  return () => playbackAuthListeners.delete(cb);
}

function emitAuthChanged(): void {
  const info = sessionInfoSync();
  for (const cb of authListeners) {
    try {
      cb(info);
    } catch {
      /* ignore */
    }
  }
}

export function isConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSupabaseClient(): SupabaseClient | null {
  if (client) return client;
  if (!isConfigured()) return null;
  client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
  client.auth.onAuthStateChange((event, session) => {
    currentSession = session;
    void persistSession(session);
    for (const listener of playbackAuthListeners) {
      try {
        listener(event, session);
      } catch (error) {
        console.error("[Gaan] Playback auth listener failed:", error);
      }
    }
  });
  return client;
}

function requireSupabase(): SupabaseClient {
  const c = getSupabaseClient();
  if (!c) {
    throw new Error(
      "Accounts are unavailable — set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env."
    );
  }
  return c;
}

async function persistSession(session: Session | null): Promise<void> {
  if (!session) {
    await deleteSecret(AUTH_SECRET_KEY);
    return;
  }
  await setSecret(
    AUTH_SECRET_KEY,
    JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    })
  );
}

function readProfile(): LocalProfile | null {
  return (readDataSync("profile") as LocalProfile | null) ?? null;
}

async function writeProfile(patch: Partial<LocalProfile>): Promise<LocalProfile> {
  const cur = readProfile();
  const next: LocalProfile = {
    mode: patch.mode ?? cur?.mode ?? "guest",
    deviceId: cur?.deviceId ?? newDeviceId(),
    createdAt: cur?.createdAt ?? Date.now(),
    ...cur,
    ...patch,
  };
  await writeData("profile", next);
  emitAuthChanged();
  return next;
}

async function accountProfile(userId: string, patch: Partial<LocalProfile>): Promise<LocalProfile> {
  const cur = readProfile();
  const sameAccount = cur?.mode === "account" && cur.userId === userId;
  return writeProfile({
    mode: "account",
    userId,
    username: patch.username ?? (sameAccount ? cur.username : undefined),
    pendingUsername: patch.pendingUsername ?? (sameAccount ? cur.pendingUsername : false),
    displayName: patch.displayName ?? (sameAccount ? cur.displayName : undefined),
    displayNamePending: patch.displayNamePending ?? (sameAccount ? cur.displayNamePending : undefined),
    suggestedDisplayName: patch.suggestedDisplayName,
  });
}

export function sessionInfoSync(): SessionInfo {
  const p = readProfile();
  if (!p) return { mode: null, userId: null, username: null, freshInstall };
  return {
    mode: p.mode,
    userId: p.mode === "account" ? p.userId ?? null : null,
    username: p.mode === "account" ? p.username ?? null : null,
    displayName: p.displayName ?? null,
    suggestedDisplayName: p.suggestedDisplayName,
    freshInstall,
    needsUsername: p.mode === "account" && p.pendingUsername === true,
  };
}

export async function initAuth(): Promise<SessionInfo> {
  await readData("profile");
  const c = getSupabaseClient();
  if (c) {
    const raw = await getSecret(AUTH_SECRET_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
        if (parsed.access_token && parsed.refresh_token) {
          const { data } = await c.auth.setSession({
            access_token: parsed.access_token,
            refresh_token: parsed.refresh_token,
          });
          currentSession = data.session;
        }
      } catch {
        await deleteSecret(AUTH_SECRET_KEY);
      }
    }
  }
  return sessionInfoSync();
}

export function authenticatedUserId(): string | null {
  const s = currentSession;
  if (!s?.user?.id || !s.access_token) return null;
  const expiresAt = typeof s.expires_at === "number" ? s.expires_at * 1000 : 0;
  if (expiresAt && expiresAt <= Date.now()) return null;
  const p = readProfile();
  if (p?.mode !== "account") return null;
  return p.userId === s.user.id ? s.user.id : null;
}

function nameError(message: string): Error {
  if (/schema cache|could not find the table|does not exist/i.test(message)) {
    return new Error("Display names aren't set up on GAAN's server yet.");
  }
  return new Error(message);
}

async function fetchDisplayName(userId: string): Promise<string | null> {
  const { data, error } = await requireSupabase()
    .from("display_names")
    .select("name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw nameError(error.message);
  return typeof data?.name === "string" ? data.name : null;
}

async function pushDisplayName(userId: string, name: string): Promise<void> {
  const { error } = await requireSupabase().from("display_names").upsert({ user_id: userId, name });
  if (error) throw nameError(error.message);
}

async function patchAccount(userId: string, patch: Partial<LocalProfile>): Promise<void> {
  const profile = readProfile();
  if (profile?.mode === "account" && profile.userId === userId) {
    await writeProfile({ ...patch, mode: "account" });
  }
}

async function claimDisplayName(userId: string, name: string): Promise<void> {
  let pending = false;
  try {
    await pushDisplayName(userId, name);
  } catch {
    pending = true;
  }
  await patchAccount(userId, {
    displayName: name,
    displayNamePending: pending || undefined,
    suggestedDisplayName: undefined,
  });
}

export async function setDisplayName(raw: string): Promise<SessionInfo> {
  const name = normalizeDisplayName(raw);
  const problem = displayNameProblem(name);
  if (problem) throw new Error(problem);
  const profile = readProfile();
  if (profile?.mode === "guest") {
    await writeProfile({ mode: "guest", displayName: name });
    return sessionInfoSync();
  }
  const userId = authenticatedUserId();
  if (profile?.mode !== "account" || !userId) throw new Error("Sign in again to change your display name.");
  await pushDisplayName(userId, name);
  await patchAccount(userId, { displayName: name, displayNamePending: undefined });
  return sessionInfoSync();
}

export async function syncDisplayName(): Promise<boolean> {
  const profile = readProfile();
  const userId = authenticatedUserId();
  if (profile?.mode !== "account" || !userId) return false;
  try {
    if (profile.displayNamePending && profile.displayName) {
      await pushDisplayName(userId, profile.displayName);
      await patchAccount(userId, { displayNamePending: undefined });
      return false;
    }
    const remote = await fetchDisplayName(userId);
    if ((remote ?? undefined) === profile.displayName) return false;
    await patchAccount(userId, { displayName: remote ?? undefined });
    return true;
  } catch {
    return false;
  }
}

export async function usernameAvailable(username: string): Promise<boolean> {
  const clean = normalizeUsername(username);
  const { data, error } = await requireSupabase()
    .from("profiles")
    .select("username")
    .eq("username", clean)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data == null;
}

export async function usernameAvailableToUser(username: string, userId: string | null): Promise<boolean> {
  const clean = normalizeUsername(username);
  const { data, error } = await requireSupabase()
    .from("profiles")
    .select("id")
    .eq("username", clean)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data == null || (userId != null && data.id === userId);
}

export async function signUp(username: string, password: string, displayName: string): Promise<SessionInfo> {
  const clean = normalizeUsername(username);
  const name = normalizeDisplayName(displayName);
  const problem = usernameProblem(clean) ?? passwordProblem(password) ?? displayNameProblem(name);
  if (problem) throw new Error(problem);
  if (!(await usernameAvailable(clean))) throw new Error("That username is already taken.");

  const { data, error } = await requireSupabase().auth.signUp({
    email: syntheticEmail(clean),
    password,
  });
  if (error) throw new Error(error.message);
  const userId = data.user?.id;
  if (!userId) throw new Error("Sign-up failed — no user returned.");

  const { error: pErr } = await requireSupabase().from("profiles").insert({ id: userId, username: clean });
  if (pErr) throw new Error(pErr.message);

  if (!data.session) {
    throw new Error("Account created but email confirmation is enabled in Supabase.");
  }
  currentSession = data.session;
  await persistSession(data.session);
  const profile = await accountProfile(userId, { username: clean });
  await claimDisplayName(userId, name);
  return { mode: profile.mode, userId, username: clean, displayName: name, freshInstall: false, isNewAccount: true };
}

export async function signIn(username: string, password: string): Promise<SessionInfo> {
  const clean = normalizeUsername(username);
  if (!clean || !password) throw new Error("Enter your username and password.");
  const { data, error } = await requireSupabase().auth.signInWithPassword({
    email: syntheticEmail(clean),
    password,
  });
  if (error) throw new Error("Wrong username or password.");
  currentSession = data.session;
  await persistSession(data.session);
  const userId = data.user.id;
  const profile = await accountProfile(userId, { username: clean });
  return { mode: profile.mode, userId, username: profile.username ?? clean, freshInstall: false, isNewAccount: false };
}

export async function signInGoogle(): Promise<SessionInfo> {
  const c = requireSupabase();
  const redirectUri = Linking.createURL("oauth/callback", { scheme: "gaan" });
  const { data, error } = await c.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: redirectUri || OAUTH_REDIRECT,
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data?.url) throw new Error(error?.message ?? "Could not start Google sign-in.");

  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectUri || OAUTH_REDIRECT);
  if (res.type !== "success" || !res.url) {
    throw new Error(res.type === "cancel" || res.type === "dismiss" ? "Google sign-in was cancelled." : "Google sign-in didn't complete.");
  }

  const parsed = new URL(res.url);
  const code = parsed.searchParams.get("code");
  if (!code) {
    const desc = parsed.searchParams.get("error_description") ?? "Google sign-in didn't complete.";
    throw new Error(desc.slice(0, 300));
  }
  return finishGoogleSignIn(code);
}

export async function finishGoogleSignIn(code: string): Promise<SessionInfo> {
  const { data, error } = await requireSupabase().auth.exchangeCodeForSession(code);
  if (error) throw new Error(error.message);
  currentSession = data.session;
  await persistSession(data.session);

  const userId = data.user.id;
  let username = (data.user.user_metadata?.user_name ?? data.user.user_metadata?.name ?? "")
    .toString()
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase()
    .slice(0, 20);
  if (username.length < 3) username = `user${userId.slice(0, 8).replace(/[^a-z0-9]/g, "")}`;

  const { data: existing } = await requireSupabase()
    .from("profiles")
    .select("username")
    .eq("id", userId)
    .maybeSingle();

  if (!existing) {
    let finalName = username;
    for (let i = 0; i < 5 && !(await usernameAvailable(finalName)); i++) {
      finalName = `${username}${Math.random().toString(36).replace(/[^a-z0-9]/g, "").slice(2, 6)}`;
    }
    await requireSupabase().from("profiles").insert({ id: userId, username: finalName });
    username = finalName;
    const meta = data.user.user_metadata ?? {};
    const fromGoogle = normalizeDisplayName(
      [...normalizeDisplayName(String(meta.full_name ?? meta.name ?? ""))].slice(0, DISPLAY_NAME_MAX).join("")
    );
    const suggested = carriedName ?? (fromGoogle || undefined);
    const profile = await accountProfile(userId, { username, pendingUsername: true, suggestedDisplayName: suggested });
    return { mode: profile.mode, userId, username, freshInstall: false, needsUsername: true, isNewAccount: true };
  }

  username = existing.username;
  const profile = await accountProfile(userId, { username });
  return { mode: profile.mode, userId, username, freshInstall: false, isNewAccount: false };
}

export async function setUsername(username: string, displayName?: string): Promise<SessionInfo> {
  const clean = normalizeUsername(username);
  const name = displayName === undefined ? null : normalizeDisplayName(displayName);
  const problem = usernameProblem(clean) ?? (name === null ? null : displayNameProblem(name));
  if (problem) throw new Error(problem);
  const profile = readProfile();
  const userId = sessionInfoSync().userId ?? profile?.userId ?? null;
  if (profile?.mode !== "account" || !userId) throw new Error("Sign in first.");
  if (!(await usernameAvailableToUser(clean, userId))) throw new Error("That username is already in use.");
  const { error } = await requireSupabase().from("profiles").update({ username: clean }).eq("id", userId);
  if (error) throw new Error(error.message);
  const next = await writeProfile({ mode: "account", username: clean, pendingUsername: false });
  if (name !== null) await claimDisplayName(userId, name);
  return { mode: next.mode, userId, username: clean, freshInstall: false };
}

export async function skipUsernameClaim(displayName?: string): Promise<SessionInfo> {
  const profile = readProfile();
  if (profile?.mode === "account" && profile.pendingUsername) {
    await writeProfile({ mode: "account", pendingUsername: false, suggestedDisplayName: undefined });
    const name = normalizeDisplayName(displayName ?? "");
    if (profile.userId && !displayNameProblem(name)) await claimDisplayName(profile.userId, name);
  }
  return sessionInfoSync();
}

export async function continueAsGuest(displayName?: string): Promise<SessionInfo> {
  const given = normalizeDisplayName(displayName ?? "");
  const problem = given ? displayNameProblem(given) : null;
  if (problem) throw new Error(problem);
  currentSession = null;
  await persistSession(null);
  const was = readProfile();
  const kept = was?.mode === "guest" ? was.displayName : (carriedName ?? undefined);
  const profile = await writeProfile({
    mode: "guest",
    displayName: given || kept,
    displayNamePending: undefined,
    suggestedDisplayName: undefined,
  });
  carriedName = null;
  freshInstall = false;
  return {
    mode: profile.mode,
    userId: null,
    username: null,
    displayName: profile.displayName ?? null,
    freshInstall: false,
  };
}

export async function clearGuestProfile(): Promise<void> {
  const profile = readProfile();
  if (profile?.mode === "guest") {
    carriedName = profile.displayName ?? null;
    await writeData("profile", null);
    emitAuthChanged();
  }
}

export async function signOut(): Promise<SessionInfo> {
  try {
    await getSupabaseClient()?.auth.signOut();
  } catch {
    /* clear locally anyway */
  }
  currentSession = null;
  await persistSession(null);
  await writeData("profile", null);
  emitAuthChanged();
  return { mode: null, userId: null, username: null, freshInstall: false };
}
