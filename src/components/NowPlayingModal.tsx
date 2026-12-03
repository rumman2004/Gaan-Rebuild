/**
 * Full-Screen NowPlaying Modal — lightweight, smooth gesture-driven player sheet.
 * Features interactive swipe-down dismissal, MeshBackdrop, looping Animated Canvas via expo-video,
 * memoized SpectrumVisualizer, SyncedLyricsView + LyricsTiming, pop-up QueueSheetModal,
 * SeekBar + Transport, and a bottom icon dock (Lyrics · Connect/Output · Sleep · Queue) with no volume slider.
 */
import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  ChevronDown,
  Heart,
  ListMusic,
  MicVocal,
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
import { QueuePanel, QueueSheetModal } from "./QueuePanel";
import { Artwork } from "./primitives";
import { SeekBar } from "./SeekBar";
import { SyncedLyricsView } from "./SyncedLyrics";

const VIZ_BAR_COUNT = 25;
const VIZ_CENTER = (VIZ_BAR_COUNT - 1) / 2;
const VIZ_INDICES = Array.from({ length: VIZ_BAR_COUNT }, (_, i) => i);

/**
 * Symmetrical GPU-accelerated live acoustic wave.
 * Subscribes imperatively to FFT frames and animates `scaleY` via native driver
 * so React never re-renders on audio frames and high-frequency drop-offs stay balanced.
 */
