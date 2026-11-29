/**
 * Account validation rules — ported verbatim from SOURCE src/lib/account-validators.ts.
 */

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 8;

export const USERNAME_RE = /^[a-zA-Z0-9_@]+$/;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function usernameTypable(username: string): string {
  return username.replace(/[^a-zA-Z0-9_@]/g, "").slice(0, USERNAME_MAX);
}

export function usernameProblem(username: string): string | null {
  const clean = normalizeUsername(username);
  if (clean.length < USERNAME_MIN) return `Username must be at least ${USERNAME_MIN} characters.`;
  if (clean.length > USERNAME_MAX) return `Username must be at most ${USERNAME_MAX} characters.`;
  if (!USERNAME_RE.test(clean)) return "Use letters, numbers, _ and @ only.";
  return null;
}

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
  return null;
}

export const DISPLAY_NAME_MAX = 30;

export function normalizeDisplayName(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function displayNameProblem(name: string): string | null {
  const clean = normalizeDisplayName(name);
  if (!clean) return "Enter a display name.";
  if ([...clean].length > DISPLAY_NAME_MAX) return `Display names can be up to ${DISPLAY_NAME_MAX} characters.`;
  return null;
}

export type UsernameAvailability = "idle" | "checking" | "free" | "taken" | "unknown";

export function availabilityState(available: boolean | null | undefined): UsernameAvailability {
  if (available === true) return "free";
  if (available === false) return "taken";
  return "unknown";
}
