import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

export const SUPABASE_URL =
  extra.supabaseUrl ||
  (typeof process !== "undefined" ? process.env.GAAN_SUPABASE_URL : "") ||
  "";

export const SUPABASE_ANON_KEY =
  extra.supabaseAnonKey ||
  (typeof process !== "undefined" ? process.env.GAAN_SUPABASE_KEY : "") ||
  "";

export const SUPABASE_PROJECT_REF = "hbzwisaftgjkcnnknhou";

function keyProjectRef(key: string): string | null {
  if (!key.startsWith("eyJ")) return null;
  try {
    const segment = key.split(".")[1] ?? "";
    const encoded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
    const payload = JSON.parse(globalThis.atob(encoded)) as { ref?: unknown; iss?: unknown };
    if (typeof payload.ref === "string") return payload.ref;
    if (typeof payload.iss === "string") return payload.iss.match(/https:\/\/([a-z0-9]+)\.supabase\.co\//i)?.[1] ?? null;
  } catch {
    return null;
  }
  return null;
}

function isPublicSupabaseKey(key: string): boolean {
  if (key.startsWith("sb_publishable_")) return true;
  if (!/^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(key)) return false;
  try {
    const segment = key.split(".")[1];
    const encoded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=");
    const payload = JSON.parse(globalThis.atob(encoded)) as { role?: unknown };
    return payload.role === "anon";
  } catch {
    return false;
  }
}

export function assertSupabaseConfig(): void {
  if (!SUPABASE_URL) throw new Error("GAAN_SUPABASE_URL is required.");
  if (!SUPABASE_ANON_KEY) throw new Error("GAAN_SUPABASE_KEY is required.");
  let url: URL;
  try {
    url = new URL(SUPABASE_URL);
  } catch {
    throw new Error("GAAN_SUPABASE_URL must be a valid HTTPS Supabase URL.");
  }
  if (url.protocol !== "https:" || url.hostname !== `${SUPABASE_PROJECT_REF}.supabase.co`) {
    throw new Error(`GAAN_SUPABASE_URL must target Supabase project ${SUPABASE_PROJECT_REF}.`);
  }
  if (SUPABASE_ANON_KEY.startsWith("sb_secret_")) {
    throw new Error("GAAN_SUPABASE_KEY must be the public publishable/anon key, not a secret key.");
  }
  if (!isPublicSupabaseKey(SUPABASE_ANON_KEY)) {
    throw new Error("GAAN_SUPABASE_KEY is not a recognized public Supabase key.");
  }
  const ref = keyProjectRef(SUPABASE_ANON_KEY);
  if (ref && ref !== SUPABASE_PROJECT_REF) {
    throw new Error(`GAAN_SUPABASE_KEY targets Supabase project ${ref}, expected ${SUPABASE_PROJECT_REF}.`);
  }
}

export async function verifySupabaseProject(): Promise<void> {
  assertSupabaseConfig();
  let response: Response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
      signal: controller.signal,
    });
  } catch {
    throw new Error("The expected Supabase project could not be reached.");
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error("GAAN_SUPABASE_KEY does not belong to the expected Supabase project.");
}

export const YOUTUBE_PO_TOKEN_API_KEY =
  extra.youtubePoTokenApiKey ||
  (typeof process !== "undefined" ? process.env.GAAN_YOUTUBE_API_KEY : "") ||
  "";

/** Deep-link scheme used for the Google OAuth redirect back into the app. */
export const OAUTH_PROTOCOL = "gaan";
export const OAUTH_REDIRECT = "gaan://oauth/callback";

/** Local JSON stores replicated to the cloud when signed in. */
export const SYNCED_STORES = [
  "library",
  "settings",
  "recent-searches",
  "listening-signals",
  "listening-history",
  "artist-meta-cache",
] as const;

export const syntheticEmail = (username: string): string =>
  `${username.toLowerCase().replace(/@/g, "--")}@users.gaan.local`;