const SpectrumVisualizer = memo(function SpectrumVisualizer({
  playing,
  enabled,
}: {
  playing: boolean;
  enabled: boolean;
}) {
  const reduceAnimation = useSettings((s) => s.reduceAnimation);
  const anims = useRef(VIZ_INDICES.map(() => new Animated.Value(0.14))).current;
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const animateTo = (targets: number[], durationMs: number) => {
      activeAnimRef.current?.stop();
      const seq = Animated.parallel(
        anims.map((val, i) =>
          Animated.timing(val, {
            toValue: targets[i] ?? 0.14,
            duration: durationMs,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          })
        ),
        { stopTogether: false }
      );
      activeAnimRef.current = seq;
      seq.start();
    };

    if (!playing || reduceAnimation) {
      const rest = playing ? 0.24 : 0.14;
      animateTo(
        VIZ_INDICES.map((i) => {
          const dist = Math.abs(i - VIZ_CENTER) / VIZ_CENTER;
          return playing ? Math.max(0.14, rest * (1 - dist * 0.4)) : 0.14;
        }),
        180
      );
      return;
    }

    const computeTargets = (bins: number[]): number[] => {
      const raw = VIZ_INDICES.map((i) => {
        const normDist = Math.abs(i - VIZ_CENTER) / VIZ_CENTER;
        // Sample the rich 30Hz..7kHz bands symmetrically from center outward.
        const bandPos = normDist * 16;
        const lo = Math.min(bins.length - 1, Math.floor(bandPos));
        const hi = Math.min(bins.length - 1, lo + 1);
        const frac = bandPos - lo;
        const sample = (bins[lo] ?? 0) * (1 - frac) + (bins[hi] ?? 0) * frac;
        const envelope = 1 - normDist * 0.32;
        return Math.max(0.14, Math.min(1, 0.14 + sample * 0.86 * envelope));
      });
      // 3-tap spatial filter keeps neighboring bars gliding as one cohesive wave.
      return raw.map((cur, i) => {
        const prev = raw[Math.max(0, i - 1)] ?? cur;
        const next = raw[Math.min(raw.length - 1, i + 1)] ?? cur;
        return prev * 0.22 + cur * 0.56 + next * 0.22;
      });
    };

    let lastTick = 0;
    const initial = useSpectrumBins.getState().bins;
    if (initial.length) animateTo(computeTargets(initial), 65);

    const unsub = useSpectrumBins.subscribe((state) => {
      const now = Date.now();
      if (now - lastTick < 42 || !state.bins.length) return;
      lastTick = now;
      animateTo(computeTargets(state.bins), 62);
    });

    return () => {
      unsub();
      activeAnimRef.current?.stop();
    };
  }, [enabled, playing, reduceAnimation, anims]);

  if (!enabled) return null;

  return (
    <View style={styles.vizRow}>
      {VIZ_INDICES.map((i) => {
        const normDist = Math.abs(i - VIZ_CENTER) / VIZ_CENTER;
        const opacity = playing ? 0.92 - normDist * 0.36 : 0.22;
        return (
          <Animated.View
            key={i}
            style={[
              styles.vizBar,
              {
                height: 26,
                opacity,
                transform: [{ scaleY: anims[i]! }],
              },
            ]}
          />
        );
      })}
    </View>
  );
});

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
  const upcomingCount = usePlayer((s) => Math.max(0, s.queue.length - s.index - 1));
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
  const canvas = useCanvas(shown ?? null);
  const accountMode = useSession((s) => s.mode === "account");
  const playback = usePlaybackPresence();
  const remoteLabel = remoteDeviceLabel(playback);
  const disconnected = isPlaybackDisconnected(playback, accountMode);
  const statusSummary = playbackStatusSummary(playback);
  const playbackErrorCode = playback.error;

  const menuOpen = useUI((s) => !!(s.contextMenu || s.dialog || s.playlistPickerTracks));
  const [mode, setMode] = useState<"art" | "lyrics">("art");
  const [queueOpen, setQueueOpen] = useState(false);
  const { idle, bump } = useIdle(open && playing && mode === "art" && !menuOpen && !queueOpen, 3200);

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lyricsOffset = useLyricsOffset(track?.id);

  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const wasOpenRef = useRef(false);

  if (open && !wasOpenRef.current) {
    closingRef.current = false;
    dragY.setValue(0);
  }
  wasOpenRef.current = open;

  useEffect(() => {
    if (!open) {
      setQueueOpen(false);
      setMode("art");
    }
  }, [open]);

  useEffect(() => {
    if (!open || !track || (mode !== "lyrics" && !isTabletLandscape)) {
      return;
    }
    let cancelled = false;
    void requestLyrics(track).then((res) => {
      if (cancelled) return;
      setLyrics(res ?? null);
      setLyricsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [track?.id, open, mode, isTabletLandscape, track]);

  const modeRef = useRef(mode);
  modeRef.current = mode;

  const dismissSmoothly = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(dragY, {
      toValue: height,
      duration: 170,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        close();
      } else {
        closingRef.current = false;
      }
    });
  }, [dragY, height, close]);

  const dismissRef = useRef(dismissSmoothly);
  dismissRef.current = dismissSmoothly;

  const createSheetPan = (artOnly: boolean) =>
    PanResponder.create({
      // Child Pressables and SeekBar claim touch-down first; background/artwork falls back here so MOVE events fire.
      onStartShouldSetPanResponder: () => !artOnly || modeRef.current === "art",
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        (!artOnly || modeRef.current === "art") &&
        gs.dy > 12 &&
        Math.abs(gs.dy) > Math.abs(gs.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_, gs) =>
        (!artOnly || modeRef.current === "art") &&
        gs.dy > 16 &&
        Math.abs(gs.dy) > Math.abs(gs.dx) * 1.6,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > 0) dragY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 105 || gs.vy > 0.65) {
          dismissRef.current();
        } else {
          Animated.spring(dragY, {
            toValue: 0,
            damping: 22,
            stiffness: 280,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(dragY, {
          toValue: 0,
          damping: 22,
          stiffness: 280,
          useNativeDriver: true,
        }).start();
      },
    });

  const bodyPanResponder = useRef(createSheetPan(true)).current;
  const headerPanResponder = useRef(createSheetPan(false)).current;

  if (!open) return null;

  const artSize = isTabletLandscape
    ? Math.min(380, height * 0.45)
    : Math.min(width - 44, height * 0.38);

  const sourceTag = shown ? titleSource(shown.title) : null;
  const headerSubtitle = sourceTag
    ? `Playing from ${sourceTag}`
    : shown?.album
    ? shown.album
    : "Now Playing";

  const renderArtBlock = () => {
    if (!shown) return null;
    const stillUri = upgradeArtwork(shown.thumb, 1088);
    return (
      <View style={styles.artColumn}>
        <View style={[styles.artworkFrame, { width: artSize, height: artSize }]}>
          <Artwork src={stillUri} size={artSize} radius={20} iconSize={44} targetPx={1088} />
          {animatedCanvas && !!canvas?.url && (
            <CanvasVideoLayer url={canvas.url} playing={playing} />
          )}
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaLeft}>
            <FitText text={shortTitle(shown.title)} style={styles.trackTitle} />
            <Text style={styles.trackArtist} numberOfLines={1}>
              {shown.artist}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => undefined);
              toggleLike(shown);
            }}
            onLongPress={() => useUI.getState().openPlaylistPicker([shown])}
            hitSlop={8}
            style={styles.heartIconBtn}
            accessibilityRole="button"
            accessibilityLabel={liked ? "In Library" : "Add to Library"}
          >
            <Heart
              size={22}
              color={liked ? "#1ed760" : "rgba(255,255,255,0.85)"}
              fill={liked ? "#1ed760" : "transparent"}
            />
          </Pressable>
        </View>

        <SpectrumVisualizer playing={playing} enabled={open && mode === "art" && !queueOpen} />
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismissSmoothly}>
      <View style={styles.modalBackdrop}>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: "#000000",
              opacity: dragY.interpolate({
                inputRange: [0, Math.max(1, height * 0.85)],
                outputRange: [0.45, 0],
                extrapolate: "clamp",
              }),
            },
          ]}
        />
        <Animated.View
          style={[
            styles.root,
            {
              transform: [{ translateY: dragY }],
            },
          ]}
          onTouchStart={bump}
          {...bodyPanResponder.panHandlers}
        >
          <MeshBackdrop artwork={shown?.thumb ?? null} boost={boost} />

          <SafeAreaView style={styles.safe}>
            {/* Drag handle + clean minimal top bar */}
            <View style={[styles.topChrome, { opacity: idle ? 0.35 : 1 }]} {...headerPanResponder.panHandlers}>
              <View style={styles.handleWrap}>
                <View style={styles.handle} />
              </View>
              <View style={styles.headerBar}>
                <Pressable
                  onPress={dismissSmoothly}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close Now Playing"
                  style={styles.headerBtn}
                >
                  <ChevronDown size={25} color="#ffffff" />
                </Pressable>

                <View style={styles.headerCenter}>
                  <Text style={styles.headerKicker}>
                    {mode === "lyrics" ? "LYRICS" : "NOW PLAYING"}
                  </Text>
                  <Text style={styles.headerSub} numberOfLines={1}>
                    {headerSubtitle}
                  </Text>
                </View>

                {shown ? (
                  <Pressable
                    onPress={() => {
                      bump();
                      useUI.getState().openContextMenu(0, 0, trackMenuItems(shown));
                    }}
                    hitSlop={8}
                    style={styles.headerBtn}
                    accessibilityLabel="Track options"
                  >
                    <MoreHorizontal size={22} color="rgba(255,255,255,0.9)" />
                  </Pressable>
                ) : (
                  <View style={styles.headerBtn} />
                )}
              </View>
            </View>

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
                  {mode === "lyrics" ? (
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
                {mode === "art" ? (
                  <View style={{ width: "100%", alignItems: "center" }}>{renderArtBlock()}</View>
                ) : (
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
              </View>
            )}

            {/* Controls Deck + Bottom Icon Dock */}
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

                <GestureHandlerRootView style={{ width: "100%" }}>
                  <SeekBar large lightOnDark disabled={disconnected} />
                </GestureHandlerRootView>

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

                {/* Bottom icon dock: Lyrics · Sleep · Connect/Output · Queue */}
                <View style={styles.bottomDock}>
                  <Pressable
                    onPress={() => {
                      bump();
                      void Haptics.selectionAsync().catch(() => undefined);
                      setMode((m) => {
                        const nextMode = m === "lyrics" ? "art" : "lyrics";
                        if (nextMode === "lyrics") {
                          setLyricsLoading(true);
                        }
                        return nextMode;
                      });
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={mode === "lyrics" ? "Hide lyrics" : "Show lyrics"}
                    accessibilityState={{ selected: mode === "lyrics" }}
                    style={[
                      styles.dockIconBtn,
                      mode === "lyrics" && styles.dockIconBtnActive,
                    ]}
                  >
                    <MicVocal size={19} color={mode === "lyrics" ? "#1ed760" : "rgba(255,255,255,0.84)"} />
                  </Pressable>

                  <View style={styles.dockIconBtn}>
                    <SleepTimerButton color="rgba(255,255,255,0.84)" />
                  </View>

                  {accountMode ? (
                    <ConnectDeviceButton variant="nowPlaying" lightOnDark />
                  ) : (
                    <Pressable
                      onPress={() => {
                        bump();
                        void Haptics.selectionAsync().catch(() => undefined);
                        useUI.getState().setOutputPickerOpen(true);
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Audio output"
                      style={styles.dockIconBtn}
                    >
                      <Speaker size={19} color="rgba(255,255,255,0.84)" />
                    </Pressable>
                  )}

                  {accountMode && (
                    <Pressable
                      onPress={() => {
                        bump();
                        void Haptics.selectionAsync().catch(() => undefined);
                        useUI.getState().setOutputPickerOpen(true);
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Audio output"
                      style={styles.dockIconBtn}
                    >
                      <Speaker size={19} color="rgba(255,255,255,0.84)" />
                    </Pressable>
                  )}

                  <Pressable
                    onPress={() => {
                      bump();
                      void Haptics.selectionAsync().catch(() => undefined);
                      setQueueOpen(true);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Open queue"
                    style={[
                      styles.dockIconBtn,
                      queueOpen && styles.dockIconBtnActive,
                    ]}
                  >
                    <ListMusic size={19} color={queueOpen ? "#1ed760" : "rgba(255,255,255,0.84)"} />
                    {upcomingCount > 0 ? (
                      <View style={styles.queueBadge}>
                        <Text style={styles.queueBadgeText}>
                          {upcomingCount > 99 ? "99+" : String(upcomingCount)}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                </View>
              </View>
            )}
          </SafeAreaView>
        </Animated.View>
      </View>

      <QueueSheetModal visible={queueOpen} onClose={() => setQueueOpen(false)} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: "transparent",
  },
  root: {
    flex: 1,
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  safe: {
    flex: 1,
  },
  topChrome: {
    paddingTop: 4,
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 4,
    paddingBottom: 2,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.34)",
  },
  headerBar: {
    minHeight: 48,
    paddingHorizontal: 14,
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
  headerCenter: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 8,
  },
  headerKicker: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: "rgba(255,255,255,0.58)",
  },
  headerSub: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#ffffff",
    marginTop: 1,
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
    paddingHorizontal: 22,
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
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.06)",
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 14,
    elevation: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
    paddingHorizontal: 2,
    gap: 12,
  },
  metaLeft: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  trackTitle: {
    fontSize: 21,
    fontWeight: "900",
    letterSpacing: -0.4,
    color: "#ffffff",
  },
  trackArtist: {
    fontSize: 14.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.74)",
  },
  heartIconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  vizRow: {
    height: 28,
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
    paddingTop: 6,
    paddingBottom: 14,
    gap: 10,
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
  bottomDock: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingTop: 4,
  },
  dockIconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: 40,
    borderRadius: RADII.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  dockIconBtnActive: {
    backgroundColor: "rgba(30, 215, 96, 0.16)",
  },
  queueBadge: {
    position: "absolute",
    top: 3,
    right: 2,
    minWidth: 16,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  queueBadgeText: {
    fontSize: 9.5,
    fontWeight: "800",
    color: "#ffffff",
  },
});
