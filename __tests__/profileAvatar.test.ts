import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as auth from "../src/services/auth";
import { SUPABASE_ANON_KEY, SUPABASE_PROJECT_REF, SUPABASE_URL } from "../src/utils/config";
import {
  avatarFor,
  avatarObjectPath,
  avatarPublicUrl,
  isValidAvatarPath,
  validateAvatarInput,
  validateAvatarOutputSize,
} from "../src/utils/avatar";
import { defaultSquareCrop, pickAvatarFromSource, processAvatarCrop } from "../src/utils/avatarImage";

const mockState = {
  uploaded: [] as string[],
  removed: [] as string[],
  rpcs: [] as { fn: string; args?: Record<string, unknown> }[],
  uploadFail: false,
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
      signInWithPassword: jest.fn(async () => ({
        data: {
          user: { id: "11111111-1111-4111-8111-111111111111" },
          session: {
            user: { id: "11111111-1111-4111-8111-111111111111" },
            access_token: "tok",
            refresh_token: "ref",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          },
        },
        error: null,
      })),
    },
    storage: {
      from: jest.fn(() => ({
        upload: jest.fn(async (p: string) => {
          if (mockState.uploadFail) return { data: null, error: { message: "Upload failed" } };
          mockState.uploaded.push(p);
          return { data: { path: p }, error: null };
        }),
        remove: jest.fn(async (paths: string[]) => {
          mockState.removed.push(...paths);
          return { data: [], error: null };
        }),
      })),
    },
    rpc: jest.fn(async (fn: string, args?: Record<string, unknown>) => {
      mockState.rpcs.push({ fn, args });
      if (fn === "set_my_avatar") {
        return { data: { avatarPath: args?.path, avatarUpdatedAt: "2026-12-13T11:00:00Z" }, error: null };
      }
      return { data: { avatarPath: null, avatarUpdatedAt: "2026-12-13T11:05:00Z" }, error: null };
    }),
  })),
}));

const UID_A = "11111111-1111-4111-8111-111111111111";
const UID_B = "22222222-2222-4222-8222-222222222222";

