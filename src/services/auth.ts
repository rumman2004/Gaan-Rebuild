/**
 * Supabase Auth & Profile Service — mobile port of SOURCE electron/supabase.ts.
 * Supports username+password (synthetic email), Google OAuth PKCE via expo-web-browser
 * + gaan://oauth/callback, guest mode, display names, and Keystore/Keychain token sealing.
 */
import "react-native-url-polyfill/auto";
import "../utils/installWebCrypto";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import type { AuthMode, SessionInfo } from "../types";
import { AVATAR_BUCKET, AVATAR_MAX_BYTES, avatarObjectPath, isValidAvatarPath, type AvatarUploadMime } from "../utils/avatar";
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
import { moveGuestSpotify } from "./spotify";
import { changeOwner, currentOwner, newDeviceId, readData, readDataSync, serializeData, writeData } from "./storage";

async function transitionAccountOwner(userId: string, isNewAccount: boolean): Promise<void> {
  await serializeData(async () => {
    const previous = currentOwner();
    const migrateGuest = previous === "guest" && isNewAccount;
    await changeOwner(userId, migrateGuest);
    if (migrateGuest) await moveGuestSpotify(userId);
  });
}

WebBrowser.maybeCompleteAuthSession();

export interface LocalProfile {
  mode: AuthMode;
  userId?: string;
  username?: string;
  pendingUsername?: boolean;
  displayName?: string;
  avatarPath?: string | null;
  avatarUpdatedAt?: string | null;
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
const sessionReadyListeners = new Set<() => void>();
const tokenListeners = new Set<(event: string, session: Session | null) => void>();
let initPromise: Promise<SessionInfo> | null = null;
let refreshingSession: Promise<string | null> | null = null;

export function onAuthChanged(cb: (info: SessionInfo) => void): () => void {
  authListeners.add(cb);
  return () => authListeners.delete(cb);
}

export function onSessionReady(cb: () => void): () => void {
  sessionReadyListeners.add(cb);
  return () => sessionReadyListeners.delete(cb);
}

export function onAuthTokenEvent(cb: (event: string, session: Session | null) => void): () => void {
  tokenListeners.add(cb);
  return () => tokenListeners.delete(cb);
}

export function getAccessToken(): string | null {
  return currentSession?.access_token ?? null;
}

function emitTokenEvent(event: string, session: Session | null): void {
  for (const cb of tokenListeners) {
    try {
      cb(event, session);
    } catch {
      /* ignore */
    }
  }
}

function emitSessionReady(): void {
  for (const cb of sessionReadyListeners) {
    try {
      cb();
    } catch {
      /* ignore */
    }
  }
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
    const token = session?.access_token;
    if (token) {
      queueMicrotask(() => {
        void client?.realtime?.setAuth?.(token)?.catch?.(() => undefined);
      });
    }
    if (event === "TOKEN_REFRESHED" || event === "SIGNED_IN" || event === "SIGNED_OUT") {
      queueMicrotask(() => emitTokenEvent(event, session));
    }
  });
  return client;
}

function requireSupabase(): SupabaseClient {
  const c = getSupabaseClient();
  if (!c) {
    throw new Error(
      "Accounts are unavailable — set GAAN_SUPABASE_URL and GAAN_SUPABASE_KEY in .env."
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
    avatarPath: patch.avatarPath ?? (sameAccount ? cur.avatarPath : undefined),
    avatarUpdatedAt: patch.avatarUpdatedAt ?? (sameAccount ? cur.avatarUpdatedAt : undefined),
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
    avatarPath: p.mode === "account" ? p.avatarPath ?? null : null,
    avatarUpdatedAt: p.mode === "account" ? p.avatarUpdatedAt ?? null : null,
    suggestedDisplayName: p.suggestedDisplayName,
    freshInstall,
    needsUsername: p.mode === "account" && p.pendingUsername === true,
  };
}

function isPermanentAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const status = typeof e.status === "number" ? e.status : 0;
  const code = typeof e.code === "string" ? e.code : "";
  const msg = typeof e.message === "string" ? e.message : "";
  if (status === 400 || status === 401 || status === 403) return true;
  return /invalid_grant|refresh_token_not_found|refresh token.*not found|invalid refresh token|token has been revoked/i.test(
    `${code} ${msg}`
  );
}

