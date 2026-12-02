import React, { useEffect, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  AlertCircle,
  BarChart3,
  Check,
  Globe,
  Laptop,
  MonitorSpeaker,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react-native";
import {
  getPlaybackCoordinator,
  onPlaybackReceipt,
  retryPlaybackConnection,
} from "../services/playbackSync/controller";
import {
  ConnectDevicesController,
  type ConnectDevice,
  type ConnectDevicesSource,
} from "../services/playbackSync/connectDevices";
import { useConnectDevices } from "../services/playbackSync/useConnectDevices";
import { usePlayback } from "../store/playback";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";

function createMobileConnectSource(): ConnectDevicesSource {
  return {
    getState: () => getPlaybackCoordinator()?.getState() ?? usePlayback.getState(),
    subscribe: (listener) => usePlayback.subscribe(() => listener()),
    onReceipt: (listener) => onPlaybackReceipt(listener),
    transfer: (deviceId) => {
      const coordinator = getPlaybackCoordinator();
      if (!coordinator) return Promise.reject(new Error("PLAYBACK_DEVICE_REQUIRED"));
      return coordinator.transfer(deviceId);
    },
    retry: () => retryPlaybackConnection(),
  };
}

function deviceTypeIcon(type: ConnectDevice["type"]) {
  if (type === "desktop") return Laptop;
  if (type === "web") return Globe;
  return Smartphone;
}

function DevicePickerSheet({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const controller = useMemo(
    () => new ConnectDevicesController(createMobileConnectSource()),
    []
  );
  const {
    devices,
    phase,
    playingElsewhere,
    otherOnline,
    selection,
    error,
    retrying,
    selectDevice,
    retry,
  } = useConnectDevices(controller);

  const prevOutcomeRef = useRef<string | null>(null);
  useEffect(() => {
    const key = selection ? `${selection.deviceId}:${selection.phase}` : null;
    if (!key || key === prevOutcomeRef.current) return;
    prevOutcomeRef.current = key;
    if (selection?.phase === "success") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      const timer = setTimeout(onClose, 550);
      return () => clearTimeout(timer);
    }
    if (selection?.phase === "error") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
    }
  }, [selection, onClose]);

  const disconnected = phase === "reconnecting" || phase === "error";
  const bannerError = selection?.phase === "error" ? selection.error : disconnected ? error : null;

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Dismiss device picker"
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.panel,
              borderColor: theme.hairlineStrongColor,
              paddingBottom: Math.max(22, insets.bottom + 12),
            },
          ]}
        >
          <View style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: theme.inkGhost }]} />
          </View>

          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <MonitorSpeaker
                size={20}
                color={playingElsewhere ? theme.successGreen : theme.accent}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: theme.inkHi }]}>Connect to a device</Text>
                <Text style={[styles.subtitle, { color: theme.inkDim }]} numberOfLines={1}>
                  {phase === "connected"
                    ? playingElsewhere
                      ? "Listening remotely — select a device to switch"
                      : "Choose where GAAN plays your music"
                    : phase === "connecting"
                    ? "Connecting playback sync…"
                    : "Playback sync disconnected"}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close device picker"
              style={styles.closeBtn}
            >
              <X size={20} color={theme.inkDim} />
            </Pressable>
          </View>

          {bannerError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: theme.elevated,
                  borderColor: theme.warningAmber,
                },
              ]}
            >
              <AlertCircle size={17} color={theme.warningAmber} />
              <Text style={[styles.errorText, { color: theme.inkHi }]}>
                {selection?.phase === "error"
                  ? selection.error
                  : error === "PLAYBACK_DEVICE_REVOKED"
                  ? "This phone was removed from playback devices."
                  : "Playback sync is offline. Check your connection and try again."}
              </Text>
              {error !== "PLAYBACK_DEVICE_REVOKED" && (
                <Pressable
                  disabled={retrying}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => undefined);
                    void retry();
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Retry playback connection"
                  style={[styles.retryBtn, { backgroundColor: theme.primary }]}
                >
                  {retrying ? (
                    <ActivityIndicator size="small" color={theme.onPrimary} />
                  ) : (
                    <>
                      <RefreshCw size={13} color={theme.onPrimary} />
                      <Text style={[styles.retryBtnText, { color: theme.onPrimary }]}>Retry</Text>
                    </>
                  )}
                </Pressable>
              )}
            </View>
          ) : null}

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {devices.length === 0 ? (
              <View style={[styles.emptyBox, { borderColor: theme.hairlineColor }]}>
                <Smartphone size={26} color={theme.inkDim} />
                <Text style={[styles.emptyTitle, { color: theme.inkHi }]}>
                  No registered playback devices
                </Text>
                <Text style={[styles.emptyNote, { color: theme.inkDim }]}>
                  Sign in with an account and stay online to see your phone and other GAAN devices here.
                </Text>
              </View>
            ) : (
              devices.map((dev) => {
                const Icon = deviceTypeIcon(dev.type);
                const rowConnecting =
                  selection?.deviceId === dev.deviceId && selection.phase === "connecting";
                const rowSuccess =
                  selection?.deviceId === dev.deviceId && selection.phase === "success";
                const disabled =
                  !dev.selectable ||
                  selection?.phase === "connecting" ||
                  retrying;
                const rowColor = dev.active
                  ? theme.successGreen
                  : dev.online
                  ? theme.inkHi
                  : theme.inkFaint;

                return (
                  <Pressable
                    key={`${dev.deviceId}:${dev.instanceId}`}
                    disabled={disabled}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => undefined);
                      void selectDevice(dev.deviceId);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${dev.local ? "This phone" : dev.name}, ${dev.status}`}
                    accessibilityState={{
                      disabled,
                      selected: dev.active,
                      busy: rowConnecting,
                    }}
                    style={[
                      styles.row,
                      {
                        backgroundColor: dev.active ? theme.selectedTint : "transparent",
                        borderColor: dev.active ? theme.successGreen : theme.hairlineColor,
                        opacity: !dev.online ? 0.5 : 1,
                      },
                    ]}
                  >
                    <View style={styles.rowIconWrap}>
                      {dev.active ? (
                        <BarChart3 size={20} color={theme.successGreen} />
                      ) : (
                        <Icon size={20} color={rowColor} />
                      )}
                    </View>

                    <View style={styles.rowBody}>
                      <View style={styles.rowTitleLine}>
                        <Text
                          style={[styles.rowName, { color: rowColor }]}
                          numberOfLines={1}
                        >
                          {dev.local
                            ? dev.name === "This phone"
                              ? "This phone"
                              : `This phone (${dev.name})`
                            : dev.name}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.rowStatus,
                          {
                            color: dev.active
                              ? theme.successGreen
                              : !dev.online
                              ? theme.inkFaint
                              : theme.inkDim,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {rowConnecting
                          ? "Connecting…"
                          : rowSuccess
                          ? "Switched playback"
                          : dev.status}
                        {dev.platform ? ` · ${dev.platform}` : ""}
                      </Text>
                    </View>

                    <View style={styles.rowTrail}>
                      {rowConnecting ? (
                        <ActivityIndicator size="small" color={theme.accent} />
                      ) : rowSuccess || dev.active ? (
                        <Check size={18} color={theme.successGreen} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })
            )}

            {devices.length > 0 && otherOnline === 0 && !disconnected ? (
              <View style={[styles.hintCard, { borderColor: theme.hairlineColor }]}>
                <Text style={[styles.hintTitle, { color: theme.inkHi }]}>
                  Looking for another device?
                </Text>
                <Text style={[styles.hintNote, { color: theme.inkDim }]}>
                  Open GAAN on your computer or another phone with the same account to control it from here.
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function DevicePickerModal() {
  const open = useUI((s) => s.devicePickerOpen);
  const close = useUI((s) => s.closeDevicePicker);
  if (!open) return null;
  return <DevicePickerSheet onClose={close} />;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "78%",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 2,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 10,
  },
  headerTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  retryBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  list: {
    maxHeight: 380,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 8,
    gap: 8,
  },
  row: {
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowIconWrap: {
    width: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rowName: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  rowStatus: {
    fontSize: 12,
    marginTop: 2,
  },
  rowTrail: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    padding: 20,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  emptyNote: {
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 18,
  },
  hintCard: {
    marginTop: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    padding: 12,
    gap: 4,
  },
  hintTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  hintNote: {
    fontSize: 12,
    lineHeight: 17,
  },
});
