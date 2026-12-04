export type PlaybackDiagSeverity = "info" | "warn" | "error";

export interface PlaybackDiagEntry {
  atMs: number;
  reason: string;
  severity: PlaybackDiagSeverity;
  from?: string;
  to?: string;
  errorCode?: string | null;
  channelState?: string;
  attempt?: number;
  detail?: Record<string, string | number | boolean | null | undefined>;
}

const MAX_DIAG_BUFFER = 50;
const diagBuffer: PlaybackDiagEntry[] = [];
const SENSITIVE_KEY_RE = /(token|secret|apikey|api_key|authorization|password|anon_key|service_role)/i;
const JWT_LIKE_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9._-]{8,}(?:\.[A-Za-z0-9._-]*)?/g;
const PUBLISHABLE_KEY_RE = /\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+/g;

export function sanitizeDiagString(value: string): string {
  return value
    .replace(JWT_LIKE_RE, "[redacted-jwt]")
    .replace(PUBLISHABLE_KEY_RE, "[redacted-key]")
    .slice(0, 200);
}

function sanitizeDetail(
  detail?: Record<string, string | number | boolean | null | undefined>,
): Record<string, string | number | boolean | null> | undefined {
  if (!detail) return undefined;
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (v === undefined) continue;
    if (SENSITIVE_KEY_RE.test(k)) {
      clean[k] = "[redacted]";
    } else if (typeof v === "string") {
      clean[k] = sanitizeDiagString(v);
    } else {
      clean[k] = v;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function recordPlaybackDiag(entry: Omit<PlaybackDiagEntry, "atMs">): void {
  const normalized: PlaybackDiagEntry = {
    atMs: Date.now(),
    reason: sanitizeDiagString(entry.reason),
    severity: entry.severity,
    ...(entry.from !== undefined ? { from: entry.from } : {}),
    ...(entry.to !== undefined ? { to: entry.to } : {}),
    ...(entry.errorCode !== undefined
      ? { errorCode: entry.errorCode ? sanitizeDiagString(entry.errorCode) : null }
      : {}),
    ...(entry.channelState !== undefined ? { channelState: entry.channelState } : {}),
    ...(entry.attempt !== undefined ? { attempt: entry.attempt } : {}),
    ...(entry.detail ? { detail: sanitizeDetail(entry.detail) } : {}),
  };

  diagBuffer.push(normalized);
  if (diagBuffer.length > MAX_DIAG_BUFFER) diagBuffer.shift();

  if (!__DEV__) return;
  const prefix = `[Gaan][PlaybackSync] ${normalized.reason}`;
  const summary = {
    ...(normalized.from !== undefined || normalized.to !== undefined
      ? { transition: `${normalized.from ?? "?"}->${normalized.to ?? "?"}` }
      : {}),
    ...(normalized.errorCode !== undefined ? { errorCode: normalized.errorCode } : {}),
    ...(normalized.channelState !== undefined ? { channelState: normalized.channelState } : {}),
    ...(normalized.attempt !== undefined ? { attempt: normalized.attempt } : {}),
    ...(normalized.detail ? { detail: normalized.detail } : {}),
  };
  if (normalized.severity === "error") {
    console.warn(prefix, summary);
  } else if (normalized.severity === "warn") {
    console.warn(prefix, summary);
  } else {
    console.log(prefix, summary);
  }
}

export function logPlaybackTransition(params: {
  reason: string;
  from: string;
  to: string;
  errorCode?: string | null;
  channelState?: string;
  attempt?: number;
  detail?: Record<string, string | number | boolean | null | undefined>;
}): void {
  const severity: PlaybackDiagSeverity =
    params.to === "error" ? "error" : params.to === "reconnecting" ? "warn" : "info";
  recordPlaybackDiag({ ...params, severity });
}

export function getPlaybackDiagHistory(): PlaybackDiagEntry[] {
  return diagBuffer.slice();
}

export function clearPlaybackDiagHistory(): void {
  diagBuffer.length = 0;
}
