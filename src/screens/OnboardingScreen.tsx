/**
 * Multi-Step Onboarding & Reinstall Resume Flow — ported from SOURCE src/views/OnboardingView.tsx.
 * Screens: choose, signup, signin, resume, restoring, pickusername, guestname.
 * Driven by interactive CoverDrum, live username availability, Google OAuth, and Guest sync migration.
 */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
} from "lucide-react-native";
import { AuthDivider, AuthErrorBanner, GoogleContinueButton } from "../components/AuthShared";
import { BrandLogo, BrandWordmark } from "../components/BrandMark";
import { CoverDrum } from "../components/CoverDrum";
import { Btn } from "../components/primitives";
import * as auth from "../services/auth";
import * as sync from "../services/sync";
import { useSession, shownName } from "../store/session";
import { errorMessage } from "../store/spotify";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import {
  availabilityState,
  DISPLAY_NAME_MAX,
  displayNameProblem,
  normalizeDisplayName,
  passwordProblem,
  USERNAME_MIN,
  usernameProblem,
  usernameTypable,
  type UsernameAvailability,
} from "../utils/accountValidators";

export type OnboardingStep =
  | "choose"
  | "signup"
  | "signin"
  | "resume"
  | "restoring"
  | "pickusername"
  | "guestname";

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  status,
  statusTone,
  secureTextEntry,
  editable = true,
  trailing,
  autoCapitalize = "none",
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  status?: string;
  statusTone?: "good" | "warn" | "neutral";
  secureTextEntry?: boolean;
  editable?: boolean;
  trailing?: React.ReactNode;
  autoCapitalize?: "none" | "sentences" | "words";
}) {
  const theme = useTheme();
  const statusColor =
    statusTone === "good"
      ? theme.successGreen
      : statusTone === "warn"
      ? theme.warningAmber
      : theme.inkFaint;

  return (
    <View style={{ gap: 5 }}>
      <View style={styles.fieldHeader}>
        <Text style={[styles.fieldLabel, { color: theme.inkDim }]}>{label}</Text>
        {!!status && <Text style={{ fontSize: 12, fontWeight: "600", color: statusColor }}>{status}</Text>}
      </View>
      <View style={[styles.inputWrap, { backgroundColor: theme.elevated, borderColor: theme.hairlineStrongColor }]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.inkFaint}
          secureTextEntry={secureTextEntry}
          editable={editable}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          style={[styles.input, { color: theme.inkHi }]}
        />
        {trailing}
      </View>
    </View>
  );
}

