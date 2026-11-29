/**
 * Jest setup — mocks Expo / RN native modules for fast deterministic unit + RNTL tests.
 */
import type React from "react";

jest.mock("expo-file-system", () => {
  const vfs = new Map<string, string>();
  const vdirs = new Set<string>(["file:///mock-docs/", "file:///mock-cache/"]);

  function joinUri(base: string, ...parts: string[]): string {
    let out = base.endsWith("/") ? base.slice(0, -1) : base;
    for (const p of parts) {
      const clean = p.replace(/^\/+|\/+$/g, "");
      if (clean) out += `/${clean}`;
    }
    return out;
  }

  class MockDirectory {
    uri: string;
    constructor(...args: Array<string | { uri: string }>) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      this.uri = joinUri(strs[0] ?? "file:///mock-docs", ...strs.slice(1));
      if (!this.uri.endsWith("/")) this.uri += "/";
    }
    get exists(): boolean {
      return vdirs.has(this.uri);
    }
    create() {
      vdirs.add(this.uri);
    }
    delete() {
      vdirs.delete(this.uri);
      for (const k of [...vfs.keys()]) {
        if (k.startsWith(this.uri)) vfs.delete(k);
      }
    }
    list() {
      return [];
    }
  }

  class MockFile {
    uri: string;
    size = 0;
    constructor(...args: Array<string | { uri: string }>) {
      const strs = args.map((a) => (typeof a === "string" ? a : a.uri));
      this.uri = joinUri(strs[0] ?? "file:///mock-docs", ...strs.slice(1));
    }
    get exists(): boolean {
      return vfs.has(this.uri);
    }
    write(content: string) {
      vfs.set(this.uri, String(content));
      this.size = String(content).length;
    }
    textSync(): string {
      return vfs.get(this.uri) ?? "";
    }
    async text(): Promise<string> {
      return vfs.get(this.uri) ?? "";
    }
    delete() {
      vfs.delete(this.uri);
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: {
      document: { uri: "file:///mock-docs/" },
      cache: { uri: "file:///mock-cache/" },
    },
    __resetVfs: () => {
      vfs.clear();
      vdirs.clear();
      vdirs.add("file:///mock-docs/");
      vdirs.add("file:///mock-cache/");
    },
  };
});

jest.mock("@react-native-async-storage/async-storage", () => {
  const mem = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k: string) => mem.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => {
        mem.set(k, v);
      }),
      removeItem: jest.fn(async (k: string) => {
        mem.delete(k);
      }),
      getAllKeys: jest.fn(async () => [...mem.keys()]),
      multiRemove: jest.fn(async (keys: string[]) => {
        keys.forEach((k) => mem.delete(k));
      }),
      clear: jest.fn(async () => {
        mem.clear();
      }),
    },
  };
});

jest.mock("expo-secure-store", () => {
  const mem = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (k: string) => mem.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      mem.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => {
      mem.delete(k);
    }),
  };
});

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => {}),
}));

jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => ""),
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
}));

jest.mock("expo-modules-core", () => {
  const actual = jest.requireActual("expo-modules-core");
  return {
    ...actual,
    requireOptionalNativeModule: jest.fn(() => null),
    requireNativeModule: jest.fn(() => ({})),
    EventEmitter: class MockEventEmitter {
      addListener() {
        return { remove: jest.fn() };
      }
      removeAllListeners() {}
    },
  };
});

jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(async () => ({ type: "dismiss" })),
  openAuthSessionAsync: jest.fn(async () => ({ type: "dismiss" })),
  maybeCompleteAuthSession: jest.fn(() => ({ type: "failed" })),
}));

jest.mock("expo-application", () => ({
  applicationId: "com.gaan.mobile",
  nativeApplicationVersion: "1.1.2",
  nativeBuildVersion: "1",
}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: "1.1.2",
      extra: {},
    },
  },
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

jest.mock("expo-linking", () => ({
  createURL: jest.fn((p: string) => `gaan://${p}`),
  openURL: jest.fn(async () => true),
  getInitialURL: jest.fn(async () => null),
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  parse: jest.fn((u: string) => ({ path: u, queryParams: {} })),
}));

jest.mock("expo-media-library", () => ({
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  Asset: { create: jest.fn(async () => ({ id: "asset-1" })) },
}));

jest.mock("expo-linear-gradient", () => {
  const { View } = require("react-native");
  return { LinearGradient: View };
});

jest.mock("expo-image", () => {
  const { View } = require("react-native");
  return { Image: View };
});

jest.mock("react-native-gesture-handler", () => {
  const { View } = require("react-native");
  const chain = (): Record<string, () => unknown> => {
    const obj: Record<string, () => unknown> = {};
    for (const m of ["runOnJS", "enabled", "activeOffsetX", "onStart", "onUpdate", "onEnd", "onFinalize"]) {
      obj[m] = () => obj;
    }
    return obj;
  };
  return {
    GestureHandlerRootView: View,
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    Gesture: {
      Pan: chain,
      Tap: chain,
    },
  };
});

jest.mock("react-native-webview", () => {
  const { View } = require("react-native");
  return { WebView: View };
});

jest.mock("react-native-view-shot", () => {
  const { View } = require("react-native");
  return { __esModule: true, default: View };
});

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const cache = new Map<string, React.ComponentType<any>>();
  return new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === "__esModule") return true;
        if (!cache.has(prop)) {
          const Icon = (props: any) => React.createElement(View, { testID: `icon-${prop}`, ...props });
          Icon.displayName = `Lucide(${prop})`;
          cache.set(prop, Icon);
        }
        return cache.get(prop);
      },
    }
  );
});

jest.mock("bgutils-js/utils", () => ({
  buildURL: jest.fn((base: string, endpoint: string) => `${base}${endpoint}`),
  parseLooseJSON: jest.fn((s: string) => JSON.parse(s)),
}));

jest.mock("youtubei.js", () => ({
  Innertube: { create: jest.fn(async () => ({})) },
  UniversalCache: jest.fn(),
  Platform: { shim: {} },
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    SafeAreaProvider: View,
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

afterAll(() => {
  try {
    const { flushAllPendingWrites } = require("../src/services/storage");
    flushAllPendingWrites();
  } catch {
    /* ignore */
  }
});
