/**
 * App.tsx — Gaan Mobile entry point.
 *
 * Boot sequence:
 *  1. SplashScreen.preventAutoHideAsync() (module-level, before any render).
 *  2. Inner mounts → useBootstrap runs all service initialisers in order.
 *  3. When session is loaded AND bootstrap is done, the splash is hidden.
 *  4. If session.mode is null or freshInstall → OnboardingScreen.
 *  5. Otherwise → RootNavigator (the full shell).
 *
 * Global overlays (always rendered on top of everything):
 *   NowPlayingModal · AudioModals · AccountModals · DialogModal
 *   PlaylistPickerModal · ContextMenuSheet · Toasts · StartupIntro
 *
 * Deep-link scheme handled:
 *   gaan://oauth/callback?token=…  → finishGoogleSignIn
 *   gaan://room/<code>             → handleRoomInviteCode
 *   bytune://room/<code>           → handleRoomInviteCode
 *   file/content URIs              → handleIncomingFileUris
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as SplashScreen from "expo-splash-screen";
import * as Linking from "expo-linking";
import * as NavigationBar from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";

import { DynamicThemeProvider, useTheme } from "./src/theme";
import { ErrorBoundary } from "./src/components/ErrorBoundary";
import { RootNavigator } from "./src/navigation/RootNavigator";
import { OnboardingScreen } from "./src/screens/OnboardingScreen";
import { NowPlayingModal } from "./src/components/NowPlayingModal";
import { UpdateModal } from "./src/components/UpdateModal";
import { OutputRouteModal } from "./src/components/AudioModals";
import { AccountModals } from "./src/components/AccountModals";
import { DialogModal } from "./src/components/DialogModal";
import { PlaylistPickerModal } from "./src/components/PlaylistPickerModal";
import { ContextMenuSheet } from "./src/components/ContextMenuSheet";
import { Toasts } from "./src/components/Toasts";
import { StartupIntro } from "./src/components/StartupIntro";
import { PoTokenHost } from "./src/components/PoTokenHost";
import { SpotifyLoginWebView } from "./src/components/SpotifyLoginWebView";
import { DiscordLoginWebView } from "./src/components/DiscordLoginWebView";

import { useSession, watchSession } from "./src/store/session";
import { useHardwareKeyboard } from "./src/hooks/useHardwareKeyboard";
import { onAppStateChange } from "./src/services/intro";

/* services */
import { initializeOwner } from "./src/services/storage";
import { watchSpotify } from "./src/store/spotify";
import { initDiscord, onDiscordAppStateChange } from "./src/services/discord";
import { listenForDownloadProgress } from "./src/services/downloadsOrchestrator";
import { listenForRooms, handleRoomInviteCode } from "./src/services/roomsController";
import { watchSyncRestores } from "./src/services/syncRestore";
import { engineBoot } from "./src/services/audio";
import { startWidgetBridge } from "./src/services/widgets";
import { warmMusicSession } from "./src/services/musicService";
import { initAutoplay } from "./src/services/autoplay";
import { initializeUpdater } from "./src/services/updater";
import {
  checkInitialAudioFileLaunch,
  handleIncomingFileUris,
  isIncomingAudioLink,
} from "./src/services/localLibrary";
import { handleGoogleCallbackUrl, isGoogleOAuthCallbackUrl } from "./src/services/auth";
import { assertSupabaseConfig, verifySupabaseProject } from "./src/utils/config";

/* Keep the native splash on screen until we explicitly hide it */
SplashScreen.preventAutoHideAsync().catch(() => {/* already hidden */});

/* ─── themed status/nav bar ─────────────────────────────────────────────── */

function ThemedStatusBar() {
  const theme = useTheme();
  const dark = theme.isDark;

  useEffect(() => {
    if (Platform.OS === "android") {
      NavigationBar.setStyle?.(dark ? "light" : "dark");
    }
    // Set native window background to match the app theme so there's no
    // dark flash on light theme even when the device is in dark mode.
    void SystemUI.setBackgroundColorAsync?.(theme.base);
  }, [dark, theme.base]);

  return <StatusBar style={dark ? "light" : "dark"} />;
}

/* ─── deep-link handler ─────────────────────────────────────────────────── */

