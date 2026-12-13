/**
 * Mobile image picker + square crop + resize (512x512) + compress (< 2 MB) + EXIF strip
 * powered by expo-image-picker & expo-image-manipulator.
 */
import { File } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import {
  AVATAR_SIZE_PX,
  type AvatarUploadMime,
  validateAvatarInput,
  validateAvatarOutputSize,
} from "./avatar";

export interface PickedAvatarAsset {
  uri: string;
  width: number;
  height: number;
  mimeType?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
}

export interface AvatarSquareCrop {
  originX: number;
  originY: number;
  size: number;
}

export function defaultSquareCrop(width: number, height: number): AvatarSquareCrop {
  const size = Math.max(1, Math.min(width, height));
  return {
    originX: Math.max(0, Math.floor((width - size) / 2)),
    originY: Math.max(0, Math.floor((height - size) / 2)),
    size,
  };
}

export async function pickAvatarFromSource(source: "library" | "camera"): Promise<PickedAvatarAsset | null> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error("Camera permission was denied. Enable Camera access in device settings to take a profile photo.");
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    if (res.canceled || !res.assets?.length) return null;
    const asset = res.assets[0]!;
    const err = validateAvatarInput({ mimeType: asset.mimeType, fileName: asset.fileName, fileSize: asset.fileSize });
    if (err) throw new Error(err);
    return {
      uri: asset.uri,
      width: asset.width,
      height: asset.height,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      fileSize: asset.fileSize,
    };
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error("Photo library permission was denied. Enable Photos access in device settings to choose a profile photo.");
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 1,
    exif: false,
  });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0]!;
  const err = validateAvatarInput({ mimeType: asset.mimeType, fileName: asset.fileName, fileSize: asset.fileSize });
  if (err) throw new Error(err);
  return {
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    mimeType: asset.mimeType,
    fileName: asset.fileName,
    fileSize: asset.fileSize,
  };
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const bin = globalThis.atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Square-crops, resizes to 512x512, and compresses under 2 MB as JPEG or WebP.
 * ImageManipulator decodes and re-encodes pixel data, removing EXIF/GPS metadata.
 */
export async function processAvatarCrop(
  asset: PickedAvatarAsset,
  crop: AvatarSquareCrop
): Promise<{ bytes: Uint8Array; contentType: AvatarUploadMime; previewUri: string }> {
  const safeSize = Math.max(1, Math.min(Math.round(crop.size), asset.width, asset.height));
  const safeX = Math.max(0, Math.min(Math.round(crop.originX), asset.width - safeSize));
  const safeY = Math.max(0, Math.min(Math.round(crop.originY), asset.height - safeSize));

  const attempts: { format: ImageManipulator.SaveFormat; mime: AvatarUploadMime; compress: number }[] = [
    { format: ImageManipulator.SaveFormat.JPEG, mime: "image/jpeg", compress: 0.88 },
    { format: ImageManipulator.SaveFormat.JPEG, mime: "image/jpeg", compress: 0.72 },
    { format: ImageManipulator.SaveFormat.JPEG, mime: "image/jpeg", compress: 0.55 },
  ];

  for (const { format, mime, compress } of attempts) {
    const out = await ImageManipulator.manipulateAsync(
      asset.uri,
      [
        { crop: { originX: safeX, originY: safeY, width: safeSize, height: safeSize } },
        { resize: { width: AVATAR_SIZE_PX, height: AVATAR_SIZE_PX } },
      ],
      { compress, format, base64: true }
    );

    let bytes: Uint8Array;
    if (out.base64) {
      bytes = decodeBase64ToUint8Array(out.base64);
    } else {
      const file = new File(out.uri);
      bytes = await file.bytes();
    }

    if (!validateAvatarOutputSize(bytes.byteLength)) {
      return {
        bytes,
        contentType: mime,
        previewUri: out.uri,
      };
    }
  }

  throw new Error("Compressed avatar still exceeds 2 MB. Please choose a different photo.");
}
