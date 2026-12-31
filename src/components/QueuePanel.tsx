/**
 * Play Queue & Recently Played Sheet/Panel — lightweight virtualized FlatList implementation.
 * Features rounded pop-up QueueSheetModal with swipe-down handle, Smart Shuffle, +AI Recs,
 * AutoPlay toggle, reorder up/down controls, remove/clear, and Recently Played tab.
 */
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  type GestureResponderHandlers,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowDown, ArrowUp, Heart, Sparkles, Trash2, X } from "lucide-react-native";
import { confirmClearHistory, historyMenuItems, trackMenuItems } from "../services/actions";
import { addAISuggestionsToQueue, applySmartShuffle } from "../services/aiRecs";
import { useAutoplayInfo } from "../services/autoplay";
import { useLibrary } from "../store/library";
import { autoplayTail, usePlayer } from "../store/player";
import { useRoom } from "../store/room";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { fmtTime, shortTitle } from "../utils/format";
import { Artwork, Btn, EqBars, Switch } from "./primitives";

const QueueTrackRow = memo(function QueueTrackRow({
  track,
  isCurrent,
  isPlaying,
  liked,
  onPlay,
  onToggleLike,
  onMoveUp,
  onMoveDown,
  onRemove,
  onMenu,
}: {
  track: Track;
  isCurrent?: boolean;
  isPlaying?: boolean;
  liked?: boolean;
  onPlay: () => void;
  onToggleLike?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove?: () => void;
  onMenu: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPlay}
      onLongPress={onMenu}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: isCurrent
            ? theme.selectedTint
            : pressed
            ? theme.panel
            : "transparent",
          borderColor: isCurrent ? theme.hairlineColor : "transparent",
        },
      ]}
    >
      <Artwork src={track.thumb} size={44} radius={10} iconSize={16} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={{ fontSize: 14, fontWeight: "700", color: isCurrent ? theme.accent : theme.inkHi }}
          numberOfLines={1}
        >
          {shortTitle(track.title)}
        </Text>
        <Text style={{ fontSize: 12, color: theme.inkDim, marginTop: 1 }} numberOfLines={1}>
          {track.artist}
          {track.duration > 0 ? ` · ${fmtTime(track.duration)}` : ""}
        </Text>
      </View>

      {isCurrent && isPlaying && <EqBars size={14} />}

      {onToggleLike && (
        <Pressable onPress={onToggleLike} hitSlop={6} style={styles.iconBtn} accessibilityLabel="Toggle like">
          <Heart
            size={16}
            color={liked ? theme.accent : theme.inkFaint}
            fill={liked ? theme.accent : "transparent"}
          />
        </Pressable>
      )}
      {onMoveUp && (
        <Pressable onPress={onMoveUp} hitSlop={6} style={styles.iconBtn} accessibilityLabel="Move up in queue">
          <ArrowUp size={15} color={theme.inkDim} />
        </Pressable>
      )}
      {onMoveDown && (
        <Pressable onPress={onMoveDown} hitSlop={6} style={styles.iconBtn} accessibilityLabel="Move down in queue">
          <ArrowDown size={15} color={theme.inkDim} />
        </Pressable>
      )}
      {onRemove && (
        <Pressable onPress={onRemove} hitSlop={6} style={styles.iconBtn} accessibilityLabel="Remove">
          <X size={16} color={theme.inkFaint} />
        </Pressable>
      )}
    </Pressable>
  );
});

type QueueListItem =
  | { key: string; kind: "now-playing"; track: Track }
  | { key: string; kind: "controls" }
  | { key: string; kind: "empty-queue" }
  | { key: string; kind: "own"; track: Track; qIdx: number; canUp: boolean; canDown: boolean }
  | { key: string; kind: "autoplay-header"; label: string }
  | { key: string; kind: "suggestion"; track: Track; qIdx: number }
  | { key: string; kind: "recent-clear" }
  | { key: string; kind: "recent-empty" }
  | { key: string; kind: "recent"; track: Track };

