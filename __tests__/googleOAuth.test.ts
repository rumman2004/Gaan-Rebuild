import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import * as auth from "../src/services/auth";
import { getSecret, setSecret } from "../src/services/secure";

const mockAuthState = {
  exchangeCount: 0,
};

jest.mock("../src/utils/config", () => {
  const actual = jest.requireActual("../src/utils/config");
  return {
    ...actual,
    SUPABASE_URL: "https://hbzwisaftgjkcnnknhou.supabase.co",
    SUPABASE_ANON_KEY: "sb_publishable_test_key",
  };
});

jest.mock("@supabase/supabase-js", () => ({
  createClient: jest.fn(() => ({
    auth: {
      onAuthStateChange: jest.fn(),
      signInWithOAuth: jest.fn(async ({ options }: { options?: { redirectTo?: string } }) => ({
        data: {
          provider: "google",
          url: `https://hbzwisaftgjkcnnknhou.supabase.co/auth/v1/authorize?redirect_to=${encodeURIComponent(
            options?.redirectTo ?? "gaan://oauth/callback"
          )}`,
        },
        error: null,
      })),
      exchangeCodeForSession: jest.fn(async (code: string) => {
        mockAuthState.exchangeCount += 1;
        if (mockAuthState.exchangeCount > 1) {
          return { data: { session: null, user: null }, error: { message: `Code ${code} already consumed` } };
        }
        return {
          data: {
            user: { id: "11111111-1111-4111-8111-111111111111", user_metadata: { name: "Alice" } },
            session: {
              user: { id: "11111111-1111-4111-8111-111111111111" },
              access_token: "tok",
              refresh_token: "ref",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
          error: null,
        };
      }),
    },
    from: jest.fn(() => ({
      select: jest.fn(() => ({
        eq: jest.fn(() => ({
          maybeSingle: jest.fn(async () => ({ data: { username: "alice" }, error: null })),
        })),
      })),
    })),
  })),
}));

describe("mobile Google OAuth single-flight & deep-link recovery", () => {
  beforeEach(() => {
    mockAuthState.exchangeCount = 0;
  });

  test("deduplicates concurrent Linking deep-link and WebBrowser callback for the same auth code", async () => {
    jest.spyOn(WebBrowser, "openAuthSessionAsync").mockImplementationOnce(async () => {
      await auth.handleGoogleCallbackUrl("gaan://oauth/callback?code=pkce-code-1");
      return { type: "success", url: "gaan://oauth/callback?code=pkce-code-1" } as never;
    });

    const info = await auth.signInGoogle();
    expect(info.mode).toBe("account");
    expect(info.username).toBe("alice");
    expect(mockAuthState.exchangeCount).toBe(1);
  });

  test("recovers when Android Chrome Custom Tab reports dismiss while Linking delivers callback", async () => {
    jest.spyOn(WebBrowser, "openAuthSessionAsync").mockImplementationOnce(async () => {
      setTimeout(() => {
        void auth.handleGoogleCallbackUrl("gaan://oauth/callback?code=pkce-code-2");
      }, 25);
      return { type: "dismiss" } as never;
    });

    const info = await auth.signInGoogle();
    expect(info.mode).toBe("account");
    expect(info.username).toBe("alice");
    expect(mockAuthState.exchangeCount).toBe(1);
  });

  test("surfaces hash-fragment error_description from Supabase OAuth redirect", async () => {
    jest.spyOn(WebBrowser, "openAuthSessionAsync").mockResolvedValueOnce({
      type: "success",
      url: "gaan://oauth/callback#error=server_error&error_description=Bad+OAuth+callback+URL",
    } as never);

    await expect(auth.signInGoogle()).rejects.toThrow("Bad OAuth callback URL");
  });

  test("serializes concurrent chunked SecureStore token writes and recovers Android dismiss up to 1500ms", async () => {
    const bigA = "A".repeat(4200);
    const bigB = "B".repeat(2500);
    await Promise.all([setSecret("supabase_session", bigA), setSecret("supabase_session", bigB)]);
    expect(await getSecret("supabase_session")).toBe(bigB);

    jest.spyOn(WebBrowser, "openAuthSessionAsync").mockImplementationOnce(async () => {
      setTimeout(() => {
        void auth.handleGoogleCallbackUrl("gaan://oauth/callback?code=pkce-code-slow");
      }, 750);
      return { type: "dismiss" } as never;
    });

    const info = await auth.signInGoogle();
    expect(info.mode).toBe("account");
    expect(info.needsUsername).toBeFalsy();
    expect(info.isNewAccount).toBe(false);
    expect(mockAuthState.exchangeCount).toBe(1);
  });

  test("passes preferred scheme 'gaan' to Linking.createURL when resolving Expo Go redirect URI", async () => {
    const createUrlSpy = jest.spyOn(Linking, "createURL");
    const mutableConstants = Constants as unknown as { executionEnvironment?: string };
    const prevEnv = mutableConstants.executionEnvironment;
    mutableConstants.executionEnvironment = ExecutionEnvironment.StoreClient;
    jest.spyOn(WebBrowser, "openAuthSessionAsync").mockResolvedValueOnce({
      type: "success",
      url: "gaan://oauth/callback?code=pkce-code-scheme",
    } as never);

    try {
      const info = await auth.signInGoogle();
      expect(info.mode).toBe("account");
      expect(createUrlSpy).toHaveBeenCalledWith("oauth/callback", { scheme: "gaan" });
    } finally {
      mutableConstants.executionEnvironment = prevEnv;
      createUrlSpy.mockRestore();
    }
  });
});
