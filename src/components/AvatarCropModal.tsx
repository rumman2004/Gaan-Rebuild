/**
 * Mobile square avatar crop & upload modal.
 * Previews a square crop (with circular guide), lets the user pan and adjust zoom,
 * resizes/compresses to 512x512 JPEG under 2 MB (stripping EXIF metadata),
 * uploads with the signed-in session, and handles progress, error, and retry.
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { RotateCcw, Upload, X, ZoomIn, ZoomOut } from "lucide-react-native";
import { uploadAvatar } from "../services/auth";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { defaultSquareCrop, processAvatarCrop, type PickedAvatarAsset } from "../utils/avatarImage";

const PREVIEW_BOX = 250;

export function AvatarCropModal({
  asset,
  onClose,
  onSaved,
}: {
  asset: PickedAvatarAsset;
  onClose: () => void;
  onSaved: () => void;
}) {
  const theme = useTheme();
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0); // -1..1
  const [panY, setPanY] = useState(0); // -1..1
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setError(null);
    setStatusText(null);
  }, [asset.uri]);

  const computeCrop = () => {
    const base = defaultSquareCrop(asset.width, asset.height);
    const size = Math.max(1, Math.round(base.size / zoom));
    const maxOffsetX = Math.max(0, asset.width - size);
    const maxOffsetY = Math.max(0, asset.height - size);
    return {
      originX: Math.max(0, Math.min(maxOffsetX, Math.round(maxOffsetX / 2 + (panX * maxOffsetX) / 2))),
      originY: Math.max(0, Math.min(maxOffsetY, Math.round(maxOffsetY / 2 + (panY * maxOffsetY) / 2))),
      size,
    };
  };

  const handleSave = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setStatusText("Cropping and compressing (512×512)...");
      const processed = await processAvatarCrop(asset, computeCrop());
      setStatusText("Uploading profile picture...");
      await uploadAvatar(processed.bytes, processed.contentType);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload profile picture.");
    } finally {
      setStatusText(null);
      setBusy(false);
    }
  };

  const baseScale = PREVIEW_BOX / Math.max(1, Math.min(asset.width, asset.height));
  const scale = baseScale * zoom;
  const dispW = asset.width * scale;
  const dispH = asset.height * scale;
  const overflowX = Math.max(0, dispW - PREVIEW_BOX);
  const overflowY = Math.max(0, dispH - PREVIEW_BOX);
  const imgLeft = -overflowX / 2 - (panX * overflowX) / 2;
  const imgTop = -overflowY / 2 - (panY * overflowY) / 2;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.inkHi }]}>Adjust profile picture</Text>
            <Pressable
              onPress={onClose}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close crop preview"
              style={styles.closeBtn}
            >
              <X size={18} color={theme.inkDim} />
            </Pressable>
          </View>

          <View style={[styles.previewBox, { borderColor: theme.hairlineColor }]}>
            <Image
              source={{ uri: asset.uri }}
              contentFit="cover"
              style={{
                position: "absolute",
                width: dispW,
                height: dispH,
                left: imgLeft,
                top: imgTop,
              }}
            />
            <View pointerEvents="none" style={styles.circleGuide} />
          </View>

          <View style={styles.controlsRow}>
            <Pressable
              onPress={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              disabled={busy || zoom <= 1}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor, opacity: zoom <= 1 ? 0.45 : 1 }]}
              accessibilityLabel="Zoom out"
            >
              <ZoomOut size={16} color={theme.inkHi} />
            </Pressable>
            <Text style={[styles.zoomLabel, { color: theme.inkDim }]}>{zoom.toFixed(2)}×</Text>
            <Pressable
              onPress={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              disabled={busy || zoom >= 3}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor, opacity: zoom >= 3 ? 0.45 : 1 }]}
              accessibilityLabel="Zoom in"
            >
              <ZoomIn size={16} color={theme.inkHi} />
            </Pressable>
            <Pressable
              onPress={() => setPanX((x) => Math.max(-1, Number((x - 0.25).toFixed(2))))}
              disabled={busy}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor }]}
              accessibilityLabel="Pan left"
            >
              <Text style={{ color: theme.inkHi, fontWeight: "700" }}>←</Text>
            </Pressable>
            <Pressable
              onPress={() => setPanX((x) => Math.min(1, Number((x + 0.25).toFixed(2))))}
              disabled={busy}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor }]}
              accessibilityLabel="Pan right"
            >
              <Text style={{ color: theme.inkHi, fontWeight: "700" }}>→</Text>
            </Pressable>
            <Pressable
              onPress={() => setPanY((y) => Math.max(-1, Number((y - 0.25).toFixed(2))))}
              disabled={busy}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor }]}
              accessibilityLabel="Pan up"
            >
              <Text style={{ color: theme.inkHi, fontWeight: "700" }}>↑</Text>
            </Pressable>
            <Pressable
              onPress={() => setPanY((y) => Math.min(1, Number((y + 0.25).toFixed(2))))}
              disabled={busy}
              style={[styles.toolBtn, { borderColor: theme.hairlineColor }]}
              accessibilityLabel="Pan down"
            >
              <Text style={{ color: theme.inkHi, fontWeight: "700" }}>↓</Text>
            </Pressable>
          </View>

          {statusText && (
            <View style={styles.statusRow}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={{ color: theme.inkDim, fontSize: 13 }}>{statusText}</Text>
            </View>
          )}

          {error && (
            <View style={[styles.errorBox, { borderColor: "rgba(239,68,68,0.45)" }]}>
              <Text style={styles.errorText}>{error}</Text>
              {!busy && (
                <Pressable onPress={() => void handleSave()} style={styles.retryBtn} accessibilityLabel="Retry avatar upload">
                  <RotateCcw size={13} color="#ffffff" />
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              )}
            </View>
          )}

          <View style={styles.actionsRow}>
            <Pressable
              onPress={onClose}
              disabled={busy}
              style={[styles.actionBtn, { borderColor: theme.hairlineColor, opacity: busy ? 0.5 : 1 }]}
            >
              <Text style={{ color: theme.inkHi, fontWeight: "600" }}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleSave()}
              disabled={busy}
              style={[styles.actionBtn, styles.saveBtn, { backgroundColor: theme.primary, opacity: busy ? 0.65 : 1 }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={theme.onPrimary} />
              ) : (
                <Upload size={15} color={theme.onPrimary} />
              )}
              <Text style={{ color: theme.onPrimary, fontWeight: "700" }}>
                {busy ? "Saving..." : "Save photo"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 18,
    gap: 14,
    alignItems: "center",
  },
  header: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  previewBox: {
    width: PREVIEW_BOX,
    height: PREVIEW_BOX,
    borderRadius: RADII.md,
    borderWidth: 1,
    overflow: "hidden",
    backgroundColor: "#000000",
  },
  circleGuide: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: PREVIEW_BOX / 2,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.8)",
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  toolBtn: {
    minWidth: 36,
    height: 36,
    paddingHorizontal: 8,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomLabel: {
    fontSize: 12.5,
    fontWeight: "600",
    minWidth: 42,
    textAlign: "center",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  errorBox: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(239,68,68,0.16)",
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    flex: 1,
    color: "#fecaca",
    fontSize: 12.5,
  },
  retryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  retryText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },
  actionsRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 4,
  },
  actionBtn: {
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  saveBtn: {
    borderWidth: 0,
  },
});
