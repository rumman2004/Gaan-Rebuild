import React, { useEffect, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  AlertCircle,
  AudioLines,
  Check,
  ChevronRight,
  Globe,
  Headphones,
  Laptop,
  LogIn,
  MonitorSpeaker,
  RefreshCw,
  Smartphone,
  Tablet,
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
import { shownTrack, usePlayer } from "../store/player";
import { useSession } from "../store/session";
import { useUI } from "../store/ui";
import { RADII, useTheme } from "../theme";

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

function DeviceTypeIcon({
  type,
  isLocalTablet = false,
  size,
  color,
}: {
  type?: ConnectDevice["type"];
  isLocalTablet?: boolean;
  size: number;
  color: string;
}) {
  if (type === "desktop") return <Laptop size={size} color={color} />;
  if (type === "web") return <Globe size={size} color={color} />;
  return isLocalTablet ? <Tablet size={size} color={color} /> : <Smartphone size={size} color={color} />;
}

function formatLocalPlatform(isTablet: boolean): string {
  if (Platform.OS === "ios") return isTablet ? "iPadOS" : "iOS";
  if (Platform.OS === "android") return isTablet ? "Android Tablet" : "Android";
  return Platform.OS;
}

function defaultOwnDeviceName(customName: string | null, isTablet: boolean): string {
  const generic = isTablet
    ? Platform.OS === "ios"
      ? "This iPad"
      : "This tablet"
    : Platform.OS === "ios"
    ? "This iPhone"
    : "This Android phone";
  if (!customName || customName === "This Android phone" || customName === "This iPhone" || customName === "This phone") {
    return "";
  }
  if (customName === generic) return "";
  return customName;
}

function DevicePickerSheet({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const localLabel = isTablet ? "This tablet" : "This phone";
  const localOsLabel = formatLocalPlatform(isTablet);

  const sessionMode = useSession((s) => s.mode);
  const customDeviceName = usePlayback((s) => s.deviceName);
  const currentTrack = usePlayer(shownTrack);
  const localPlaying = usePlayer((s) => s.playing);

  const controller = useMemo(
    () => new ConnectDevicesController(createMobileConnectSource()),
    []
  );
  const {
    devices,
    phase,
    activeDevice,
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
  const signedIn = sessionMode === "account";
  const ownCustomName = defaultOwnDeviceName(customDeviceName, isTablet);
  const otherDevices = useMemo(
    () =>
      activeDevice
        ? devices.filter(
            (d) => !(d.deviceId === activeDevice.deviceId && d.instanceId === activeDevice.instanceId)
          )
        : devices,
    [devices, activeDevice]
  );

  const heroTitle = activeDevice
    ? activeDevice.local
      ? ownCustomName
        ? `${localLabel} (${ownCustomName})`
        : localLabel
      : activeDevice.name
    : ownCustomName
    ? `${localLabel} (${ownCustomName})`
    : localLabel;

  const heroSubtitle = activeDevice
    ? currentTrack
      ? `${activeDevice.active && playingElsewhere ? "Playing remotely" : localPlaying ? "Playing" : "Paused"} · ${currentTrack.title}`
      : activeDevice.status
    : currentTrack
    ? `${localPlaying ? "Playing on this device" : "Ready on this device"} · ${currentTrack.title}`
    : signedIn
    ? `${localOsLabel} · Local playback`
    : `${localOsLabel} · Local device`;

  const openAudioOutput = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    onClose();
    useUI.getState().setOutputPickerOpen(true);
  };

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
              backgroundColor: theme.surface,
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
              <View style={[styles.headerBadge, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
                <MonitorSpeaker
                  size={18}
                  color={playingElsewhere ? theme.successGreen : theme.accent}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.title, { color: theme.inkHi }]}>Connect to a device</Text>
                <Text style={[styles.subtitle, { color: theme.inkDim }]} numberOfLines={1}>
                  {phase === "connected"
                    ? playingElsewhere
                      ? "Listening remotely — select a device to switch"
                      : "Control GAAN playback across your devices"
                    : !signedIn
                    ? `Playing locally on ${localLabel.toLowerCase()}`
                    : phase === "connecting"
                    ? "Connecting playback sync…"
                    : "Offline mode — local playback active"}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close device picker"
              style={[styles.closeBtn, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
            >
              <X size={16} color={theme.inkHi} />
            </Pressable>
          </View>

          {bannerError ? (
            <View
              style={[
                styles.errorBanner,
                {
                  backgroundColor: theme.panel,
                  borderColor: `${theme.warningAmber}88`,
                },
              ]}
            >
              <AlertCircle size={17} color={theme.warningAmber} />
              <Text style={[styles.errorText, { color: theme.inkHi }]}>
                {selection?.phase === "error"
                  ? selection.error
                  : error === "PLAYBACK_DEVICE_REVOKED"
                  ? "This device was removed from synced playback devices."
                  : "Playback sync is offline. Local playback stays available."}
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

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {/* Current active playback hero card */}
            <View
              style={[
                styles.heroCard,
                {
                  backgroundColor: `${theme.successGreen}16`,
                  borderColor: `${theme.successGreen}55`,
                },
              ]}
            >
              <View style={[styles.heroIconWrap, { backgroundColor: `${theme.successGreen}24` }]}>
                <DeviceTypeIcon
                  type={activeDevice?.type}
                  isLocalTablet={activeDevice ? activeDevice.local && isTablet : isTablet}
                  size={22}
                  color={theme.successGreen}
                />
              </View>
              <View style={styles.rowBody}>
                <View style={styles.heroKickerRow}>
                  <AudioLines size={12} color={theme.successGreen} />
                  <Text style={[styles.heroKicker, { color: theme.successGreen }]}>
                    {playingElsewhere ? "Listening remotely" : "Current device"}
                  </Text>
                </View>
                <Text style={[styles.heroTitle, { color: theme.inkHi }]} numberOfLines={1}>
                  {heroTitle}
                </Text>
                <Text style={[styles.heroSubtitle, { color: theme.inkDim }]} numberOfLines={1}>
                  {heroSubtitle}
                </Text>
              </View>
              <View style={[styles.livePill, { backgroundColor: `${theme.successGreen}24` }]}>
                <View style={[styles.liveDot, { backgroundColor: theme.successGreen }]} />
                <Text style={[styles.livePillText, { color: theme.successGreen }]}>Active</Text>
              </View>
            </View>

            {/* Other / selectable GAAN Connect devices (active device already displayed in Hero Card above) */}
            {otherDevices.length > 0 ? (
              <View style={styles.sectionBlock}>
                <Text style={[styles.sectionTitle, { color: theme.inkDim }]}>
                  {activeDevice ? "SELECT ANOTHER DEVICE" : "SELECT A DEVICE"}
                </Text>
                {otherDevices.map((dev) => {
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

                  const displayName = dev.local
                    ? dev.name === localLabel || dev.name === "This phone"
                      ? localLabel
                      : `${localLabel} (${dev.name})`
                    : dev.name;

                  return (
                    <Pressable
                      key={`${dev.deviceId}:${dev.instanceId}`}
                      disabled={disabled}
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => undefined);
                        void selectDevice(dev.deviceId);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${dev.local ? localLabel : dev.name}, ${dev.status}`}
                      accessibilityState={{
                        disabled,
                        selected: dev.active,
                        busy: rowConnecting,
                      }}
                      style={[
                        styles.row,
                        {
                          backgroundColor: dev.active ? `${theme.successGreen}12` : theme.panel,
                          borderColor: dev.active ? theme.successGreen : theme.hairlineColor,
                          opacity: !dev.online ? 0.55 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.rowIconWrap,
                          { backgroundColor: dev.active ? `${theme.successGreen}22` : theme.surface },
                        ]}
                      >
                        {dev.active ? (
                          <AudioLines size={18} color={theme.successGreen} />
                        ) : (
                          <DeviceTypeIcon
                            type={dev.type}
                            isLocalTablet={dev.local && isTablet}
                            size={18}
                            color={rowColor}
                          />
                        )}
                      </View>

                      <View style={styles.rowBody}>
                        <View style={styles.rowTitleLine}>
                          <Text
                            style={[styles.rowName, { color: rowColor }]}
                            numberOfLines={1}
                          >
                            {displayName}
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
                })}
              </View>
            ) : null}

            {/* Audio output route shortcut (Bluetooth / AirPlay / Speaker) */}
            <Pressable
              onPress={openAudioOutput}
              accessibilityRole="button"
              accessibilityLabel="Switch audio output device"
              style={({ pressed }) => [
                styles.outputCard,
                {
                  backgroundColor: pressed ? theme.selectedTint : theme.panel,
                  borderColor: theme.hairlineColor,
                },
              ]}
            >
              <View style={[styles.rowIconWrap, { backgroundColor: theme.surface }]}>
                <Headphones size={18} color={theme.inkHi} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowName, { color: theme.inkHi }]}>Audio output</Text>
                <Text style={[styles.rowStatus, { color: theme.inkDim }]}>
                  {Platform.OS === "ios"
                    ? "AirPlay, Bluetooth & speaker"
                    : "Bluetooth, headphones & phone speaker"}
                </Text>
              </View>
              <ChevronRight size={17} color={theme.inkDim} />
            </Pressable>

            {/* Sign-in / multi-device hint */}
            {!signedIn ? (
              <View style={[styles.hintCard, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
                <View style={styles.hintBody}>
                  <Text style={[styles.hintTitle, { color: theme.inkHi }]}>
                    Sync across your devices
                  </Text>
                  <Text style={[styles.hintNote, { color: theme.inkDim }]}>
                    Sign in to control playback between GAAN desktop, tablets, and your phone.
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    onClose();
                    useUI.getState().openAccountModal("signin");
                  }}
                  style={[styles.signInBtn, { backgroundColor: theme.primary }]}
                  accessibilityRole="button"
                  accessibilityLabel="Sign in to sync devices"
                >
                  <LogIn size={13} color={theme.onPrimary} />
                  <Text style={[styles.signInBtnText, { color: theme.onPrimary }]}>Sign in</Text>
                </Pressable>
              </View>
            ) : (devices.length === 0 || otherOnline === 0) && !disconnected ? (
              <View style={[styles.hintCard, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
                <View style={styles.hintBody}>
                  <Text style={[styles.hintTitle, { color: theme.inkHi }]}>
                    Looking for another device?
                  </Text>
                  <Text style={[styles.hintNote, { color: theme.inkDim }]}>
                    Open GAAN on your computer or another mobile device with the same account to transfer playback.
                  </Text>
                </View>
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
    maxHeight: "82%",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 2,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 10,
  },
  headerTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },
  headerBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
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
    paddingHorizontal: 12,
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
    maxHeight: 460,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 12,
  },
  heroCard: {
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  heroIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  heroKickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heroKicker: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  heroTitle: {
    fontSize: 15.5,
    fontWeight: "800",
    marginTop: 2,
  },
  heroSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  livePillText: {
    fontSize: 11,
    fontWeight: "700",
  },
  sectionBlock: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.7,
    paddingHorizontal: 4,
  },
  row: {
    minHeight: 60,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  outputCard: {
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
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
  hintCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  hintBody: {
    flex: 1,
    gap: 3,
  },
  hintTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  hintNote: {
    fontSize: 12,
    lineHeight: 17,
  },
  signInBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  signInBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
});
