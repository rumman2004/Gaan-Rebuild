/**
 * Spotify Sign-In WebView Modal — mobile replacement for SOURCE's BrowserWindow login in electron/spotify.ts.
 * Registers setSpotifyConnectHandler, captures the HttpOnly sp_dc cookie natively via readWebViewCookies,
 * and returns it to services/spotify.ts -> adoptSpotifyCookie.
 */
import React, { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewProps } from "react-native-webview";
import { CheckCircle2, X } from "lucide-react-native";
import { checkWebViewSpotifyCookie, setSpotifyConnectHandler } from "../services/spotify";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { Btn } from "./primitives";

const TypedWebView = WebView as unknown as React.ComponentType<WebViewProps>;

export function SpotifyLoginWebView() {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  const [checking, setChecking] = useState(false);
  const resolverRef = useRef<((cookie: string | null) => void) | null>(null);

  useEffect(() => {
    setSpotifyConnectHandler(() => {
      return new Promise<string | null>((resolve) => {
        resolverRef.current = resolve;
        setVisible(true);
      });
    });
    return () => {
      setSpotifyConnectHandler(null);
      resolverRef.current?.(null);
      resolverRef.current = null;
    };
  }, []);

  const finish = (cookie: string | null) => {
    setVisible(false);
    const r = resolverRef.current;
    resolverRef.current = null;
    r?.(cookie);
  };

  const inspectCookies = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const dc = await checkWebViewSpotifyCookie();
      if (dc) finish(dc);
    } finally {
      setChecking(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal visible animationType="slide" onRequestClose={() => finish(null)}>
      <SafeAreaView style={[styles.root, { backgroundColor: theme.base }]}>
        <View style={[styles.header, { borderBottomColor: theme.hairlineColor }]}>
          <Pressable onPress={() => finish(null)} hitSlop={8} style={styles.closeBtn} accessibilityLabel="Cancel Spotify login">
            <X size={20} color={theme.inkHi} />
          </Pressable>
          <Text style={[styles.title, { color: theme.inkHi }]}>Connect Spotify</Text>
          <Btn
            variant="primary"
            size="sm"
            icon={CheckCircle2}
            loading={checking}
            onPress={() => void inspectCookies()}
          >
            Done
          </Btn>
        </View>

        <TypedWebView
          source={{ uri: "https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F" }}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          onNavigationStateChange={() => {
            void inspectCookies();
          }}
          onLoadEnd={() => {
            void inspectCookies();
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    minHeight: 56,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
  },
});
