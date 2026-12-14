/**
 * PO Token minter — mobile port of SOURCE electron/po-token.ts + electron/po-page.ts.
 *
 * Fetches YouTube BotGuard challenge + interpreter in native JS (no CORS on RN fetch),
 * executes BotGuard + WebPoMinter inside a hidden 1x1 WebView at origin https://www.youtube.com/,
 * posts snapshot to Google GenerateIT, and caches the resulting WebPO token for 3 hours.
 */
import { buildURL, parseLooseJSON } from "bgutils-js/utils";
import { YOUTUBE_PO_TOKEN_API_KEY } from "../utils/config";

const FETCH_TIMEOUT_MS = 6_000;
const CHALLENGE_FETCH_TIMEOUT_MS = 5_000;
const TOKEN_TTL_MS = 3 * 60 * 60 * 1000;
const REQUEST_KEY = "O43z0dpjhgX20SCx4KAo";
const GOOG_API_KEY = YOUTUBE_PO_TOKEN_API_KEY || "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface MintedToken {
  poToken: string;
  visitorData: string;
  mintedAt: number;
}

interface ChallengeData {
  program: string;
  globalName: string;
  interpreterHash?: string;
  interpreterJS: string;
  ytcfg?: Record<string, any> | null;
}

export interface PoWebViewBridge {
  runSnapshot(args: {
    program: string;
    globalName: string;
    interpreterJS: string;
    ytcfg?: Record<string, any> | null;
  }): Promise<string>;
  runMint(integrityToken: string, contentBinding: string): Promise<string>;
}

let cached: MintedToken | null = null;
let minting: Promise<MintedToken> | null = null;
let activeBridge: PoWebViewBridge | null = null;
const hostWaiters: Array<(bridge: PoWebViewBridge) => void> = [];

export function registerPoBridge(bridge: PoWebViewBridge | null): void {
  activeBridge = bridge;
  if (bridge && hostWaiters.length) {
    while (hostWaiters.length) hostWaiters.shift()?.(bridge);
  }
}

async function waitForBridge(timeoutMs = 5000): Promise<PoWebViewBridge> {
  if (activeBridge) return activeBridge;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const idx = hostWaiters.indexOf(onReady);
      if (idx >= 0) hostWaiters.splice(idx, 1);
      reject(new Error("BotGuard WebView host not ready"));
    }, timeoutMs);
    const onReady = (b: PoWebViewBridge): void => {
      clearTimeout(timer);
      resolve(b);
    };
    hostWaiters.push(onReady);
  });
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function waaHeaders(): Record<string, string> {
  return {
    "content-type": "application/json+protobuf",
    "x-goog-api-key": GOOG_API_KEY,
    "x-user-agent": "grpc-web-javascript/0.1",
    "user-agent": UA,
  };
}

async function fetchChallengeFromHomepage(): Promise<ChallengeData | undefined> {
  try {
    const pageRes = await fetchWithTimeout(
      "https://www.youtube.com",
      {
        headers: { accept: "*/*", "accept-language": "en-US,en;q=0.7", "user-agent": UA },
      },
      FETCH_TIMEOUT_MS
    );
    const pageHtml = await pageRes.text();

    let ytcfg: Record<string, any> | null = null;
    const ytcfgMatch = pageHtml.match(/ytcfg\.set\(({.+?})\);/s);
    if (ytcfgMatch) {
      try {
        ytcfg = JSON.parse(ytcfgMatch[1]);
      } catch {
        ytcfg = null;
      }
    }

    const attMatch = pageHtml.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/);
    if (!attMatch) return undefined;
    const attData: any = (parseLooseJSON as any)(attMatch[1]);
    const bgChallenge = attData?.R?.bgChallenge;
    if (!bgChallenge?.program || !bgChallenge?.globalName) return undefined;

    const interpreterUrlWrapped = bgChallenge?.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;
    let interpreterJS: string | undefined =
      bgChallenge?.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (!interpreterJS) {
      if (!interpreterUrlWrapped) return undefined;
      const jsRes = await fetchWithTimeout(
        `https:${interpreterUrlWrapped}`,
        { headers: { "user-agent": UA } },
        CHALLENGE_FETCH_TIMEOUT_MS
      );
      interpreterJS = await jsRes.text();
    }
    return {
      program: bgChallenge.program,
      globalName: bgChallenge.globalName,
      interpreterHash: bgChallenge.interpreterHash,
      interpreterJS,
      ytcfg,
    };
  } catch (err) {
    console.warn("[GAAN] PO homepage challenge failed:", err instanceof Error ? err.message : err);
    return undefined;
  }
}

