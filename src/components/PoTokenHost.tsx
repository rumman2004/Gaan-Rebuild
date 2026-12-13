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
  const readyRef = useRef(false);
  const readyWaitersRef = useRef<(() => void)[]>([]);
  const pendingRef = useRef(new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void }>());

  const markReady = useCallback(() => {
    if (readyRef.current) return;
    readyRef.current = true;
    while (readyWaitersRef.current.length) {
      readyWaitersRef.current.shift()?.();
    }
  }, []);

  const waitUntilReady = useCallback((timeoutMs = 4_000): Promise<void> => {
    if (readyRef.current) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = readyWaitersRef.current.indexOf(onReady);
        if (idx >= 0) readyWaitersRef.current.splice(idx, 1);
        reject(new Error("BotGuard WebView did not finish loading"));
      }, timeoutMs);
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      readyWaitersRef.current.push(onReady);
    });
  }, []);

  const callWebView = useCallback(
    async (kind: "snapshot" | "mint", payload: unknown): Promise<string> => {
      await waitUntilReady();
      return new Promise((resolve, reject) => {
        const reqId = ++seqRef.current;
        const timer = setTimeout(() => {
          pendingRef.current.delete(reqId);
          reject(new Error(`BotGuard ${kind} timed out`));
        }, 12_000);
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
        const safeJson = (v: unknown): string =>
          JSON.stringify(v).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
        const js = `(function(){if(typeof window.__baanRun==='function'){window.__baanRun(${reqId},${safeJson(kind)},${safeJson(payload)});}else if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(JSON.stringify({reqId:${reqId},ok:false,error:'BotGuard bridge not loaded'}));}})();true;`;
        webRef.current?.injectJavaScript(js);
      });
    },
    [waitUntilReady]
  );

  useEffect(() => {
    const pending = pendingRef.current;
    const waiters = readyWaitersRef.current;
    registerPoBridge({
      runSnapshot(args) {
        return callWebView("snapshot", args);
      },
      runMint(integrityToken, contentBinding) {
        return callWebView("mint", { integrityToken, contentBinding });
      },
    });
    return () => {
      readyRef.current = false;
      registerPoBridge(null);
      waiters.length = 0;
      for (const p of pending.values()) {
        p.reject(new Error("PoTokenHost unmounted"));
      }
      pending.clear();
    };
  }, [callWebView]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as {
        type?: string;
        reqId?: number;
        ok?: boolean;
        result?: string;
        error?: string;
      };
      if (msg.type === "ready") {
        markReady();
        return;
      }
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
        onLoadEnd={markReady}
        onError={(ev) => {
          console.warn("[GAAN] PoTokenHost WebView error:", ev.nativeEvent?.description ?? "load failed");
        }}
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
    opacity: 0.01,
    left: 0,
    top: 0,
    overflow: "hidden",
  },
});