export function setAuthForeground(active: boolean): void {
  const c = getSupabaseClient();
  if (!c) return;
  try {
    if (active) c.auth.startAutoRefresh?.();
    else c.auth.stopAutoRefresh?.();
  } catch {
    /* ignore in mocked clients */
  }
}

export async function initAuth(): Promise<SessionInfo> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await readData("profile");
    const c = getSupabaseClient();
    if (c) {
      const raw = await getSecret(AUTH_SECRET_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { access_token?: string; refresh_token?: string };
          if (parsed.access_token && parsed.refresh_token) {
            if (
              currentSession?.access_token !== parsed.access_token ||
              currentSession?.refresh_token !== parsed.refresh_token
            ) {
              const { data, error } = await c.auth.setSession({
                access_token: parsed.access_token,
                refresh_token: parsed.refresh_token,
              });
              if (!error && data.session) {
                currentSession = data.session;
                const exp = typeof data.session.expires_at === "number" ? data.session.expires_at * 1000 : 0;
                if (exp && exp <= Date.now() + 60_000 && data.session.refresh_token && typeof c.auth.refreshSession === "function") {
                  const refreshed = await c.auth.refreshSession({ refresh_token: data.session.refresh_token });
                  if (!refreshed.error && refreshed.data.session) {
                    currentSession = refreshed.data.session;
                    await persistSession(refreshed.data.session);
                  } else if (refreshed.error && isPermanentAuthError(refreshed.error)) {
                    currentSession = null;
                    await deleteSecret(AUTH_SECRET_KEY);
                  }
                }
              } else if (error && isPermanentAuthError(error)) {
                currentSession = null;
                await deleteSecret(AUTH_SECRET_KEY);
              }
            }
          }
        } catch (err) {
          if (err instanceof SyntaxError || isPermanentAuthError(err)) {
            await deleteSecret(AUTH_SECRET_KEY);
          }
        }
      }
      if (authenticatedUserId()) {
        const token = currentSession?.access_token;
        if (token) void c.realtime?.setAuth?.(token)?.catch?.(() => undefined);
        setAuthForeground(true);
        emitSessionReady();
      }
    }
    return sessionInfoSync();
  })().finally(() => {
    initPromise = null;
  });
  return initPromise;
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

/** Ensures cloud sync has a fresh, non-expired JWT (recovering after mobile background suspension). */
export async function ensureAuthenticatedUserId(): Promise<string | null> {
  const live = authenticatedUserId();
  if (live) return live;
  const p = readProfile();
  if (p?.mode !== "account" || !p.userId) return null;
  const c = getSupabaseClient();
  if (!c) return null;

  if (!refreshingSession) {
    refreshingSession = (async () => {
      try {
        if (currentSession?.refresh_token && typeof c.auth.refreshSession === "function") {
          const { data, error } = await c.auth.refreshSession({ refresh_token: currentSession.refresh_token });
          if (!error && data.session) {
            currentSession = data.session;
            await persistSession(data.session);
            if (data.session.access_token) {
              void c.realtime?.setAuth?.(data.session.access_token)?.catch?.(() => undefined);
            }
          } else if (error && isPermanentAuthError(error)) {
            currentSession = null;
            await deleteSecret(AUTH_SECRET_KEY);
          }
        } else {
          await initAuth();
        }
        return authenticatedUserId();
      } catch {
        return authenticatedUserId();
      } finally {
        refreshingSession = null;
      }
    })();
  }
  return refreshingSession;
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
    let changed = false;
    if ((remote ?? undefined) !== profile.displayName) {
      await patchAccount(userId, { displayName: remote ?? undefined });
      changed = true;
    }
    if (await syncProfileAvatar()) changed = true;
    return changed;
  } catch {
    return false;
  }
}