async function fetchChallengeFromAttGet(): Promise<ChallengeData | undefined> {
  try {
    const res = await fetchWithTimeout(
      "https://www.youtube.com/youtubei/v1/att/get?prettyPrint=false",
      {
        method: "POST",
        headers: { ...waaHeaders(), "content-type": "application/json" },
        body: JSON.stringify({
          context: { client: { clientName: "WEB", clientVersion: "2.20260817.01.00" } },
          engagementType: "ENGAGEMENT_TYPE_UNBOUND",
        }),
      },
      CHALLENGE_FETCH_TIMEOUT_MS
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const attestation: any = await res.json();
    const bgChallenge = attestation?.bgChallenge;
    if (!bgChallenge?.program || !bgChallenge?.globalName) throw new Error("no bgChallenge");

    const interpreterUrlWrapped = bgChallenge?.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;
    let interpreterJS: string | undefined =
      bgChallenge?.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (!interpreterJS) {
      if (!interpreterUrlWrapped) throw new Error("no interpreter available");
      const jsRes = await fetchWithTimeout(
        `https:${interpreterUrlWrapped}`,
        { headers: { "user-agent": UA } },
        CHALLENGE_FETCH_TIMEOUT_MS
      );
      interpreterJS = await jsRes.text();
    }
    return {
      program: bgChallenge.program,
      globalName: bgChallenge.globalName,
      interpreterHash: bgChallenge.interpreterHash,
      interpreterJS,
      ytcfg: null,
    };
  } catch (err) {
    console.warn("[GAAN] PO att/get challenge failed:", err instanceof Error ? err.message : err);
    return undefined;
  }
}

async function mintWithChallenge(challenge: ChallengeData, visitorData: string): Promise<MintedToken> {
  const bridge = await waitForBridge();
  const botguardResponse = await bridge.runSnapshot({
    program: challenge.program,
    globalName: challenge.globalName,
    interpreterJS: challenge.interpreterJS,
    ytcfg: challenge.ytcfg,
  });
  if (!botguardResponse) throw new Error("BotGuard snapshot returned empty");

  const itRes = await fetchWithTimeout(
    buildURL("GenerateIT"),
    {
      method: "POST",
      headers: waaHeaders(),
      body: JSON.stringify([REQUEST_KEY, botguardResponse]),
    },
    CHALLENGE_FETCH_TIMEOUT_MS
  );
  const itRaw = await itRes.text();
  const parsed: any = JSON.parse(itRaw);

  let integrityToken: string | undefined;
  if (Array.isArray(parsed)) {
    integrityToken = parsed.find((v: unknown) => typeof v === "string" && v.length >= 40) as string | undefined;
  } else if (parsed && typeof parsed === "object") {
    integrityToken = parsed.integrityToken ?? parsed.token;
  }
  if (!integrityToken) throw new Error(`GenerateIT returned no integrity token (HTTP ${itRes.status})`);

  const poToken = await bridge.runMint(integrityToken, visitorData);
  if (!poToken) throw new Error("Minting returned no token");

  return { poToken, visitorData, mintedAt: Date.now() };
}

async function mint(visitorData: string): Promise<MintedToken> {
  // Prefer lightweight att/get JSON (~5KB) over downloading the full ~1MB YouTube homepage HTML.
  const challenge = (await fetchChallengeFromAttGet()) ?? (await fetchChallengeFromHomepage());
  if (!challenge) throw new Error("Could not obtain a BotGuard challenge");
  try {
    return await mintWithChallenge(challenge, visitorData);
  } catch (err) {
    if (!challenge.ytcfg) {
      const fallback = await fetchChallengeFromHomepage();
      if (fallback) return mintWithChallenge(fallback, visitorData);
    }
    throw err;
  }
}

export async function getPoToken(visitorData: string): Promise<string> {
  if (cached && cached.visitorData === visitorData && Date.now() - cached.mintedAt < TOKEN_TTL_MS) {
    return cached.poToken;
  }
  if (!minting) {
    minting = mint(visitorData)
      .then((result) => {
        cached = result;
        return result;
      })
      .finally(() => {
        minting = null;
      });
  }
  return (await minting).poToken;
}

export function getCachedPoToken(): string | undefined {
  if (cached && Date.now() - cached.mintedAt < TOKEN_TTL_MS) {
    return cached.poToken;
  }
  return undefined;
}

export function invalidatePoToken(): void {
  cached = null;
}

/**
 * Self-contained HTML/JS executed inside PoTokenHost WebView with baseUrl="https://www.youtube.com/".
 * Mirrors BotGuardClient + WebPoMinter from bgutils-js.
 */
export const PO_WEBVIEW_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>GAAN PoToken</title></head>
<body>
<script>
(function() {
  function base64ToU8(b64) {
    var mod = b64.replace(/[-_.]/g, function(m) { return {'-':'+','_':'/','.':'='}[m]; });
    var bin = atob(mod);
    var u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
  function u8ToBase64Url(u8) {
    var bin = '';
    for (var i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
    return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_');
  }
  var active = null;
  window.__baanRun = async function(reqId, kind, payload) {
    try {
      if (kind === 'snapshot') {
        if (payload.ytcfg) window.yt = { config_: payload.ytcfg };
        if (!window[payload.globalName]) (new Function(payload.interpreterJS))();
        var vm = window[payload.globalName];
        if (!vm || !vm.a) throw new Error('BotGuard VM unavailable');
        if (active && active.shutdown) { try { active.shutdown(); } catch(e) {} active = null; }
        var vmFns = null;
        var deferredResolve;
        var deferred = new Promise(function(r) { deferredResolve = r; });
        var setupCb = function(asyncSnap, shutdownFn) {
          vmFns = { asyncSnap: asyncSnap, shutdownFn: shutdownFn };
          deferredResolve(vmFns);
        };
        await vm.a(payload.program, setupCb, true, undefined, function(){}, [[],[]], undefined, false, [function(){},function(){},function(){},function(){},function(){}]);
        var fns = await deferred;
        var webPoSignalOutput = [];
        var resp = await new Promise(function(resolve, reject) {
          var t = setTimeout(function() { reject(new Error('BotGuard snapshot timeout')); }, 8000);
          fns.asyncSnap(function(r) { clearTimeout(t); resolve(r); }, [undefined, undefined, webPoSignalOutput, undefined]);
        });
        active = { shutdown: fns.shutdownFn, webPoSignalOutput: webPoSignalOutput };
        window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: true, result: resp }));
      } else if (kind === 'mint') {
        if (!active || !active.webPoSignalOutput || !active.webPoSignalOutput[0]) throw new Error('No active BotGuard signal');
        var getMinter = active.webPoSignalOutput[0];
        var mintCb = await getMinter(base64ToU8(payload.integrityToken));
        var res = await mintCb(new TextEncoder().encode(payload.contentBinding));
        var token = u8ToBase64Url(res);
        window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: true, result: token }));
      }
    } catch (err) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ reqId: reqId, ok: false, error: err && err.message ? err.message : String(err) }));
    }
  };
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
})();
</script>
</body>
</html>`;
