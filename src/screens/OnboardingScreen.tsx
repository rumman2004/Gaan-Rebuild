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
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  LogIn,
  UserPlus,
} from "lucide-react-native";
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
      <View style={[styles.inputWrap, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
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

  const way = (
    icon: React.ReactNode,
    title: string,
    note: string,
    onPress: () => void,
    main = false
  ) => (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [
        styles.wayCard,
        {
          backgroundColor: main ? "rgba(255,255,255,0.12)" : theme.panel,
          borderColor: main ? theme.hairlineStrongColor : theme.hairlineColor,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <View style={[styles.wayIcon, { backgroundColor: main ? "#ffffff" : theme.elevated }]}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "700", color: theme.inkHi }}>{title}</Text>
        <Text style={{ fontSize: 12.5, color: theme.inkDim, marginTop: 2 }}>{note}</Text>
      </View>
      <ArrowRight size={18} color={theme.inkFaint} />
    </Pressable>
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.base }]}>
      <CoverDrum turn={turn} busy={screen === "restoring"} />

      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <View style={styles.brandLockup}>
              <BrandLogo size={38} />
              <BrandWordmark height={24} />
            </View>

            {screen === "choose" && (
              <View style={styles.stepBox}>
                <Text style={[styles.heroTitle, { color: theme.inkHi }]}>Stream what&apos;s new.{"\n"}Keep what&apos;s yours.</Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>
                  Your playlists, listening stats and downloads — with you on mobile and desktop.
                </Text>

                <View style={{ gap: 10, marginTop: 14 }}>
                  {way(<Globe size={19} color="#000000" />, "Continue with Google", "One tap — backed up automatically", () => void handleGoogle(), true)}
                  {way(<UserPlus size={19} color={theme.inkHi} />, "Create an account", "Pick a username and back up to the cloud", () => go("signup"))}
                  {way(<LogIn size={19} color={theme.inkHi} />, "Sign in", "Already have a GAAN account? Pick up here", () => go("signin"))}
                  {way(<HardDrive size={19} color={theme.inkHi} />, "Continue as guest", "Keep everything only on this device", () => go("guestname"))}
                </View>

                {!!error && <Text style={[styles.err, { color: theme.destructiveRed }]}>{error}</Text>}
              </View>
            )}

            {(screen === "signup" || screen === "signin") && (
              <View style={styles.stepBox}>
                <Pressable onPress={() => go("choose", "back")} style={styles.backLink}>
                  <ArrowLeft size={16} color={theme.inkDim} />
                  <Text style={{ fontSize: 14, fontWeight: "600", color: theme.inkDim }}>Back</Text>
                </Pressable>

                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>
                  {screen === "signup" ? "Create your account" : "Welcome back"}
                </Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>
                  {screen === "signup"
                    ? "Your music library and Replay stats sync everywhere."
                    : "Sign in with your GAAN username to restore your library."}
                </Text>

                <View style={{ gap: 14, marginTop: 12 }}>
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

                {!!error && <Text style={[styles.err, { color: theme.destructiveRed }]}>{error}</Text>}

                <View style={{ gap: 10, marginTop: 18 }}>
                  <Btn variant="white" loading={busy} onPress={() => void handleAuthSubmit()}>
                    {screen === "signup" ? "Create account" : "Sign in"}
                  </Btn>
                  <Btn variant="glass" disabled={busy} onPress={() => void handleGoogle()}>
                    Continue with Google
                  </Btn>
                </View>
              </View>
            )}

            {screen === "pickusername" && (
              <View style={styles.stepBox}>
                <Text style={[styles.stepTitle, { color: theme.inkHi }]}>Choose a username</Text>
                <Text style={[styles.lede, { color: theme.inkDim }]}>It&apos;s how you sign in. You can change it later.</Text>

                <View style={{ gap: 14, marginTop: 12 }}>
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

                {!!error && <Text style={[styles.err, { color: theme.destructiveRed }]}>{error}</Text>}

                <View style={{ gap: 10, marginTop: 18 }}>
                  <Btn
                    variant="white"
                    loading={busy}
                    disabled={avail === "taken" || !!formatProblem || nameTooLong || username.trim().length < USERNAME_MIN}
                    onPress={() => void handlePickUsername()}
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
                <Pressable onPress={() => go("choose", "back")} style={styles.backLink}>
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

                {!!error && <Text style={[styles.err, { color: theme.destructiveRed }]}>{error}</Text>}

                <View style={{ gap: 10, marginTop: 18 }}>
                  <Btn variant="white" loading={busy} onPress={() => void handleGuestStart()}>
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

                <View style={{ gap: 10, marginTop: 18 }}>
                  <Btn
                    variant="white"
                    icon={Check}
                    loading={busy}
                    onPress={() => void handleGuestStart()}
                  >
                    Continue with local library
                  </Btn>
                  <Btn variant="glass" disabled={busy} onPress={() => go("choose", "back")}>
                    Sign in to another account
                  </Btn>
                </View>
              </View>
            )}

            {screen === "restoring" && (
              <View style={[styles.stepBox, { alignItems: "center", paddingTop: 40 }]}>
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
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 42,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  brandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 28,
  },
  stepBox: {
    gap: 8,
  },
  heroTitle: {
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: -1,
    lineHeight: 36,
  },
  stepTitle: {
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: -0.7,
  },
  lede: {
    fontSize: 14,
    lineHeight: 20,
  },
  backLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: TOUCH_TARGET_MIN,
    alignSelf: "flex-start",
  },
  wayCard: {
    minHeight: 68,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  wayIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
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
    minHeight: 48,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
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
  err: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 6,
  },
});
