/**
 * Full-Screen NowPlaying Modal (Art / Canvas Video / Lyrics / Queue / Visualizer) —
 * ported from SOURCE src/components/NowPlaying.tsx.
 * Features MeshBackdrop, looping Animated Canvas via expo-video, real 32-band FFT Spectrum Visualizer,
 * SyncedLyricsView + LyricsTiming, QueuePanel, SeekBar + Transport + VolumeRow,
 * SleepTimerButton, OutputPicker, swipe-down dismissal, and tablet 2-column split mode.
 */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  ChevronDown,
  Heart,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Speaker,
} from "lucide-react-native";
import { useCanvas } from "../hooks/useCanvas";
import { useIdle } from "../hooks/useIdle";
import { trackMenuItems } from "../services/actions";
import { useSpectrumBins } from "../services/audio";
import { retryPlaybackConnection } from "../services/playbackSync/controller";
import { useLibrary } from "../store/library";
import { useLyricsOffset } from "../store/lyricsOffset";
import {
  isPlaybackDisconnected,
  playbackStatusSummary,
  remoteDeviceLabel,
  usePlaybackPresence,
} from "../store/playback";
import { shownTrack, usePlayer } from "../store/player";
import { useSession } from "../store/session";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN } from "../theme";
import type { LyricsResult } from "../types";
import { upgradeArtwork } from "../utils/artwork";
import { shortTitle, titleSource } from "../utils/format";
import { SleepTimerButton } from "./AudioModals";
import { ConnectDeviceButton } from "./ConnectDeviceButton";
import { FitText } from "./FitText";
import { requestLyrics } from "./LyricsCenter";
import { LyricsTiming } from "./LyricsTiming";
import { MeshBackdrop } from "./MeshBackdrop";
import { RepeatIcon, ShuffleIcon } from "./ModeIcons";
import { QueuePanel } from "./QueuePanel";
import { Artwork } from "./primitives";
import { SeekBar, VolumeRow } from "./SeekBar";
import { SyncedLyricsView } from "./SyncedLyrics";