export function QueuePanel({
  onClose,
  headerPanHandlers,
}: {
  onClose?: () => void;
  headerPanHandlers?: GestureResponderHandlers;
}) {
  const theme = useTheme();
  const [tab, setTab] = useState<"queue" | "recent">("queue");
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const playing = usePlayer((s) => s.playing);
  const jumpTo = usePlayer((s) => s.jumpTo);
  const moveUpcoming = usePlayer((s) => s.moveUpcoming);
  const removeAt = usePlayer((s) => s.removeAt);
  const clearUpcoming = usePlayer((s) => s.clearUpcoming);
  const playTrack = usePlayer((s) => s.playTrack);
  const tail = usePlayer(autoplayTail);

  const history = useLibrary((s) => s.history);
  const liked = useLibrary((s) => s.liked);
  const toggleLike = useLibrary((s) => s.toggleLike);
  const autoplay = useSettings((s) => s.autoplay);
  const setAutoplay = useSettings((s) => s.setAutoplay);
  const inRoom = useRoom((s) => s.view.state !== null);
  const { seedTitle, loading } = useAutoplayInfo();

  const likedIds = useMemo(() => new Set(liked.map((l) => l.id)), [liked]);

  const current = queue[index] ?? null;
  const suggestionsAt = queue.length - tail;
  const own = useMemo(() => queue.slice(index + 1, suggestionsAt), [queue, index, suggestionsAt]);
  const suggestions = useMemo(() => queue.slice(suggestionsAt), [queue, suggestionsAt]);
  const upcomingCount = Math.max(0, queue.length - index - 1);

  const listData = useMemo<QueueListItem[]>(() => {
    if (tab === "queue") {
      const items: QueueListItem[] = [];
      if (current) items.push({ key: `np-${current.id}`, kind: "now-playing", track: current });
      items.push({ key: "controls", kind: "controls" });
      if (own.length === 0 && suggestions.length === 0) {
        items.push({ key: "empty-queue", kind: "empty-queue" });
      }
      own.forEach((t, i) => {
        const qIdx = index + 1 + i;
        items.push({
          key: `own-${t.id}-${qIdx}`,
          kind: "own",
          track: t,
          qIdx,
          canUp: i > 0,
          canDown: i < own.length - 1,
        });
      });
      if (suggestions.length > 0) {
        const label = loading
          ? "FINDING MORE…"
          : seedTitle
          ? `AUTOPLAY · BASED ON ${shortTitle(seedTitle).toUpperCase()}`
          : "AUTOPLAY";
        items.push({ key: "ap-header", kind: "autoplay-header", label });
        suggestions.forEach((t, i) => {
          const qIdx = suggestionsAt + i;
          items.push({ key: `ap-${t.id}-${qIdx}`, kind: "suggestion", track: t, qIdx });
        });
      }
      return items;
    }

    if (history.length === 0) {
      return [{ key: "recent-empty", kind: "recent-empty" }];
    }
    const items: QueueListItem[] = [{ key: "recent-clear", kind: "recent-clear" }];
    history.slice(0, 50).forEach((t, i) => {
      items.push({ key: `rec-${t.id}-${i}`, kind: "recent", track: t });
    });
    return items;
  }, [tab, current, own, suggestions, index, suggestionsAt, loading, seedTitle, history]);

  const renderItem = useCallback(
    ({ item }: { item: QueueListItem }) => {
      switch (item.kind) {
        case "now-playing":
          return (
            <View style={[styles.sectionCard, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
              <Text style={[styles.microLabel, { color: theme.inkFaint }]}>NOW PLAYING</Text>
              <QueueTrackRow
                track={item.track}
                isCurrent
                isPlaying={playing}
                liked={likedIds.has(item.track.id)}
                onPlay={() => usePlayer.getState().toggle()}
                onToggleLike={() => toggleLike(item.track)}
                onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(item.track))}
              />
            </View>
          );
        case "controls":
          return (
            <View style={{ marginBottom: 8 }}>
              <View style={styles.actionHeader}>
                <Text style={[styles.microLabel, { color: theme.inkFaint }]}>NEXT IN QUEUE</Text>
                <View style={styles.actionBtnRow}>
                  {own.length > 1 && (
                    <Pressable onPress={() => void applySmartShuffle()} style={[styles.miniBtn, { backgroundColor: theme.panel }]}>
                      <Sparkles size={13} color={theme.accent} />
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkHi }}>Smart Shuffle</Text>
                    </Pressable>
                  )}
                  {current && (
                    <Pressable onPress={() => void addAISuggestionsToQueue(5)} style={[styles.miniBtn, { backgroundColor: theme.panel }]}>
                      <Sparkles size={13} color={theme.accent} />
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkHi }}>+AI Recs</Text>
                    </Pressable>
                  )}
                  {own.length > 0 && (
                    <Pressable onPress={clearUpcoming} style={[styles.miniBtn, { backgroundColor: theme.panel }]}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkDim }}>Clear</Text>
                    </Pressable>
                  )}
                </View>
              </View>
              {!inRoom && (
                <View style={[styles.autoRow, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}>
                  <Text style={{ fontSize: 13.5, fontWeight: "600", color: theme.inkHi }}>AutoPlay similar songs</Text>
                  <Switch checked={autoplay} onChange={setAutoplay} label="AutoPlay" />
                </View>
              )}
            </View>
          );
        case "empty-queue":
          return (
            <View style={styles.emptyWrap}>
              <Text style={{ fontSize: 13.5, color: theme.inkFaint }}>Your queue is empty.</Text>
              {current && (
                <Btn variant="glass" size="sm" icon={Sparkles} onPress={() => void addAISuggestionsToQueue(5)}>
                  Add AI Recommendations
                </Btn>
              )}
            </View>
          );
        case "own":
          return (
            <QueueTrackRow
              track={item.track}
              onPlay={() => jumpTo(item.qIdx)}
              onMoveUp={item.canUp ? () => moveUpcoming(item.qIdx, item.qIdx - 1) : undefined}
              onMoveDown={item.canDown ? () => moveUpcoming(item.qIdx, item.qIdx + 1) : undefined}
              onRemove={() => removeAt(item.qIdx)}
              onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(item.track))}
            />
          );
        case "autoplay-header":
          return (
            <View style={{ marginTop: 14 }}>
              <Text style={[styles.microLabel, { color: theme.inkFaint }]}>{item.label}</Text>
            </View>
          );
        case "suggestion":
          return (
            <QueueTrackRow
              track={item.track}
              liked={likedIds.has(item.track.id)}
              onPlay={() => jumpTo(item.qIdx)}
              onToggleLike={() => toggleLike(item.track)}
              onRemove={() => removeAt(item.qIdx)}
              onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(item.track))}
            />
          );
        case "recent-clear":
          return (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <Pressable
                onPress={() => {
                  onClose?.();
                  useUI.getState().navigate({ name: "history" });
                }}
                hitSlop={8}
                style={styles.clearBtn}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.accent }}>Open full History</Text>
              </Pressable>
              <Pressable onPress={confirmClearHistory} hitSlop={8} style={styles.clearBtn}>
                <Trash2 size={14} color={theme.inkDim} />
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.inkDim }}>Clear history</Text>
              </Pressable>
            </View>
          );
        case "recent-empty":
          return (
            <Text style={{ paddingVertical: 28, textAlign: "center", fontSize: 13.5, color: theme.inkFaint }}>
              Nothing here yet — tracks you play land in Recently played.
            </Text>
          );
        case "recent":
          return (
            <QueueTrackRow
              track={item.track}
              onPlay={() => playTrack(item.track)}
              onRemove={() => useLibrary.getState().removeFromHistory(item.track.id)}
              onMenu={() => useUI.getState().openContextMenu(0, 0, historyMenuItems(item.track))}
            />
          );
      }
    },
    [
      theme,
      playing,
      likedIds,
      toggleLike,
      own.length,
      current,
      clearUpcoming,
      inRoom,
      autoplay,
      setAutoplay,
      jumpTo,
      moveUpcoming,
      removeAt,
      playTrack,
    ]
  );

  const headerBar = (
    <View style={[styles.headerBar, { borderBottomColor: theme.hairlineColor }]} {...(headerPanHandlers ?? {})}>
      <View style={styles.tabRow}>
        {(["queue", "recent"] as const).map((k) => {
          const active = tab === k;
          return (
            <Pressable
              key={k}
              onPress={() => setTab(k)}
              style={[
                styles.tabPill,
                {
                  backgroundColor: active ? theme.primary : theme.panel,
                  borderColor: active ? theme.primary : theme.hairlineColor,
                },
              ]}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: active ? theme.onPrimary : theme.inkDim }}>
                {k === "queue"
                  ? upcomingCount > 0
                    ? `Queue · ${upcomingCount}`
                    : "Queue"
                  : "Recently played"}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {onClose && (
        <Pressable
          onPress={onClose}
          hitSlop={8}
          style={[styles.closeBtn, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
          accessibilityLabel="Close queue"
        >
          <X size={16} color={theme.inkHi} />
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      {headerBar}

      <FlatList
        data={listData}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews
      />
    </View>
  );
}

export function QueueSheetModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const wasVisibleRef = useRef(false);

  if (visible && !wasVisibleRef.current) {
    closingRef.current = false;
    dragY.setValue(0);
  }
  wasVisibleRef.current = visible;

  const dismissSheet = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    Animated.timing(dragY, {
      toValue: Math.max(height, 640),
      duration: 160,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        onClose();
      } else {
        closingRef.current = false;
      }
    });
  }, [dragY, height, onClose]);

  const dismissSheetRef = useRef(dismissSheet);
  dismissSheetRef.current = dismissSheet;

  const sheetPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gs) => gs.dy > 10 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.3,
      onMoveShouldSetPanResponderCapture: (_, gs) => gs.dy > 14 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.5,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > 0) dragY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 100 || gs.vy > 0.65) {
          dismissSheetRef.current();
        } else {
          Animated.spring(dragY, {
            toValue: 0,
            damping: 20,
            stiffness: 260,
            useNativeDriver: true,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(dragY, {
          toValue: 0,
          damping: 20,
          stiffness: 260,
          useNativeDriver: true,
        }).start();
      },
    })
  ).current;

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismissSheet}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismissSheet} accessibilityLabel="Dismiss queue" />
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderColor: theme.hairlineStrongColor,
              paddingBottom: Math.max(12, insets.bottom),
              transform: [{ translateY: dragY }],
            },
          ]}
        >
          <View style={styles.handleWrap} {...sheetPan.panHandlers}>
            <View style={[styles.handle, { backgroundColor: theme.inkGhost }]} />
          </View>
          <QueuePanel onClose={dismissSheet} headerPanHandlers={sheetPan.panHandlers} />
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  sheet: {
    height: "82%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 4,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },
  headerBar: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabRow: {
    flexDirection: "row",
    gap: 8,
  },
  tabPill: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: "center",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
  },
  sectionCard: {
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    marginBottom: 14,
  },
  microLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.0,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  actionHeader: {
    marginBottom: 8,
    gap: 8,
  },
  actionBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  miniBtn: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  autoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  emptyWrap: {
    paddingVertical: 28,
    alignItems: "center",
    gap: 12,
  },
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    minWidth: 36,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  clearBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 8,
  },
});
