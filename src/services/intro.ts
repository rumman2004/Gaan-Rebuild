/**
 * Intro launch logic — Bug 4.
 *
 * Determines whether the startup brand intro should play.
 * - Cold start (new process, app never backgrounded): play intro.
 * - Warm start (returned from background): skip intro.
 * - Hot reload: skip intro.
 * - Never depends on network, Supabase, or hydration finishing.
 * - The seen flag is per-process (in-memory), so it cannot be stale
 *   from a previous session.
 */
let hasBeenBackgrounded = false;
let introShownInThisProcess = false;

export type LaunchType = "cold" | "warm";

export function detectLaunchType(): LaunchType {
  return hasBeenBackgrounded ? "warm" : "cold";
}

export function shouldPlayIntro(): boolean {
  return !hasBeenBackgrounded && !introShownInThisProcess;
}

export function markIntroShown(): void {
  introShownInThisProcess = true;
}

export function onAppStateChange(nextAppState: string): void {
  if (nextAppState === "background") {
    hasBeenBackgrounded = true;
  }
}

export function resetIntroForTesting(): void {
  hasBeenBackgrounded = false;
  introShownInThisProcess = false;
}
