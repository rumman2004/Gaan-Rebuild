/**
 * Discord Sign-In WebView Modal for GAAN Mobile.
 * Opens https://discord.com/login in a native WebView, extracts the Discord user token
 * once login completes, and hands it back to `src/services/discord.ts` (Keychain/Keystore sealed).
 */
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import { CheckCircle2, X } from "lucide-react-native";
import { sanitizeExtractedToken, setDiscordConnectHandler } from "../services/discord";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { Btn } from "./primitives";

const TypedWebView = WebView as unknown as React.ComponentType<
  WebViewProps & React.RefAttributes<{ injectJavaScript: (js: string) => void }>
>;

const EXTRACT_TOKEN_JS = `
(function() {
  try {
    var t = window.localStorage && window.localStorage.getItem('token');
    if (t) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'discord_token', token: t }));
      return;
    }
  } catch (e) {}
  try {
    var chunk = window.webpackChunkdiscord_app;
    if (chunk && chunk.push) {
      chunk.push([[Math.random()], {}, function(req) {
        for (var k in req.c) {
          var m = req.c[k] && req.c[k].exports;
          if (m && m.default && typeof m.default.getToken === 'function') {
            var cand = m.default.getToken();
            if (cand && typeof cand === 'string' && cand.length > 20) {
              window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'discord_token', token: cand }));
              break;
            }
          }
        }
      }]);
    }
  } catch (e) {}
})();
true;
`;

export function DiscordLoginWebView() {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const webViewRef = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const resolverRef = useRef<((token: string | null) => void) | null>(null);

  useEffect(() => {
    setDiscordConnectHandler(() => {
      return new Promise<string | null>((resolve) => {
        resolverRef.current = resolve;
        setVisible(true);
        setLoading(true);
      });
    });
    return () => {
      setDiscordConnectHandler(null);
      resolverRef.current?.(null);
      resolverRef.current = null;
    };
  }, []);

  const finish = (token: string | null) => {
    setVisible(false);
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(token);
  };

  const probeToken = () => {
    try {
      webViewRef.current?.injectJavaScript(EXTRACT_TOKEN_JS);
    } catch {
      /* webview not ready yet */
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as { type?: string; token?: string };
      if (msg.type === "discord_token" && msg.token) {
        const clean = sanitizeExtractedToken(msg.token);
        if (clean) finish(clean);
      }
    } catch {
      /* ignore non-JSON messages */
    }
  };

  if (!visible) return null;

  return (
    <Modal visible animationType="slide" onRequestClose={() => finish(null)}>
      <SafeAreaView style={[styles.root, { backgroundColor: theme.base }]}>
        <View style={[styles.header, { borderBottomColor: theme.hairlineColor }]}>
          <Pressable
            onPress={() => finish(null)}
            hitSlop={8}
            style={styles.closeBtn}
            accessibilityLabel="Cancel Discord sign in"
          >
            <X size={20} color={theme.inkHi} />
          </Pressable>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: theme.inkHi }]}>Connect Discord</Text>
            {loading ? <ActivityIndicator size="small" color={theme.inkDim} /> : null}
          </View>
          <Btn variant="primary" size="sm" icon={CheckCircle2} onPress={probeToken}>
            Done
          </Btn>
        </View>

        <TypedWebView
          ref={webViewRef as never}
          source={{ uri: "https://discord.com/login" }}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => {
            setLoading(false);
            probeToken();
          }}
          onNavigationStateChange={(nav) => {
            if (
              nav.url.includes("discord.com/channels") ||
              nav.url.includes("discord.com/app") ||
              nav.url.includes("discord.com/library")
            ) {
              setTimeout(probeToken, 900);
            }
          }}
          onMessage={handleMessage}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
  },
});