function SpectrumVisualizer({ playing }: { playing: boolean }) {
  const bins = useSpectrumBins((s) => s.bins);
  return (
    <View style={styles.vizRow}>
      {bins.slice(0, 32).map((mag, i) => {
        const h = playing ? Math.max(4, Math.min(34, 4 + mag * 30)) : 4;
        return (
          <View
            key={i}
            style={[
              styles.vizBar,
              {
                height: h,
                opacity: playing ? 0.35 + mag * 0.65 : 0.2,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

function CanvasVideoLayer({ url, playing }: { url: string; playing: boolean }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = true;
    p.muted = true;
    if (playing) p.play();
  });

  useEffect(() => {
    try {
      if (playing) player.play();
      else player.pause();
    } catch {
      /* ignore teardown race */
    }
  }, [playing, player]);

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
    />
  );
}

export function NowPlayingModal() {
  const { width, height } = useWindowDimensions();
  const isTabletLandscape = width >= 840 && width > height;
  const open = useUI((s) => s.nowPlayingOpen);
  const close = useUI((s) => s.closeNowPlaying);

  const track = usePlayer((s) => s.queue[s.index] ?? null);
  const shown = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);

  const liked = useLibrary((s) => (shown ? s.liked.some((t) => t.id === shown.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const boost = useSettings((s) => s.fullBleedArtwork);
  const animatedCanvas = useSettings((s) => s.animatedCanvas);
  const hideVolumeBar = useSettings((s) => s.hideVolumeBar);
  const canvas = useCanvas(shown ?? null);
  const accountMode = useSession((s) => s.mode === "account");
  const playback = usePlaybackPresence();
  const remoteLabel = remoteDeviceLabel(playback);
  const disconnected = isPlaybackDisconnected(playback, accountMode);
  const statusSummary = playbackStatusSummary(playback);
  const playbackErrorCode = playback.error;

  const menuOpen = useUI((s) => !!(s.contextMenu || s.dialog || s.playlistPickerTracks));
  const [mode, setMode] = useState<"art" | "lyrics" | "queue">("art");
  const { idle, bump } = useIdle(open && playing && mode === "art" && !menuOpen, 3200);

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lyricsOffset = useLyricsOffset(track?.id);

  useEffect(() => {
    if (!open || !track) {
      setLyrics(null);
      setLyricsLoading(false);
      return;
    }
    let cancelled = false;
    setLyricsLoading(true);
    void requestLyrics(track).then((res) => {
      if (cancelled) return;
      setLyrics(res ?? null);
      setLyricsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [track?.id, open]);

  const dismissSwipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY([25, 999])
    .onEnd((e) => {
      if (e.translationY > 90) close();
    });

  if (!open) return null;

  const artSize = isTabletLandscape
    ? Math.min(380, height * 0.44)
    : Math.min(width - 48, height * 0.36);

  const tabs: ("art" | "lyrics" | "queue")[] = isTabletLandscape
    ? ["lyrics", "queue"]
    : ["art", "lyrics", "queue"];

  const activeRightMode = isTabletLandscape ? (mode === "art" ? "lyrics" : mode) : mode;

  const renderArtBlock = () => {
    if (!shown) return null;
    const stillUri = upgradeArtwork(shown.thumb, 1088);
    const sourceTag = titleSource(shown.title);
    return (
      <View style={styles.artColumn}>
        <View style={[styles.artworkFrame, { width: artSize, height: artSize }]}>
          <Artwork src={stillUri} size={artSize} radius={18} iconSize={44} targetPx={1088} />
          {animatedCanvas && !!canvas?.url && (
            <CanvasVideoLayer url={canvas.url} playing={playing} />
          )}
        </View>

        <View style={styles.metaCenter}>
          <FitText text={shortTitle(shown.title)} style={styles.trackTitle} />
          <Text style={styles.trackArtist} numberOfLines={1}>
            {shown.artist}
          </Text>
          {!!sourceTag && (
            <Text style={styles.trackSource} numberOfLines={1}>
              From {sourceTag}
            </Text>
          )}
        </View>

        <SpectrumVisualizer playing={playing} />
      </View>
    );
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <View style={styles.root} onTouchStart={bump}>
        <MeshBackdrop artwork={shown?.thumb ?? null} boost={boost} />

        <SafeAreaView style={styles.safe}>
          {/* Header */}
          <GestureDetector gesture={dismissSwipe}>
            <View style={[styles.headerBar, { opacity: idle ? 0.25 : 1 }]}>
              <Pressable
                onPress={close}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close Now Playing"
                style={styles.headerBtn}
              >
                <ChevronDown size={24} color="#ffffff" />
              </Pressable>

              <View style={styles.modeSwitch}>
                {tabs.map((m) => {
                  const selected = activeRightMode === m;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => {
                        bump();
                        setMode(m);
                      }}
                      style={[
                        styles.modeBtn,
                        { backgroundColor: selected ? "rgba(255,255,255,0.16)" : "transparent" },
                      ]}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "700", color: selected ? "#ffffff" : "rgba(255,255,255,0.62)" }}>
                        {m === "art" ? "Playing" : m === "lyrics" ? "Lyrics" : "Queue"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.headerRight}>
                <SleepTimerButton color="rgba(255,255,255,0.85)" />
                <Pressable
                  onPress={() => {
                    bump();
                    useUI.getState().setOutputPickerOpen(true);
                  }}
                  hitSlop={6}
                  style={styles.headerBtn}
                  accessibilityLabel="Audio output"
                >
                  <Speaker size={19} color="rgba(255,255,255,0.85)" />
                </Pressable>
                {shown && (
                  <Pressable
                    onPress={() => {
                      bump();
                      useUI.getState().openContextMenu(0, 0, trackMenuItems(shown));
                    }}
                    hitSlop={6}
                    style={styles.headerBtn}
                    accessibilityLabel="Track options"
                  >
                    <MoreHorizontal size={20} color="rgba(255,255,255,0.85)" />
                  </Pressable>
                )}
              </View>
            </View>
          </GestureDetector>

          {/* Body */}
          {!track || !shown ? (
            <View style={styles.emptyBox}>
              <Music2 size={44} color="rgba(255,255,255,0.45)" />
              <Text style={styles.emptyTitle}>Nothing playing yet</Text>
              <Text style={styles.emptySub}>Play something and it will show up here.</Text>
            </View>
          ) : isTabletLandscape ? (
            <View style={styles.splitBody}>
              <View style={styles.splitLeft}>{renderArtBlock()}</View>
              <View style={styles.splitRight}>
                {activeRightMode === "lyrics" ? (
                  <View style={{ flex: 1 }}>
                    <View style={styles.timingRow}>
                      <LyricsTiming trackId={track.id} lightOnDark />
                    </View>
                    <SyncedLyricsView
                      key={track.id}
                      trackKey={track.id}
                      lyrics={lyrics}
                      loading={lyricsLoading}
                      hero
                      offset={lyricsOffset}
                      lightOnDark
                    />
                  </View>
                ) : (
                  <View style={styles.queueCard}>
                    <QueuePanel />
                  </View>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.phoneBody}>
              {activeRightMode === "art" && renderArtBlock()}
              {activeRightMode === "lyrics" && (
                <View style={{ flex: 1, width: "100%" }}>
                  <View style={styles.timingRow}>
                    <LyricsTiming trackId={track.id} lightOnDark />
                  </View>
                  <SyncedLyricsView
                    key={track.id}
                    trackKey={track.id}
                    lyrics={lyrics}
                    loading={lyricsLoading}
                    hero
                    offset={lyricsOffset}
                    lightOnDark
                  />
                </View>
              )}
              {activeRightMode === "queue" && (
                <View style={[styles.queueCard, { flex: 1, width: "100%" }]}>
                  <QueuePanel />
                </View>
              )}
            </View>
          )}

          {/* Controls Deck */}
          {track && (
            <View style={styles.controlsDeck}>
              {disconnected && statusSummary ? (
                <View style={styles.remoteBannerRow}>
                  <View style={[styles.remotePill, styles.remotePillWarn]}>
                    <Text style={styles.remotePillWarnText} numberOfLines={1}>
                      {statusSummary}
                    </Text>
                    {playbackErrorCode !== "PLAYBACK_DEVICE_REVOKED" && (
                      <Pressable
                        onPress={() => void retryPlaybackConnection().catch(() => undefined)}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Retry playback connection"
                        style={styles.retryChip}
                      >
                        <Text style={styles.retryChipText}>Retry</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ) : remoteLabel ? (
                <View style={styles.remoteBannerRow}>
                  <Pressable
                    onPress={() => useUI.getState().openDevicePicker()}
                    accessibilityRole="button"
                    accessibilityLabel={`Playing on ${remoteLabel}. Switch device`}
                    style={styles.remotePill}
                  >
                    <Speaker size={13} color="#1ed760" />
                    <Text style={styles.remotePillText} numberOfLines={1}>
                      Playing on {remoteLabel}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              <SeekBar large lightOnDark disabled={disconnected} />

              <View style={[styles.transportRow, disconnected ? { opacity: 0.45 } : null]}>
                <Pressable
                  disabled={disconnected}
                  onPress={toggleShuffle}
                  style={styles.secBtn}
                  accessibilityLabel="Shuffle"
                  accessibilityState={{ disabled: disconnected }}
                >
                  <ShuffleIcon on={shuffle} size={20} color={shuffle ? "#1ed760" : "rgba(255,255,255,0.72)"} />
                </Pressable>
                <Pressable
                  disabled={disconnected}
                  onPress={() => prev()}
                  style={styles.secBtn}
                  accessibilityLabel="Previous track"
                  accessibilityState={{ disabled: disconnected }}
                >
                  <SkipBack size={26} color="#ffffff" fill="#ffffff" />
                </Pressable>
                <Pressable
                  disabled={disconnected}
                  onPress={toggle}
                  style={styles.mainPlayBtn}
                  accessibilityLabel={playing ? "Pause" : "Play"}
                  accessibilityState={{ disabled: disconnected }}
                >
                  {buffering ? (
                    <ActivityIndicator size="small" color="#000000" />
                  ) : playing ? (
                    <Pause size={26} color="#000000" fill="#000000" />
                  ) : (
                    <Play size={26} color="#000000" fill="#000000" style={{ marginLeft: 3 }} />
                  )}
                </Pressable>
                <Pressable
                  disabled={disconnected}
                  onPress={() => next(true)}
                  style={styles.secBtn}
                  accessibilityLabel="Next track"
                  accessibilityState={{ disabled: disconnected }}
                >
                  <SkipForward size={26} color="#ffffff" fill="#ffffff" />
                </Pressable>
                <Pressable
                  disabled={disconnected}
                  onPress={cycleRepeat}
                  style={styles.secBtn}
                  accessibilityLabel="Repeat mode"
                  accessibilityState={{ disabled: disconnected }}
                >
                  <RepeatIcon mode={repeat} size={20} color={repeat !== "off" ? "#1ed760" : "rgba(255,255,255,0.72)"} />
                </Pressable>
              </View>

              <View style={styles.bottomUtil}>
                {shown && (
                  <Pressable
                    onPress={() => toggleLike(shown)}
                    onLongPress={() => useUI.getState().openPlaylistPicker([shown])}
                    style={styles.likePill}
                  >
                    <Heart size={16} color={liked ? "#1ed760" : "#ffffff"} fill={liked ? "#1ed760" : "transparent"} />
                    <Text style={styles.likePillText}>{liked ? "In Library" : "Add to Library"}</Text>
                  </Pressable>
                )}
                {hideVolumeBar && !remoteLabel && (
                  <ConnectDeviceButton variant="nowPlaying" lightOnDark />
                )}
              </View>

              {(!hideVolumeBar || !!remoteLabel) && (
                <View style={styles.volumeConnectRow}>
                  <View style={{ flex: 1 }}>
                    <VolumeRow lightOnDark disabled={disconnected} />
                  </View>
                  <ConnectDeviceButton variant="nowPlaying" lightOnDark />
                </View>
              )}
            </View>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000000",
  },
  safe: {
    flex: 1,
  },
  headerBar: {
    minHeight: 54,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  modeSwitch: {
    flexDirection: "row",
    borderRadius: RADII.pill,
    backgroundColor: "rgba(255,255,255,0.08)",
    padding: 3,
    gap: 2,
  },
  modeBtn: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  emptyTitle: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "700",
    marginTop: 6,
  },
  emptySub: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13.5,
  },
  phoneBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  splitBody: {
    flex: 1,
    flexDirection: "row",
    paddingHorizontal: 28,
    gap: 28,
  },
  splitLeft: {
    flex: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  splitRight: {
    flex: 6,
    minHeight: 0,
  },
  artColumn: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    gap: 16,
  },
  artworkFrame: {
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.06)",
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 12,
  },
  metaCenter: {
    alignItems: "center",
    width: "100%",
    paddingHorizontal: 8,
    gap: 4,
  },
  trackTitle: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
    color: "#ffffff",
    textAlign: "center",
  },
  trackArtist: {
    fontSize: 15,
    fontWeight: "600",
    color: "rgba(255,255,255,0.72)",
    textAlign: "center",
  },
  trackSource: {
    fontSize: 12.5,
    color: "rgba(255,255,255,0.5)",
  },
  vizRow: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 16,
  },
  vizBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: "#ffffff",
  },
  timingRow: {
    alignItems: "center",
    paddingVertical: 6,
  },
  queueCard: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: "rgba(18,18,22,0.72)",
    overflow: "hidden",
  },
  controlsDeck: {
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 8,
  },
  remoteBannerRow: {
    alignItems: "center",
    marginBottom: 2,
  },
  remotePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(30, 215, 96, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(30, 215, 96, 0.34)",
  },
  remotePillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#1ed760",
    maxWidth: 260,
  },
  remotePillWarn: {
    backgroundColor: "rgba(255, 190, 92, 0.16)",
    borderColor: "rgba(255, 190, 92, 0.42)",
  },
  remotePillWarnText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#ffcf7d",
    maxWidth: 220,
  },
  retryChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  retryChipText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  transportRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  secBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  mainPlayBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
  bottomUtil: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  volumeConnectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  likePill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    backgroundColor: "rgba(255,255,255,0.1)",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  likePillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#ffffff",
  },
});
