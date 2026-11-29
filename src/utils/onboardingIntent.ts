/**
 * One-shot onboarding intent — ported verbatim from SOURCE src/lib/onboardingIntent.ts.
 */
export type OnboardingIntent = "signup" | "signin" | null;

let intent: OnboardingIntent = null;

export function setOnboardingIntent(screen: Exclude<OnboardingIntent, null>): void {
  intent = screen;
}

export function takeOnboardingIntent(): OnboardingIntent {
  const value = intent;
  intent = null;
  return value;
}
