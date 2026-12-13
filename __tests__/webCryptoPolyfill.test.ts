import { createClient } from "@supabase/supabase-js";
import { installWebCryptoPolyfill, subtleDigest } from "../src/utils/webCryptoPolyfill";

function hexOf(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("webCryptoPolyfill", () => {
  test("computes RFC/NIST SHA-256 and SHA-1 digests cleanly", async () => {
    const input = new TextEncoder().encode("abc");
    const sha256Buf = await subtleDigest("SHA-256", input);
    expect(hexOf(sha256Buf)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    const sha1Buf = await subtleDigest({ name: "sha-1" }, input.buffer);
    expect(hexOf(sha1Buf)).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });

  test("installs getRandomValues, randomUUID, and subtle.digest on runtimes without WebCrypto", async () => {
    const target = {} as typeof globalThis;
    installWebCryptoPolyfill(target);
    expect(typeof target.crypto?.getRandomValues).toBe("function");
    expect(typeof target.crypto?.randomUUID).toBe("function");
    expect(typeof target.crypto?.subtle?.digest).toBe("function");

    const buf = new Uint8Array(16);
    target.crypto.getRandomValues(buf);
    expect(buf.some((b) => b !== 0)).toBe(true);
    expect(target.crypto.randomUUID()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );

    const existingRandom = jest.fn(<T extends ArrayBufferView<ArrayBuffer>>(arr: T) => arr);
    const partialTarget = { crypto: { getRandomValues: existingRandom } } as unknown as typeof globalThis;
    installWebCryptoPolyfill(partialTarget);
    expect(partialTarget.crypto.getRandomValues).toBe(existingRandom);
    expect(typeof partialTarget.crypto.subtle?.digest).toBe("function");
  });

  test("enables Supabase signInWithOAuth PKCE S256 without WebCrypto fallback warnings", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const originalDesc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    const savedWebCrypto = globalThis.crypto;

    // Simulate React Native / Hermes: getRandomValues exists, crypto.subtle does not
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: {
        getRandomValues: <T extends ArrayBufferView<ArrayBuffer>>(arr: T): T =>
          savedWebCrypto.getRandomValues(arr),
      },
    });

    try {
      installWebCryptoPolyfill(globalThis);
      const client = createClient(
        "https://hbzwisaftgjkcnnknhou.supabase.co",
        "sb_publishable_test_key",
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
            flowType: "pkce",
          },
        }
      );

      const { data, error } = await client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: "gaan://oauth/callback",
          skipBrowserRedirect: true,
        },
      });

      expect(error).toBeNull();
      expect(data?.url).toBeTruthy();
      const parsed = new URL(data!.url!);
      expect(parsed.searchParams.get("code_challenge_method")).toBe("s256");
      expect(parsed.searchParams.get("code_challenge")).toBeTruthy();
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("WebCrypto API is not supported")
      );
    } finally {
      warnSpy.mockRestore();
      if (originalDesc) {
        Object.defineProperty(globalThis, "crypto", originalDesc);
      }
    }
  });
});
