/**
 * Hidden 1x1 BotGuard & WebPoMinter WebView Host — mobile replacement for SOURCE's off-screen BrowserWindow (`electron/po-token.ts`).
 * Mounts at app root with origin https://www.youtube.com/ and registers PoWebViewBridge on services/poToken.ts.
 */
import React, { useCallback, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewProps } from "react-native-webview";
import { PO_WEBVIEW_HTML, registerPoBridge } from "../services/poToken";

type TypedWebView = WebView<Record<string, never>>;

export function PoTokenHost() {
  const webRef = useRef<TypedWebView>(null);
  const seqRef = useRef(0);
  const pendingRef = useRef(new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void }>());

  const callWebView = useCallback((kind: "snapshot" | "mint", payload: unknown): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reqId = ++seqRef.current;
      const timer = setTimeout(() => {
        pendingRef.current.delete(reqId);
        reject(new Error(`BotGuard ${kind} timed out`));
      }, 25_000);
      pendingRef.current.set(reqId, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      const js = `window.__baanRun && window.__baanRun(${reqId}, ${JSON.stringify(kind)}, ${JSON.stringify(payload)}); true;`;
      webRef.current?.injectJavaScript(js);
    });
  }, []);

  useEffect(() => {
    const pending = pendingRef.current;
    registerPoBridge({
      runSnapshot(args) {
        return callWebView("snapshot", args);
      },
      runMint(integrityToken, contentBinding) {
        return callWebView("mint", { integrityToken, contentBinding });
      },
    });
    return () => {
      registerPoBridge(null);
      for (const p of pending.values()) {
        p.reject(new Error("PoTokenHost unmounted"));
      }
      pending.clear();
    };
  }, [callWebView]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { reqId?: number; ok?: boolean; result?: string; error?: string };
      if (typeof msg.reqId !== "number") return;
      const p = pendingRef.current.get(msg.reqId);
      if (!p) return;
      pendingRef.current.delete(msg.reqId);
      if (msg.ok) p.resolve(String(msg.result ?? ""));
      else p.reject(new Error(msg.error || "BotGuard execution failed"));
    } catch {
      /* ignore non-JSON debug events */
    }
  };

  const NativeWebView = WebView as unknown as React.ComponentType<
    WebViewProps & { ref?: React.Ref<TypedWebView> }
  >;

  return (
    <View pointerEvents="none" style={styles.hidden}>
      <NativeWebView
        ref={webRef}
        source={{ html: PO_WEBVIEW_HTML, baseUrl: "https://www.youtube.com/" }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        onMessage={onMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    left: -100,
    top: -100,
    overflow: "hidden",
  },
});
