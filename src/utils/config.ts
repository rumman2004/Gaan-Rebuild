import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;

export const SUPABASE_URL =
  extra.supabaseUrl ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.GAAN_SUPABASE_URL : "") ||
  "";

export const SUPABASE_ANON_KEY =
  extra.supabaseAnonKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || process.env.GAAN_SUPABASE_KEY : "") ||
  "";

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