function useDeepLinks() {
  const handleUrl = useCallback(async (url: string) => {
    if (!url) return;

    // Google OAuth callback: gaan://oauth/callback?code=… (or auth/callback)
    if (isGoogleOAuthCallbackUrl(url)) {
      const info = await handleGoogleCallbackUrl(url).catch(() => null);
      if (info) {
        await useSession.getState().refresh();
      }
      return;
    }

    // Room invite: gaan://room/<code> or bytune://room/<code>
    const roomMatch = url.match(/^(?:gaan|bytune):\/\/room\/([^/?#]+)/);
    if (roomMatch) {
      await handleRoomInviteCode(roomMatch[1]);
      return;
    }

    // Audio file / content URI
    if (isIncomingAudioLink(url)) {
      await handleIncomingFileUris([url]);
      return;
    }
  }, []);

  useEffect(() => {
    // Handle URL that launched the app (cold start)
    Linking.getInitialURL().then((url) => {
      if (url) handleUrl(url);
    });

    // Handle URLs while the app is already running (hot start)
    const sub = Linking.addEventListener("url", ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [handleUrl]);
}

/* ─── bootstrap ─────────────────────────────────────────────────────────── */

function useBootstrap(onReady: () => void, onFatal: (message: string) => void) {
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    const cleanups: (() => void)[] = [];

    (async () => {
      warmMusicSession();
      try {
        // Validate the bundled project/key synchronously, but don't hold the
        // first screen behind a network round trip (especially on cold/offline starts).
        assertSupabaseConfig();
      } catch (err) {
        const message = err instanceof Error ? err.message : "GAAN could not start.";
        console.error("[Gaan] Supabase startup check failed:", message);
        onFatal(message);
        onReady();
        return;
      }
      void verifySupabaseProject().catch((err) => {
        console.warn("[Gaan] Supabase reachability check deferred:", err instanceof Error ? err.message : err);
      });

      try {
        // 1. Owner / storage must be first
        await initializeOwner();

        // 2. Session & Spotify reactors
        const unSession = watchSession();
        const unSpotify  = watchSpotify();
        void initDiscord();
        if (typeof unSession === "function") cleanups.push(unSession);
        if (typeof unSpotify  === "function") cleanups.push(unSpotify);

        // 3. Background listeners
        const unDownloads = listenForDownloadProgress();
        const unRooms     = listenForRooms();
        const unSync      = watchSyncRestores();
        if (typeof unDownloads === "function") cleanups.push(unDownloads);
        if (typeof unRooms     === "function") cleanups.push(unRooms);
        if (typeof unSync      === "function") cleanups.push(unSync);

        // 4. Local audio engine
        engineBoot();
        startWidgetBridge();

        // 5. Autoplay and local-library check (don't block initial UI render on file link check)
        initAutoplay();
        void checkInitialAudioFileLaunch().catch(() => undefined);
      } catch (err) {
        console.error("[Gaan] Bootstrap error:", err);
      } finally {
        onReady();
      }
    })();

    return () => {
      cleanups.forEach((fn) => fn());
    };
    // onReady is stable (useCallback in Inner)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/* ─── onboarding gate ───────────────────────────────────────────────────── */

function OnboardingGate({ children }: { children: React.ReactNode }) {
  const { mode, freshInstall, loaded } = useSession();

  if (!loaded) return null;
  if (mode === null || freshInstall) return <OnboardingScreen />;
  return <>{children}</>;
}

function StartupFailure({ message }: { message: string }) {
  return (
    <View style={styles.startupFailure}>
      <Text style={styles.startupFailureTitle}>GAAN could not connect</Text>
      <Text style={styles.startupFailureText}>{message}</Text>
      <Text style={styles.startupFailureText}>Check GAAN_SUPABASE_URL and GAAN_SUPABASE_KEY, then restart the app.</Text>
    </View>
  );
}

/* ─── inner app ─────────────────────────────────────────────────────────── */

function Inner() {
  const [booted, setBooted] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const splashHiddenRef = useRef(false);
  const session = useSession();
  const theme = useTheme();

  useEffect(() => initializeUpdater(), []);

  const handleReady = useCallback(() => setBooted(true), []);
  const handleIntroDone = useCallback(() => setIntroDone(true), []);
  useBootstrap(handleReady, setStartupError);
  useDeepLinks();
  useHardwareKeyboard();

  const hideSplash = useCallback(() => {
    if (splashHiddenRef.current) return;
    splashHiddenRef.current = true;
    try {
      // Call synchronous native hide when available so Android PreDraw unblocks immediately.
      (SplashScreen as { hide?: () => void }).hide?.();
    } catch {
      /* noop */
    }
    SplashScreen.hideAsync().catch(() => {/* noop */});
  }, []);

  /* Hide native splash once we have session data AND audio engine is ready */
  useEffect(() => {
    if (booted && session.loaded) {
      hideSplash();
    }
  }, [booted, session.loaded, hideSplash]);

  /* Fail-safe: never leave Android/iOS native splash blocking UI if an optional boot step stalls */
  useEffect(() => {
    const timer = setTimeout(() => {
      hideSplash();
    }, 2500);
    return () => clearTimeout(timer);
  }, [hideSplash]);

  const handleRootLayout = useCallback(() => {
    if (booted && session.loaded) {
      hideSplash();
    }
  }, [booted, session.loaded, hideSplash]);

  if (startupError) return <StartupFailure message={startupError} />;

  return (
    <View style={[styles.fill, { backgroundColor: theme.base }]} onLayout={handleRootLayout}>
      <ThemedStatusBar />

      {/* Hidden utility layers */}
      <PoTokenHost />
      <SpotifyLoginWebView />
      <DiscordLoginWebView />

      {/* Main content — gated behind session load + onboarding */}
      {booted ? (
        <OnboardingGate>
          <RootNavigator />
        </OnboardingGate>
      ) : null}

      {/* Global overlays — always rendered so stores can open them */}
      <NowPlayingModal />
      <UpdateModal />
      <OutputRouteModal />
      <AccountModals />
      <DialogModal />
      <PlaylistPickerModal />
      <ContextMenuSheet />
      <Toasts />

      {/* Startup chime + animation overlay (shown once per session) */}
      {booted && !introDone ? (
        <StartupIntro onDone={handleIntroDone} />
      ) : null}
    </View>
  );
}

/* ─── root ───────────────────────────────────────────────────────────────── */

export default function App() {
  const appState = AppState.currentState;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      onAppStateChange(next);
      onDiscordAppStateChange(next);
    });
    return () => sub.remove();
  }, []);

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ErrorBoundary>
          <DynamicThemeProvider>
            <Inner />
          </DynamicThemeProvider>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  startupFailure: { flex: 1, justifyContent: "center", padding: 32, backgroundColor: "#000000" },
  startupFailureTitle: { color: "#ffffff", fontSize: 22, fontWeight: "700", marginBottom: 12 },
  startupFailureText: { color: "#dddddd", fontSize: 15, lineHeight: 22, marginBottom: 8 },
});
