/**
 * Writes `.env` and exports variables to `$GITHUB_ENV` for CI builds.
 * Supports either a full `SECRET_ENV_FILE` (.env secret) or individual
 * GitHub Actions secrets (`EXPO_PUBLIC_SUPABASE_*` / `GAAN_SUPABASE_*`).
 */
import fs from "node:fs";

const vars = {};
const rawEnv = process.env.SECRET_ENV_FILE || "";
if (rawEnv.trim()) {
  for (const line of rawEnv.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) vars[key] = val;
  }
}

const pick = (...vals) => vals.find((v) => typeof v === "string" && v.trim().length > 0)?.trim() || "";

const sbUrl = pick(
  process.env.SECRET_EXPO_PUBLIC_SUPABASE_URL,
  process.env.SECRET_GAAN_SUPABASE_URL,
  vars.EXPO_PUBLIC_SUPABASE_URL,
  vars.GAAN_SUPABASE_URL
);
const sbKey = pick(
  process.env.SECRET_EXPO_PUBLIC_SUPABASE_ANON_KEY,
  process.env.SECRET_GAAN_SUPABASE_KEY,
  vars.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  vars.GAAN_SUPABASE_KEY
);
const ytKey = pick(process.env.SECRET_GAAN_YOUTUBE_API_KEY, vars.GAAN_YOUTUBE_API_KEY);

if (sbUrl) {
  vars.EXPO_PUBLIC_SUPABASE_URL = sbUrl;
  vars.GAAN_SUPABASE_URL = sbUrl;
}
if (sbKey) {
  vars.EXPO_PUBLIC_SUPABASE_ANON_KEY = sbKey;
  vars.GAAN_SUPABASE_KEY = sbKey;
}
if (ytKey) {
  vars.GAAN_YOUTUBE_API_KEY = ytKey;
}

for (const val of Object.values(vars)) {
  if (val) console.log(`::add-mask::${val}`);
}

if (!vars.EXPO_PUBLIC_SUPABASE_URL || !vars.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
  console.error(
    "::error::Missing Supabase configuration. Add EXPO_PUBLIC_SUPABASE_URL & EXPO_PUBLIC_SUPABASE_ANON_KEY " +
      "(or GAAN_SUPABASE_URL & GAAN_SUPABASE_KEY, or ENV_FILE) to GitHub repository secrets."
  );
  process.exit(1);
}

const lines = Object.entries(vars).map(([k, v]) => `${k}=${v}`);
fs.writeFileSync(".env", `${lines.join("\n")}\n`, "utf8");
if (process.env.GITHUB_ENV) {
  fs.appendFileSync(process.env.GITHUB_ENV, `${lines.join("\n")}\n`, "utf8");
}
console.log("Configured CI env keys:", Object.keys(vars).join(", "));
