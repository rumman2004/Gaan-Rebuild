/**
 * Account, Profile, Username Claim & Guest Delete-Protection Modals — ported from
 * SOURCE src/components/AccountModals.tsx + Onboarding dialogs.
 */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Eye, EyeOff, LogOut, ShieldAlert, X } from "lucide-react-native";
import * as auth from "../services/auth";
import { errorMessage } from "../store/spotify";
import { useSession, shownName } from "../store/session";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import {
  DISPLAY_NAME_MAX,
  displayNameProblem,
  normalizeDisplayName,
  passwordProblem,
  USERNAME_MIN,
  usernameProblem,
  usernameTypable,
  type UsernameAvailability,
} from "../utils/accountValidators";
import { Btn } from "./primitives";

export function GuestDeleteModal({
  visible,
  onClose,
  onSignIn,
  onCreateAccount,
  onDeleteAnyway,
}: {
  visible: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onCreateAccount: () => void;
  onDeleteAnyway: () => void;
}) {
  const theme = useTheme();
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.card, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.guestHead}>
            <View style={styles.shieldTile}>
              <ShieldAlert size={22} color={theme.warningAmber} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: theme.inkHi }]}>You&apos;re using GAAN as a guest</Text>
              <Text style={[styles.body, { color: theme.inkDim }]}>
                Your data lives only on this device. Deleting it now can&apos;t be undone — there&apos;s no cloud backup without an account.
              </Text>
            </View>
          </View>

          <View style={{ gap: 10, marginTop: 16 }}>
            <Btn variant="primary" onPress={onCreateAccount}>
              Create account &amp; back up
            </Btn>
            <Btn variant="glass" onPress={onSignIn}>
              Sign in
            </Btn>
            <Btn variant="glass" onPress={onClose}>
              Keep my data
            </Btn>
          </View>

          <View style={[styles.sepLine, { borderTopColor: theme.hairlineColor }]}>
            <Btn variant="danger" onPress={onDeleteAnyway}>
              Delete anyway
            </Btn>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function AccountModals() {
  const theme = useTheme();
  const mode = useUI((s) => s.accountModal);
  const close = useUI((s) => s.closeAccountModal);
  const session = useSession();

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avail, setAvail] = useState<UsernameAvailability>("idle");

  useEffect(() => {
    setError(null);
    setPassword("");
    setConfirmPassword("");
    setShowPass(false);
    setBusy(false);
    if (mode === "profile") {
      setDisplayName(shownName(session) ?? "");
    } else if (mode === "username") {
      setUsername("");
      setDisplayName(session.suggestedDisplayName ?? session.displayName ?? "");
    } else if (mode === "signup" || mode === "signin") {
      setUsername("");
      setDisplayName(session.suggestedDisplayName ?? (session.mode === "guest" ? session.displayName ?? "" : ""));
    }
  }, [mode]);

  useEffect(() => {
    const checkNeeded = (mode === "signup" || mode === "username") && !usernameProblem(username);
    if (!checkNeeded) {
      setAvail("idle");
      return;
    }
    let cancelled = false;
    setAvail("checking");
    const timer = setTimeout(async () => {
      try {
        const ok = await auth.usernameAvailable(username.trim());
        if (!cancelled) setAvail(ok ? "free" : "taken");
      } catch {
        if (!cancelled) setAvail("unknown");
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, mode]);

  if (!mode) return null;

  const submitSignUp = async () => {
    const up = usernameProblem(username);
    if (up) return setError(up);
    const dp = displayNameProblem(displayName);
    if (dp) return setError(dp);
    const pp = passwordProblem(password);
    if (pp) return setError(pp);
    if (password !== confirmPassword) return setError("Passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      await auth.signUp(username.trim(), password, normalizeDisplayName(displayName));
      await useSession.getState().refresh();
      close();
      useUI.getState().toast("Account created", "success");
    } catch (err) {
      setError(errorMessage(err, "Couldn't create account."));
    } finally {
      setBusy(false);
    }
  };

  const submitSignIn = async () => {
    if (username.trim().length < USERNAME_MIN) return setError("Enter your username.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(username.trim(), password);
      await useSession.getState().refresh();
      close();
      useUI.getState().toast("Signed in", "success");
    } catch (err) {
      setError(errorMessage(err, "Invalid username or password."));
    } finally {
      setBusy(false);
    }
  };

  const submitGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const info = await auth.signInGoogle();
      await useSession.getState().refresh();
      if (info.needsUsername) {
        useUI.getState().openAccountModal("username");
      } else {
        close();
        useUI.getState().toast("Signed in with Google", "success");
      }
    } catch (err) {
      setError(errorMessage(err, "Google sign-in didn't finish."));
    } finally {
      setBusy(false);
    }
  };

  const submitUsername = async () => {
    const up = usernameProblem(username);
    if (up) return setError(up);
    setBusy(true);
    setError(null);
    try {
      await auth.setUsername(username.trim(), displayName.trim() || undefined);
      await useSession.getState().refresh();
      close();
      useUI.getState().toast("Username saved", "success");
    } catch (err) {
      setError(errorMessage(err, "Couldn't save username."));
    } finally {
      setBusy(false);
    }
  };

  const saveProfileName = async () => {
    const dp = displayNameProblem(displayName);
    if (dp) return setError(dp);
    setBusy(true);
    setError(null);
    try {
      await auth.setDisplayName(displayName);
      await useSession.getState().refresh();
      close();
      useUI.getState().toast("Display name updated", "success");
    } catch (err) {
      setError(errorMessage(err, "Couldn't save name."));
    } finally {
      setBusy(false);
    }
  };

  const doSignOut = async () => {
    setBusy(true);
    try {
      await auth.signOut();
      await useSession.getState().refresh();
      close();
    } catch (err) {
      setError(errorMessage(err, "Couldn't sign out."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[styles.card, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: theme.inkHi }]}>
              {mode === "signup"
                ? "Create account"
                : mode === "signin"
                ? "Sign in"
                : mode === "username"
                ? "Choose a username"
                : "Your profile"}
            </Text>
            <Pressable onPress={close} hitSlop={10} style={styles.closeBtn} accessibilityLabel="Close account modal">
              <X size={20} color={theme.inkDim} />
            </Pressable>
          </View>

          <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 12, paddingTop: 6 }}>
            {(mode === "signup" || mode === "username") && (
              <View style={{ gap: 4 }}>
                <Text style={[styles.label, { color: theme.inkDim }]}>
                  Display name (max {DISPLAY_NAME_MAX} chars)
                </Text>
                <TextInput
                  value={displayName}
                  onChangeText={setDisplayName}
                  placeholder="What people see in rooms"
                  placeholderTextColor={theme.inkFaint}
                  editable={!busy}
                  style={[styles.input, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, color: theme.inkHi }]}
                />
              </View>
            )}

            {mode === "profile" && (
              <>
                <Text style={{ fontSize: 13.5, color: theme.inkDim }}>
                  Signed in as {session.username ? `@${session.username}` : "Guest"} ({session.mode === "account" ? "Cloud synced" : "Local only"})
                </Text>
                <View style={{ gap: 4 }}>
                  <Text style={[styles.label, { color: theme.inkDim }]}>Display name</Text>
                  <TextInput
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="Display name"
                    placeholderTextColor={theme.inkFaint}
                    editable={!busy}
                    style={[styles.input, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, color: theme.inkHi }]}
                  />
                </View>
                {!!error && <Text style={[styles.errText, { color: theme.destructiveRed }]}>{error}</Text>}
                <Btn variant="primary" loading={busy} onPress={() => void saveProfileName()}>
                  Save name
                </Btn>
                {session.mode === "account" && (
                  <Btn variant="danger" icon={LogOut} disabled={busy} onPress={() => void doSignOut()}>
                    Sign out
                  </Btn>
                )}
              </>
            )}

            {(mode === "signin" || mode === "signup" || mode === "username") && (
              <>
                <View style={{ gap: 4 }}>
                  <View style={styles.availRow}>
                    <Text style={[styles.label, { color: theme.inkDim }]}>Username</Text>
                    {avail === "checking" && <ActivityIndicator size="small" color={theme.inkDim} />}
                    {avail === "free" && <Text style={{ fontSize: 12, color: theme.successGreen }}>Available</Text>}
                    {avail === "taken" && <Text style={{ fontSize: 12, color: theme.warningAmber }}>Taken</Text>}
                  </View>
                  <TextInput
                    value={username}
                    onChangeText={(t) => setUsername(usernameTypable(t))}
                    placeholder="Letters, numbers, _ and @"
                    placeholderTextColor={theme.inkFaint}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!busy}
                    style={[styles.input, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, color: theme.inkHi }]}
                  />
                </View>

                {(mode === "signin" || mode === "signup") && (
                  <View style={{ gap: 4 }}>
                    <Text style={[styles.label, { color: theme.inkDim }]}>Password</Text>
                    <View style={[styles.passRow, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
                      <TextInput
                        value={password}
                        onChangeText={setPassword}
                        placeholder="Password"
                        placeholderTextColor={theme.inkFaint}
                        secureTextEntry={!showPass}
                        autoCapitalize="none"
                        editable={!busy}
                        style={[styles.passInput, { color: theme.inkHi }]}
                      />
                      <Pressable onPress={() => setShowPass((v) => !v)} hitSlop={8} style={styles.eyeBtn}>
                        {showPass ? <EyeOff size={18} color={theme.inkDim} /> : <Eye size={18} color={theme.inkDim} />}
                      </Pressable>
                    </View>
                  </View>
                )}

                {mode === "signup" && (
                  <View style={{ gap: 4 }}>
                    <Text style={[styles.label, { color: theme.inkDim }]}>Confirm password</Text>
                    <TextInput
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      placeholder="Re-enter password"
                      placeholderTextColor={theme.inkFaint}
                      secureTextEntry={!showPass}
                      autoCapitalize="none"
                      editable={!busy}
                      style={[styles.input, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor, color: theme.inkHi }]}
                    />
                  </View>
                )}

                {!!error && <Text style={[styles.errText, { color: theme.destructiveRed }]}>{error}</Text>}

                <View style={{ gap: 10, marginTop: 4 }}>
                  {mode === "signup" && (
                    <Btn variant="primary" loading={busy} onPress={() => void submitSignUp()}>
                      Create account
                    </Btn>
                  )}
                  {mode === "signin" && (
                    <Btn variant="primary" loading={busy} onPress={() => void submitSignIn()}>
                      Sign in
                    </Btn>
                  )}
                  {mode === "username" && (
                    <>
                      <Btn variant="primary" loading={busy} onPress={() => void submitUsername()}>
                        Continue
                      </Btn>
                      <Btn
                        variant="ghost"
                        disabled={busy}
                        onPress={async () => {
                          setBusy(true);
                          await auth.skipUsernameClaim(displayName.trim() || undefined).catch(() => undefined);
                          await useSession.getState().refresh();
                          close();
                        }}
                      >
                        Skip for now
                      </Btn>
                    </>
                  )}
                  {(mode === "signin" || mode === "signup") && (
                    <>
                      <Btn variant="glass" disabled={busy} onPress={() => void submitGoogle()}>
                        Continue with Google
                      </Btn>
                      <Pressable
                        onPress={() => useUI.getState().openAccountModal(mode === "signin" ? "signup" : "signin")}
                        style={styles.switchLink}
                      >
                        <Text style={{ fontSize: 13.5, fontWeight: "600", color: theme.inkDim }}>
                          {mode === "signin" ? "Need an account? Create one" : "Already have an account? Sign in"}
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.64)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  guestHead: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  shieldTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,214,10,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 6,
  },
  sepLine: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  availRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  input: {
    minHeight: 46,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  passRow: {
    minHeight: 46,
    borderRadius: RADII.md,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 14,
    paddingRight: 4,
  },
  passInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 10,
  },
  eyeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  errText: {
    fontSize: 13,
    fontWeight: "600",
  },
  switchLink: {
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