function useUsernameAvailability(username: string, active: boolean): UsernameAvailability {
  const [state, setState] = useState<UsernameAvailability>("idle");
  useEffect(() => {
    if (!active) {
      setState("idle");
      return;
    }
    let stale = false;
    setState("checking");
    const t = setTimeout(async () => {
      try {
        const ok = await auth.usernameAvailable(username.trim());
        if (!stale) setState(availabilityState(ok));
      } catch {
        if (!stale) setState("unknown");
      }
    }, 450);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [username, active]);
  return state;
}

function usernameStatusLabel(state: UsernameAvailability, formatProblem: string | null) {
  if (formatProblem) return { status: formatProblem, tone: "neutral" as const };
  if (state === "checking") return { status: "Checking…", tone: "neutral" as const };
  if (state === "free") return { status: "Available", tone: "good" as const };
  if (state === "taken") return { status: "Taken", tone: "warn" as const };
  if (state === "unknown") return { status: "Couldn't verify right now", tone: "neutral" as const };
  return { status: undefined, tone: "neutral" as const };
}

export function OnboardingScreen({ initial = "choose" }: { initial?: OnboardingStep }) {
  const theme = useTheme();
  const session = useSession();

  const [screen, setScreen] = useState<OnboardingStep>(initial);
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(
    () => session.suggestedDisplayName ?? (session.mode === "guest" ? session.displayName : null) ?? ""
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);

  const go = (next: OnboardingStep, dir: "fwd" | "back" = "fwd") => {
    setError(null);
    setScreen(next);
    setTurn((n) => n + (dir === "back" ? -1 : 1));
  };

  const formatProblem = (screen === "signup" || screen === "pickusername") && username.length > 0 ? usernameProblem(username) : null;
  const avail = useUsernameAvailability(
    username,
    (screen === "signup" || screen === "pickusername") && !formatProblem && username.trim().length >= USERNAME_MIN
  );
  const nameTooLong = [...normalizeDisplayName(displayName)].length > DISPLAY_NAME_MAX;
  const uStat = usernameStatusLabel(avail, formatProblem);

  const handleGoogle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const info = await auth.signInGoogle();
      if (info.needsUsername) {
        go("pickusername");
        return;
      }
      go("restoring");
      await Promise.race([
        sync.syncNow().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 4000)),
      ]);
      await useSession.getState().refresh();
    } catch (err) {
      setError(errorMessage(err, "Google sign-in couldn't complete."));
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async () => {
    if (busy) return;
    if (screen === "signup") {
      const up = usernameProblem(username);
      if (up) return setError(up);
      const dp = displayNameProblem(displayName);
      if (dp) return setError(dp);
      const pp = passwordProblem(password);
      if (pp) return setError(pp);
      if (password !== confirm) return setError("Passwords don't match.");
    } else {
      if (username.trim().length < USERNAME_MIN) return setError("Enter your username.");
      if (!password) return setError("Enter your password.");
    }

    setBusy(true);
    setError(null);
    try {
      if (screen === "signup") {
        await auth.signUp(username.trim(), password, normalizeDisplayName(displayName));
        await sync.syncNow().catch(() => undefined);
      } else {
        await auth.signIn(username.trim(), password);
        go("restoring");
        await Promise.race([
          sync.syncNow().catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 4000)),
        ]);
      }
      await useSession.getState().refresh();
    } catch (err) {
      if (screen === "restoring") setScreen("signin");
      setError(errorMessage(err, "Authentication failed."));
    } finally {
      setBusy(false);
    }
  };

  const handlePickUsername = async () => {
    if (busy) return;
    const up = usernameProblem(username);
    if (up) return setError(up);
    setBusy(true);
    setError(null);
    try {
      await auth.setUsername(username.trim(), displayName.trim() || undefined);
      await sync.syncNow().catch(() => undefined);
      await useSession.getState().refresh();
    } catch (err) {
      setError(errorMessage(err, "Couldn't save username."));
    } finally {
      setBusy(false);
    }
  };

  const handleSkipUsername = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await auth.skipUsernameClaim(displayName.trim() || undefined);
      await sync.syncNow().catch(() => undefined);
      await useSession.getState().refresh();
    } catch (err) {
      setError(errorMessage(err, "Couldn't continue."));
    } finally {
      setBusy(false);
    }
  };

  const handleGuestStart = async () => {
    if (busy) return;
    if (nameTooLong) return setError(`Display name can be up to ${DISPLAY_NAME_MAX} characters.`);
    setBusy(true);
    setError(null);
    try {
      await auth.continueAsGuest(normalizeDisplayName(displayName) || undefined);
      await useSession.getState().refresh();
    } catch (err) {
      setError(errorMessage(err, "Couldn't start guest session."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.base }]}>
      <CoverDrum turn={turn} busy={screen === "restoring"} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.brandLockup}>
              <BrandLogo size={36} />
              <BrandWordmark height={22} />
            </View>

            {screen === "choose" && (
              <View style={styles.chooseRoot}>
                <View style={styles.heroBlock}>
                  <Text style={[styles.heroTitle, { color: theme.inkHi }]}>Stream what&apos;s new.{"\n"}Keep what&apos;s yours.</Text>
                  <Text style={[styles.lede, { color: theme.inkDim }]}>
                    Your playlists, listening stats and downloads — with you on mobile and desktop.
                  </Text>
                </View>

                <View style={styles.chooseActions}>
                  {!!error && <AuthErrorBanner message={error} />}

                  <GoogleContinueButton
                    onPress={() => void handleGoogle()}
                    disabled={busy}
                    tone="bright"
                  />

                  <AuthDivider label="or" />

                  <Btn variant="white" size="lg" disabled={busy} onPress={() => go("signup")} style={styles.pillFull}>
                    Create an account
                  </Btn>

                  <Pressable
                    onPress={() => go("signin")}
                    disabled={busy}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.outlinePill,
                      {
                        borderColor: theme.hairlineStrongColor,
                        backgroundColor: theme.isDark ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.7)",
                        opacity: busy ? 0.45 : pressed ? 0.72 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.outlinePillLabel, { color: theme.inkHi }]}>Sign in</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => go("guestname")}
                    disabled={busy}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.guestLink, { opacity: busy ? 0.45 : pressed ? 0.6 : 1 }]}
                  >
                    <Text style={{ fontSize: 14, fontWeight: "600", color: theme.inkDim }}>
                      Continue as guest
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {(screen === "signup" || screen === "signin") && (
              <View style={styles.stepBox}>
                <View style={styles.stepHeaderRow}>
                  <Pressable onPress={() => go("choose", "back")} hitSlop={8} style={styles.backLink}>
                    <ArrowLeft size={16} color={theme.inkDim} />
                    <Text style={{ fontSize: 14, fontWeight: "600", color: theme.inkDim }}>Back</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => go(screen === "signup" ? "signin" : "signup")}
                    hitSlop={8}
                    style={styles.switchChip}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "600", color: theme.inkDim }}>
                      {screen === "signup" ? "Have an account? Sign in" : "New here? Sign up"}
                    </Text>
                  </Pressable>
                </View>

                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>
                  {screen === "signup" ? "Create your account" : "Welcome back"}
                </Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>
                  {screen === "signup"
                    ? "Your music library and Replay stats sync everywhere."
                    : "Sign in with your GAAN username to restore your library."}
                </Text>

                <View style={{ gap: 14, marginTop: 14 }}>
                  {screen === "signup" && (
                    <Field
                      label="Display name"
                      value={displayName}
                      onChangeText={setDisplayName}
                      placeholder="What people see in rooms"
                      status={nameTooLong ? `Up to ${DISPLAY_NAME_MAX} chars` : undefined}
                      statusTone={nameTooLong ? "warn" : "neutral"}
                      autoCapitalize="words"
                      editable={!busy}
                    />
                  )}

                  <Field
                    label="Username"
                    value={username}
                    onChangeText={(t) => setUsername(usernameTypable(t))}
                    placeholder="Letters, numbers, _ and @"
                    status={uStat.status}
                    statusTone={uStat.tone}
                    editable={!busy}
                  />

                  <Field
                    label="Password"
                    value={password}
                    onChangeText={setPassword}
                    placeholder={screen === "signup" ? "At least 8 characters" : "Password"}
                    secureTextEntry={!showPass}
                    editable={!busy}
                    trailing={
                      <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8} style={styles.eyeBtn}>
                        {showPass ? <EyeOff size={18} color={theme.inkDim} /> : <Eye size={18} color={theme.inkDim} />}
                      </Pressable>
                    }
                  />

                  {screen === "signup" && (
                    <Field
                      label="Confirm password"
                      value={confirm}
                      onChangeText={setConfirm}
                      placeholder="Re-enter password"
                      secureTextEntry={!showPass}
                      editable={!busy}
                    />
                  )}
                </View>

                {!!error && <AuthErrorBanner message={error} />}

                <View style={{ gap: 12, marginTop: 20 }}>
                  <Btn variant="white" size="lg" loading={busy} onPress={() => void handleAuthSubmit()} style={styles.pillFull}>
                    {screen === "signup" ? "Create account" : "Sign in"}
                  </Btn>
                  <AuthDivider label="or" />
                  <GoogleContinueButton onPress={() => void handleGoogle()} disabled={busy} />
                </View>
              </View>
            )}

            {screen === "pickusername" && (
              <View style={styles.stepBox}>
                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>Choose a username</Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>It&apos;s how you sign in. You can change it later.</Text>

                <View style={{ gap: 14, marginTop: 14 }}>
                  <Field
                    label="Display name"
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="What people see in rooms"
                    status={nameTooLong ? `Up to ${DISPLAY_NAME_MAX} chars` : undefined}
                    statusTone={nameTooLong ? "warn" : "neutral"}
                    autoCapitalize="words"
                    editable={!busy}
                  />
                  <Field
                    label="Username"
                    value={username}
                    onChangeText={(t) => setUsername(usernameTypable(t))}
                    placeholder="Letters, numbers, _ and @"
                    status={uStat.status}
                    statusTone={uStat.tone}
                    editable={!busy}
                  />
                </View>

                {!!error && <AuthErrorBanner message={error} />}

                <View style={{ gap: 10, marginTop: 20 }}>
                  <Btn
                    variant="white"
                    size="lg"
                    loading={busy}
                    disabled={avail === "taken" || !!formatProblem || nameTooLong || username.trim().length < USERNAME_MIN}
                    onPress={() => void handlePickUsername()}
                    style={styles.pillFull}
                  >
                    Continue
                  </Btn>
                  <Btn variant="ghost" disabled={busy} onPress={() => void handleSkipUsername()}>
                    Skip for now
                  </Btn>
                </View>
              </View>
            )}

            {screen === "guestname" && (
              <View style={styles.stepBox}>
                <Pressable onPress={() => go("choose", "back")} hitSlop={8} style={styles.backLink}>
                  <ArrowLeft size={16} color={theme.inkDim} />
                  <Text style={{ fontSize: 14, fontWeight: "600", color: theme.inkDim }}>Back</Text>
                </Pressable>

                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>Continue on this device</Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>
                  Optional: add a name for yourself. You can create a cloud-backed account anytime without losing playlists or Replay stats.
                </Text>

                <View style={{ marginTop: 14 }}>
                  <Field
                    label="Display name (optional)"
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="Listener"
                    status={nameTooLong ? `Up to ${DISPLAY_NAME_MAX} chars` : undefined}
                    statusTone={nameTooLong ? "warn" : "neutral"}
                    autoCapitalize="words"
                    editable={!busy}
                  />
                </View>

                {!!error && <AuthErrorBanner message={error} />}

                <View style={{ gap: 10, marginTop: 20 }}>
                  <Btn variant="white" size="lg" loading={busy} onPress={() => void handleGuestStart()} style={styles.pillFull}>
                    Start listening
                  </Btn>
                </View>
              </View>
            )}

            {screen === "resume" && (
              <View style={styles.stepBox}>
                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>
                  Welcome back{shownName(session) ? `, ${shownName(session)}` : ""}
                </Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>
                  Your existing local library is ready on this device, or you can sign in to sync a cloud account.
                </Text>

                <View style={{ gap: 10, marginTop: 20 }}>
                  <Btn
                    variant="white"
                    size="lg"
                    icon={Check}
                    loading={busy}
                    onPress={() => void handleGuestStart()}
                    style={styles.pillFull}
                  >
                    Continue with local library
                  </Btn>
                  <Btn variant="glass" size="lg" disabled={busy} onPress={() => go("choose", "back")} style={styles.pillFull}>
                    Sign in to another account
                  </Btn>
                </View>
              </View>
            )}

            {screen === "restoring" && (
              <View style={[styles.stepBox, { alignItems: "center", paddingTop: 48 }]}>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={[styles.stepTitle, { color: theme.inkHi, marginTop: 18, textAlign: "center" }]}>
                  Bringing back your music
                </Text>
                <Text style={[styles.lede, { color: theme.inkDim, textAlign: "center" }]}>
                  Restoring playlists, Liked Songs, and Replay history from your account…
                </Text>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 28,
    maxWidth: 460,
    width: "100%",
    alignSelf: "center",
    flexGrow: 1,
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 28,
  },
  chooseRoot: {
    flex: 1,
    justifyContent: "space-between",
  },
  heroBlock: {
    gap: 10,
    paddingTop: 12,
  },
  chooseActions: {
    gap: 11,
    paddingTop: 28,
  },
  stepBox: {
    gap: 8,
  },
  stepHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  heroTitle: {
    fontSize: 33,
    fontWeight: "900",
    letterSpacing: -1.05,
    lineHeight: 38,
  },
  stepTitle: {
    fontSize: 27,
    fontWeight: "900",
    letterSpacing: -0.75,
    lineHeight: 32,
  },
  lede: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  backLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: TOUCH_TARGET_MIN,
    alignSelf: "flex-start",
  },
  switchChip: {
    minHeight: TOUCH_TARGET_MIN,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  pillFull: {
    minHeight: 50,
  },
  outlinePill: {
    minHeight: 50,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  outlinePillLabel: {
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
  guestLink: {
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  fieldHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  inputWrap: {
    minHeight: 50,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
  },
  eyeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -10,
  },
});
