/** Market resolution — ported verbatim from SOURCE electron/market.ts. */

export type MarketSource = "override" | "os-region" | "timezone" | "default";

export interface MarketSignals {
  osRegion?: string | null;
  timeZone?: string | null;
  override?: string | null;
  isDev?: boolean;
}

export interface ResolvedMarket {
  country: string;
  source: MarketSource;
}

export const DEFAULT_MARKET = "US";

export function normalizeCountry(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : null;
}

const TZ_COUNTRY: Record<string, string> = {
  "asia/kolkata": "IN", "asia/calcutta": "IN", "asia/karachi": "PK",
  "asia/dhaka": "BD", "asia/colombo": "LK", "asia/kathmandu": "NP",
  "america/new_york": "US", "america/detroit": "US", "america/chicago": "US",
  "america/denver": "US", "america/phoenix": "US", "america/los_angeles": "US",
  "america/anchorage": "US", "pacific/honolulu": "US", "america/toronto": "CA",
  "america/vancouver": "CA", "america/winnipeg": "CA", "america/halifax": "CA",
  "america/mexico_city": "MX", "america/guatemala": "GT",
  "america/sao_paulo": "BR", "america/bahia": "BR", "america/fortaleza": "BR",
  "america/bogota": "CO", "america/lima": "PE", "america/santiago": "CL",
  "america/buenos_aires": "AR", "america/montevideo": "UY",
  "europe/london": "GB", "europe/dublin": "IE", "europe/paris": "FR",
  "europe/madrid": "ES", "europe/barcelona": "ES", "europe/lisbon": "PT",
  "europe/berlin": "DE", "europe/munich": "DE", "europe/rome": "IT",
  "europe/milan": "IT", "europe/amsterdam": "NL", "europe/brussels": "BE",
  "europe/vienna": "AT", "europe/zurich": "CH", "europe/prague": "CZ",
  "europe/warsaw": "PL", "europe/budapest": "HU", "europe/bucharest": "RO",
  "europe/athens": "GR", "europe/stockholm": "SE", "europe/oslo": "NO",
  "europe/copenhagen": "DK", "europe/helsinki": "FI", "europe/moscow": "RU",
  "europe/saint_petersburg": "RU", "europe/kiev": "UA", "europe/kyiv": "UA",
  "europe/istanbul": "TR", "europe/minsk": "BY",
  "asia/tokyo": "JP", "asia/seoul": "KR", "asia/shanghai": "CN",
  "asia/hong_kong": "HK", "asia/taipei": "TW", "asia/singapore": "SG",
  "asia/kuala_lumpur": "MY", "asia/manila": "PH", "asia/jakarta": "ID",
  "asia/bangkok": "TH", "asia/ho_chi_minh": "VN", "asia/hanoi": "VN",
  "asia/dubai": "AE", "asia/riyadh": "SA", "asia/qatar": "QA",
  "asia/kuwait": "KW", "asia/jerusalem": "IL", "asia/tel_aviv": "IL",
  "asia/amman": "JO", "asia/beirut": "LB", "asia/tehran": "IR",
  "africa/cairo": "EG", "africa/lagos": "NG", "africa/nairobi": "KE",
  "africa/accra": "GH", "africa/johannesburg": "ZA", "africa/casablanca": "MA",
  "australia/sydney": "AU", "australia/melbourne": "AU",
  "australia/brisbane": "AU", "australia/perth": "AU",
  "pacific/auckland": "NZ",
};

export function timezoneToCountry(timeZone: string | null | undefined): string | null {
  if (typeof timeZone !== "string" || !timeZone.trim()) return null;
  return TZ_COUNTRY[timeZone.trim().toLowerCase()] ?? null;
}

export function resolveMarket(signals: MarketSignals): ResolvedMarket {
  if (signals.isDev) {
    const override = normalizeCountry(signals.override);
    if (override) return { country: override, source: "override" };
  }
  const osRegion = normalizeCountry(signals.osRegion);
  if (osRegion) return { country: osRegion, source: "os-region" };
  const tz = timezoneToCountry(signals.timeZone);
  if (tz) return { country: tz, source: "timezone" };
  return { country: DEFAULT_MARKET, source: "default" };
}