async function fetchProfileAvatar(userId: string): Promise<{ avatarPath: string | null; avatarUpdatedAt: string | null }> {
  const { data, error } = await requireSupabase()
    .from("profiles")
    .select("avatar_path, avatar_updated_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return { avatarPath: null, avatarUpdatedAt: null };
  const row = data as { avatar_path?: unknown; avatar_updated_at?: unknown };
  const avatarPath = typeof row.avatar_path === "string" && isValidAvatarPath(row.avatar_path, userId) ? row.avatar_path : null;
  const avatarUpdatedAt = typeof row.avatar_updated_at === "string" ? row.avatar_updated_at : null;
  return { avatarPath, avatarUpdatedAt };
}

export async function syncProfileAvatar(): Promise<boolean> {
  const profile = readProfile();
  const userId = authenticatedUserId();
  if (profile?.mode !== "account" || !userId) return false;
  try {
    const remote = await fetchProfileAvatar(userId);
    if ((remote.avatarPath ?? null) === (profile.avatarPath ?? null) &&
        (remote.avatarUpdatedAt ?? null) === (profile.avatarUpdatedAt ?? null)) {
      return false;
    }
    await patchAccount(userId, {
      avatarPath: remote.avatarPath,
      avatarUpdatedAt: remote.avatarUpdatedAt,
    });
    return true;
  } catch {
    return false;
  }
}

export async function uploadAvatar(bytes: Uint8Array, contentType: AvatarUploadMime): Promise<SessionInfo> {
  const profile = readProfile();
  const userId = authenticatedUserId();
  if (profile?.mode !== "account" || !userId) {
    throw new Error("Sign in to upload a profile picture.");
  }
  if (!(bytes instanceof Uint8Array) || bytes.byteLength <= 0 || bytes.byteLength > AVATAR_MAX_BYTES) {
    throw new Error("Profile picture must be between 1 byte and 2 MB.");
  }
  if (contentType !== "image/jpeg" && contentType !== "image/webp") {
    throw new Error("Profile picture must be JPEG or WebP.");
  }

  const ext = contentType === "image/webp" ? "webp" : "jpg";
  const path = avatarObjectPath(userId, ext);
  const c = requireSupabase();

  const { error: uploadErr } = await c.storage.from(AVATAR_BUCKET).upload(path, bytes, {
    contentType,
    upsert: true,
    cacheControl: "3600",
  });
  if (uploadErr) throw new Error(uploadErr.message || "Could not upload profile picture.");

  const staleCandidates = ["jpg", "jpeg", "png", "webp"]
    .map((candidate) => `${userId}/avatar.${candidate}`)
    .filter((candidate) => candidate !== path);
  if (profile.avatarPath && profile.avatarPath !== path && !staleCandidates.includes(profile.avatarPath)) {
    staleCandidates.push(profile.avatarPath);
  }
  void c.storage.from(AVATAR_BUCKET).remove(staleCandidates).catch(() => undefined);

  const { data: rpcData, error: rpcErr } = await c.rpc("set_my_avatar", { path });
  if (rpcErr) throw new Error(rpcErr.message || "Could not save profile picture.");

  const rec = (rpcData ?? {}) as { avatarPath?: unknown; avatarUpdatedAt?: unknown };
  const avatarPath = typeof rec.avatarPath === "string" ? rec.avatarPath : path;
  const avatarUpdatedAt = typeof rec.avatarUpdatedAt === "string" ? rec.avatarUpdatedAt : new Date().toISOString();
  await patchAccount(userId, { avatarPath, avatarUpdatedAt });
  return sessionInfoSync();
}

export async function removeAvatar(): Promise<SessionInfo> {
  const profile = readProfile();
  const userId = authenticatedUserId();
  if (profile?.mode !== "account" || !userId) {
    throw new Error("Sign in to remove your profile picture.");
  }
  const c = requireSupabase();
  const candidates = ["jpg", "jpeg", "png", "webp"].map((ext) => `${userId}/avatar.${ext}`);
  if (profile.avatarPath && !candidates.includes(profile.avatarPath)) {
    candidates.push(profile.avatarPath);
  }
  const { error: rmErr } = await c.storage.from(AVATAR_BUCKET).remove(candidates);
  if (rmErr) throw new Error(rmErr.message || "Could not delete profile picture.");

  const { data: rpcData, error: rpcErr } = await c.rpc("clear_my_avatar");
  if (rpcErr) throw new Error(rpcErr.message || "Could not clear profile picture.");

  const rec = (rpcData ?? {}) as { avatarUpdatedAt?: unknown };
  const avatarUpdatedAt = typeof rec.avatarUpdatedAt === "string" ? rec.avatarUpdatedAt : new Date().toISOString();
  await patchAccount(userId, { avatarPath: null, avatarUpdatedAt });
  return sessionInfoSync();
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
  await transitionAccountOwner(userId, true);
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
  await transitionAccountOwner(userId, false);
  const profile = await accountProfile(userId, { username: clean });
  return { mode: profile.mode, userId, username: profile.username ?? clean, freshInstall: false, isNewAccount: false };
}

interface OAuthCallbackParams {
  code: string | null;
  errorDescription: string | null;
}

let inFlightGoogleExchange: { code: string; promise: Promise<SessionInfo> } | null = null;
let recentGoogleExchange: { code: string; info: SessionInfo; at: number } | null = null;
let pendingGoogleResolve: ((info: SessionInfo) => void) | null = null;
let pendingGoogleReject: ((err: Error) => void) | null = null;
let pendingGooglePromise: Promise<SessionInfo> | null = null;

export function isGoogleOAuthCallbackUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith("gaan://oauth/callback") || url.startsWith("gaan://auth/callback")) return true;
  if (url.startsWith("bytune://oauth/callback") || url.startsWith("bytune://auth/callback")) return true;
  return /^(?:exp|exps|https?):\/\/.*\/--\/oauth\/callback(?:[?#]|$)/i.test(url) ||
    /^(?:exp|exps):\/\/.*\/oauth\/callback(?:[?#]|$)/i.test(url);
}

function parseOAuthCallbackParams(url: string): OAuthCallbackParams {
  try {
    const parsed = new URL(url);
    const hashParams = new URLSearchParams(parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash);
    const code =
      parsed.searchParams.get("code") ??
      hashParams.get("code") ??
      parsed.searchParams.get("token") ??
      hashParams.get("token");
    const errorDescription =
      parsed.searchParams.get("error_description") ??
      hashParams.get("error_description") ??
      parsed.searchParams.get("error") ??
      hashParams.get("error");
    if (code || errorDescription) {
      return { code, errorDescription };
    }
  } catch {
    /* fall back to Linking.parse for non-standard deep link URLs */
  }
  const linked = Linking.parse(url);
  const rawCode = linked.queryParams?.code ?? linked.queryParams?.token;
  const rawErr = linked.queryParams?.error_description ?? linked.queryParams?.error;
  return {
    code: typeof rawCode === "string" && rawCode ? rawCode : null,
    errorDescription: typeof rawErr === "string" && rawErr ? rawErr : null,
  };
}

function resolveGoogleRedirectUri(): string {
  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  if (isExpoGo) {
    const expoGoUrl = Linking.createURL("oauth/callback", { scheme: "gaan" });
    if (expoGoUrl) return expoGoUrl;
  }
  return OAUTH_REDIRECT;
}

export async function handleGoogleCallbackUrl(url: string): Promise<SessionInfo | null> {
  if (!isGoogleOAuthCallbackUrl(url)) return null;
  const { code, errorDescription } = parseOAuthCallbackParams(url);
  if (!code) {
    const err = new Error((errorDescription ?? "Google sign-in didn't complete.").slice(0, 300));
    pendingGoogleReject?.(err);
    pendingGoogleResolve = null;
    pendingGoogleReject = null;
    throw err;
  }
  const promise = finishGoogleSignIn(code);
  pendingGooglePromise = promise;
  try {
    const info = await promise;
    pendingGoogleResolve?.(info);
    return info;
  } catch (err) {
    const failure = err instanceof Error ? err : new Error("Google sign-in didn't complete.");
    pendingGoogleReject?.(failure);
    throw failure;
  } finally {
    pendingGoogleResolve = null;
    pendingGoogleReject = null;
  }
}

export async function signInGoogle(): Promise<SessionInfo> {
  const c = requireSupabase();
  const redirectUri = resolveGoogleRedirectUri();
  const { data, error } = await c.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: redirectUri,
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data?.url) throw new Error(error?.message ?? "Could not start Google sign-in.");

  pendingGooglePromise = null;
  const deepLinkPromise = new Promise<SessionInfo>((resolve, reject) => {
    pendingGoogleResolve = resolve;
    pendingGoogleReject = reject;
  });

  try {
    if (__DEV__) {
      console.log("[GaanAuth] signInGoogle start:", redirectUri);
    }
    const res = await WebBrowser.openAuthSessionAsync(data.url, redirectUri);
    if (__DEV__) {
      console.log("[GaanAuth] openAuthSessionAsync result:", res.type);
    }
    if (res.type === "success" && res.url) {
      const { code, errorDescription } = parseOAuthCallbackParams(res.url);
      if (!code) {
        const msg = errorDescription ?? "Google sign-in didn't complete.";
        throw new Error(msg.slice(0, 300));
      }
      return await finishGoogleSignIn(code);
    }

    // Android Chrome Custom Tabs sometimes resolves `dismiss` right as Linking
    // delivers the OAuth callback Intent to MainActivity — wait briefly for it.
    if (pendingGooglePromise) {
      return await pendingGooglePromise;
    }

    const delivered = await Promise.race<SessionInfo | null>([
      deepLinkPromise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (delivered) return delivered;

    throw new Error(
      res.type === "cancel" || res.type === "dismiss"
        ? "Google sign-in was cancelled."
        : "Google sign-in didn't complete."
    );
  } finally {
    pendingGoogleResolve = null;
    pendingGoogleReject = null;
    pendingGooglePromise = null;
  }
}

export async function finishGoogleSignIn(code: string): Promise<SessionInfo> {
  if (recentGoogleExchange && recentGoogleExchange.code === code && Date.now() - recentGoogleExchange.at < 30_000) {
    return recentGoogleExchange.info;
  }
  if (inFlightGoogleExchange && inFlightGoogleExchange.code === code) {
    return inFlightGoogleExchange.promise;
  }

  const run = (async (): Promise<SessionInfo> => {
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

    let info: SessionInfo;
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
      await transitionAccountOwner(userId, true);
      const profile = await accountProfile(userId, { username, pendingUsername: true, suggestedDisplayName: suggested });
      info = { mode: profile.mode, userId, username, freshInstall: false, needsUsername: true, isNewAccount: true };
    } else {
      username = existing.username;
      await transitionAccountOwner(userId, false);
      const profile = await accountProfile(userId, { username });
      info = { mode: profile.mode, userId, username, freshInstall: false, isNewAccount: false };
    }

    recentGoogleExchange = { code, info, at: Date.now() };
    return info;
  })();

  inFlightGoogleExchange = { code, promise: run };
  try {
    return await run;
  } finally {
    if (inFlightGoogleExchange?.code === code) {
      inFlightGoogleExchange = null;
    }
  }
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
  await serializeData(() => changeOwner("guest", false));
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
  await serializeData(() => changeOwner("guest", false));
  emitAuthChanged();
  return { mode: null, userId: null, username: null, freshInstall: false };
}
