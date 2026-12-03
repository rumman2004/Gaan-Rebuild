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

export const DEFAULT_GEMINI_KEY =
  extra.geminiApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_GEMINI_API_KEY || process.env.GEMINI_API_KEY : "") ||
  "";
export const DEFAULT_GROQ_KEY =
  extra.groqApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_GROQ_API_KEY || process.env.GROQ_API_KEY : "") ||
  "";
export const DEFAULT_NVIDIA_KEY =
  extra.nvidiaApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_NVIDIA_API_KEY || process.env.NVIDIA_API_KEY : "") ||
  "";
export const DEFAULT_NVIDIA_MODEL =
  extra.nvidiaModel ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_NVIDIA_MODEL || process.env.NVIDIA_MODEL : "") ||
  "";
export const DEFAULT_OPENROUTER_KEY =
  extra.openrouterApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY : "") ||
  "";
export const DEFAULT_OPENROUTER_MODEL =
  extra.openrouterModel ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_OPENROUTER_MODEL || process.env.OPENROUTER_MODEL : "") ||
  "";
export const DEFAULT_COHERE_KEY =
  extra.cohereApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_COHERE_API_KEY || process.env.COHERE_API_KEY : "") ||
  "";
export const DEFAULT_OPENAI_KEY =
  extra.openaiApiKey ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_OPENAI_API_KEY || process.env.OPENAI_API_KEY : "") ||
  "";
export const DEFAULT_OPENAI_BASE_URL =
  extra.openaiBaseUrl ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_OPENAI_BASE_URL || process.env.OPENAI_BASE_URL : "") ||
  "";
export const DEFAULT_OPENAI_MODEL =
  extra.openaiModel ||
  (typeof process !== "undefined" ? process.env.EXPO_PUBLIC_OPENAI_MODEL || process.env.OPENAI_MODEL : "") ||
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