describe("profile avatars on mobile", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("validates input type/size, builds user-scoped paths, builds cache-busted URLs, and falls back to initials", () => {
    expect(avatarObjectPath(UID_A, "jpg")).toBe(`${UID_A}/avatar.jpg`);
    expect(avatarObjectPath(UID_A, "webp")).toBe(`${UID_A}/avatar.webp`);
    expect(() => avatarObjectPath("bad-id", "jpg")).toThrow(/Invalid user id/);

    expect(isValidAvatarPath(`${UID_A}/avatar.jpg`, UID_A)).toBe(true);
    expect(isValidAvatarPath(`${UID_B}/avatar.jpg`, UID_A)).toBe(false);
    expect(isValidAvatarPath(`../${UID_A}/avatar.jpg`, UID_A)).toBe(false);

    expect(validateAvatarInput({ mimeType: "image/jpeg", fileName: "a.jpg", fileSize: 1024 })).toBeNull();
    expect(validateAvatarInput({ mimeType: "image/png", fileName: "a.png", fileSize: 1024 })).toBeNull();
    expect(validateAvatarInput({ mimeType: "image/webp", fileName: "a.webp", fileSize: 1024 })).toBeNull();
    expect(validateAvatarInput({ mimeType: "application/pdf", fileName: "a.pdf", fileSize: 1024 })).toMatch(/JPEG, PNG, or WebP/i);
    expect(validateAvatarInput({ mimeType: "image/jpeg", fileName: "big.jpg", fileSize: 20 * 1024 * 1024 })).toMatch(/too large/i);

    expect(validateAvatarOutputSize(100_000)).toBeNull();
    expect(validateAvatarOutputSize(2 * 1024 * 1024 + 1)).toMatch(/exceeds 2 MB/i);

    const url = avatarPublicUrl(
      "https://hbzwisaftgjkcnnknhou.supabase.co",
      `${UID_A}/avatar.jpg`,
      "2026-12-13T10:30:00Z"
    );
    expect(url).toBe(
      `https://hbzwisaftgjkcnnknhou.supabase.co/storage/v1/object/public/avatars/${UID_A}/avatar.jpg?v=${Date.parse("2026-12-13T10:30:00Z")}`
    );
    expect(avatarPublicUrl("https://hbzwisaftgjkcnnknhou.supabase.co", null, null)).toBeNull();

    const fb = avatarFor("account", "alice", "Alice");
    expect(fb.letter).toBe("A");
    expect(fb.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(avatarFor("guest", null, null).letter).toBe("G");
  });

  test("handles gallery and camera permissions cleanly and resizes/compresses square crop to 512x512 under 2 MB", async () => {
    jest.spyOn(ImagePicker, "requestCameraPermissionsAsync").mockResolvedValueOnce({ granted: false } as never);
    await expect(pickAvatarFromSource("camera")).rejects.toThrow(/Camera permission was denied/i);

    jest.spyOn(ImagePicker, "requestMediaLibraryPermissionsAsync").mockResolvedValueOnce({ granted: false } as never);
    await expect(pickAvatarFromSource("library")).rejects.toThrow(/Photo library permission was denied/i);

    jest.spyOn(ImagePicker, "requestMediaLibraryPermissionsAsync").mockResolvedValueOnce({ granted: true } as never);
    jest.spyOn(ImagePicker, "launchImageLibraryAsync").mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: "file:///photo.jpg", width: 1200, height: 900, mimeType: "image/jpeg", fileName: "photo.jpg", fileSize: 500_000 }],
    } as never);

    const picked = await pickAvatarFromSource("library");
    expect(picked?.width).toBe(1200);
    const crop = defaultSquareCrop(picked!.width, picked!.height);
    expect(crop).toEqual({ originX: 150, originY: 0, size: 900 });

    const manipSpy = jest.spyOn(ImageManipulator, "manipulateAsync").mockResolvedValueOnce({
      uri: "file:///cropped.jpg",
      width: 512,
      height: 512,
      base64: "AQIDBA==",
    } as never);
    const processed = await processAvatarCrop(picked!, crop);
    expect(manipSpy).toHaveBeenCalledWith(
      "file:///photo.jpg",
      [
        { crop: { originX: 150, originY: 0, width: 900, height: 900 } },
        { resize: { width: 512, height: 512 } },
      ],
      expect.objectContaining({ format: ImageManipulator.SaveFormat.JPEG, base64: true })
    );
    expect(processed.contentType).toBe("image/jpeg");
    expect(processed.bytes.byteLength).toBe(4);
  });

  test("uploads avatar on success, reports upload errors, and removes avatar", async () => {
    mockState.uploaded.length = 0;
    mockState.removed.length = 0;
    mockState.rpcs.length = 0;
    mockState.uploadFail = false;

    await auth.signIn("alice", "secret1234");

    mockState.uploadFail = true;
    await expect(auth.uploadAvatar(new Uint8Array([1, 2, 3]), "image/jpeg")).rejects.toThrow(/Upload failed/);

    mockState.uploadFail = false;
    const updated = await auth.uploadAvatar(new Uint8Array([1, 2, 3, 4]), "image/jpeg");
    expect(updated.avatarPath).toBe(`${UID_A}/avatar.jpg`);
    expect(mockState.uploaded).toEqual([`${UID_A}/avatar.jpg`]);
    expect(mockState.rpcs[0]).toEqual({ fn: "set_my_avatar", args: { path: `${UID_A}/avatar.jpg` } });

    const cleared = await auth.removeAvatar();
    expect(cleared.avatarPath).toBeNull();
    expect(mockState.removed).toContain(`${UID_A}/avatar.jpg`);
    expect(mockState.rpcs[1]?.fn).toBe("clear_my_avatar");
  });

  test("contains no service_role or Supabase secret key in Mobile config/source", () => {
    expect(SUPABASE_PROJECT_REF).toBe("hbzwisaftgjkcnnknhou");
    expect(SUPABASE_ANON_KEY).not.toMatch(/sb_secret_|service_role/i);
    expect(SUPABASE_URL).not.toMatch(/service_role/i);
  });
});
