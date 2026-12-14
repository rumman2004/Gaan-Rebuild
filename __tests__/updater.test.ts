import { compareVersions, parseSha256, pickPlatformAsset } from "../src/services/updater";

describe("updater helpers", () => {
  test("compares numeric version segments and accepts a v prefix", () => {
    expect(compareVersions("1.10", "1.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.1")).toBe(-1);
    expect(compareVersions("v1.32", "1.32.0")).toBe(0);
    expect(compareVersions("not-a-version", "1.0")).toBeNull();
  });

  test("selects only the exact platform release asset", () => {
    const assets = [
      { name: "source.zip", browser_download_url: "https://example.test/source.zip" },
      { name: "Gaan-Android-1.32.apk", browser_download_url: "https://example.test/app.apk" },
      { name: "Gaan-IOS-1.32.1.ipa", browser_download_url: "https://example.test/app.ipa" },
    ];
    expect(pickPlatformAsset(assets, "android")?.name).toBe("Gaan-Android-1.32.apk");
    expect(pickPlatformAsset(assets, "ios")?.name).toBe("Gaan-IOS-1.32.1.ipa");
    expect(pickPlatformAsset([{ name: "Gaan-iOS-1.32.ipa", browser_download_url: "https://example.test" }], "ios")).toBeNull();
    expect(pickPlatformAsset([], "android")).toBeNull();
  });

  test("parses the SHA256SUMS sidecar only for the matching binary", () => {
    const line = `${"a".repeat(64)}  Gaan-Android-1.32.apk\n`;
    expect(parseSha256(line, "Gaan-Android-1.32.apk")).toBe("a".repeat(64));
    expect(parseSha256(line, "Gaan-IOS-1.32.ipa")).toBeNull();
    expect(parseSha256("invalid  app.apk", "app.apk")).toBeNull();
  });
});
