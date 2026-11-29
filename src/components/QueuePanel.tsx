/**
 * Play Queue & Recently Played Sheet/Panel — ported from SOURCE QueuePanel in RightRail.tsx.
 * Features Smart Shuffle, +AI Recs, AutoPlay toggle, reorder up/down controls, remove/clear,
 * and Recently Played tab.
 */
import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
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

function QueueTrackRow({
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
        { backgroundColor: isCurrent ? theme.selectedTint : pressed ? theme.glassBg : "transparent" },
      ]}
    >
      <Artwork src={track.thumb} size={44} radius={8} iconSize={16} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: isCurrent ? theme.accent : theme.inkHi }} numberOfLines={1}>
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
}

export function QueuePanel({ onClose }: { onClose?: () => void }) {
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
  const own = queue.slice(index + 1, suggestionsAt);
  const suggestions = queue.slice(suggestionsAt);

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.headerBar, { borderBottomColor: theme.hairlineColor }]}>
        <View style={styles.tabRow}>
          {(["queue", "recent"] as const).map((k) => {
            const active = tab === k;
            return (
              <Pressable
                key={k}
                onPress={() => setTab(k)}
                style={[styles.tabPill, { backgroundColor: active ? theme.elevated : "transparent" }]}
              >
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: active ? theme.inkHi : theme.inkFaint }}>
                  {k === "queue" ? "Queue" : "Recently played"}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {onClose && (
          <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn} accessibilityLabel="Close queue">
            <X size={20} color={theme.inkDim} />
          </Pressable>
        )}
      </View>

      {tab === "queue" ? (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {current && (
            <View style={{ marginBottom: 14 }}>
              <Text style={[styles.microLabel, { color: theme.inkFaint }]}>NOW PLAYING</Text>
              <QueueTrackRow
                track={current}
                isCurrent
                isPlaying={playing}
                liked={likedIds.has(current.id)}
                onPlay={() => usePlayer.getState().toggle()}
                onToggleLike={() => toggleLike(current)}
                onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(current))}
              />
            </View>
          )}

          <View style={styles.actionHeader}>
            <Text style={[styles.microLabel, { color: theme.inkFaint }]}>NEXT IN QUEUE</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {own.length > 1 && (
                <Pressable onPress={() => void applySmartShuffle()} style={[styles.miniBtn, { backgroundColor: theme.elevated }]}>
                  <Sparkles size={13} color={theme.accent} />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkHi }}>Smart Shuffle</Text>
                </Pressable>
              )}
              {current && (
                <Pressable onPress={() => void addAISuggestionsToQueue(5)} style={[styles.miniBtn, { backgroundColor: theme.elevated }]}>
                  <Sparkles size={13} color={theme.accent} />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkHi }}>+AI Recs</Text>
                </Pressable>
              )}
              {own.length > 0 && (
                <Pressable onPress={clearUpcoming} style={[styles.miniBtn, { backgroundColor: theme.elevated }]}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.inkDim }}>Clear</Text>
                </Pressable>
              )}
            </View>
          </View>

          {!inRoom && (
            <View style={[styles.autoRow, { borderColor: theme.hairlineColor }]}>
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: theme.inkHi }}>AutoPlay similar songs</Text>
              <Switch checked={autoplay} onChange={setAutoplay} label="AutoPlay" />
            </View>
          )}

          {own.length === 0 && suggestions.length === 0 && (
            <View style={{ paddingVertical: 28, alignItems: "center", gap: 12 }}>
              <Text style={{ fontSize: 13.5, color: theme.inkFaint }}>Your queue is empty.</Text>
              {current && (
                <Btn variant="glass" size="sm" icon={Sparkles} onPress={() => void addAISuggestionsToQueue(5)}>
                  Add AI Recommendations
                </Btn>
              )}
            </View>
          )}

          {own.map((t, i) => {
            const qIdx = index + 1 + i;
            return (
              <QueueTrackRow
                key={`${t.id}-${qIdx}`}
                track={t}
                onPlay={() => jumpTo(qIdx)}
                onMoveUp={i > 0 ? () => moveUpcoming(qIdx, qIdx - 1) : undefined}
                onMoveDown={i < own.length - 1 ? () => moveUpcoming(qIdx, qIdx + 1) : undefined}
                onRemove={() => removeAt(qIdx)}
                onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(t))}
              />
            );
          })}

          {suggestions.length > 0 && (
            <View style={{ marginTop: 14 }}>
              <Text style={[styles.microLabel, { color: theme.inkFaint }]}>
                {loading ? "FINDING MORE…" : seedTitle ? `AUTOPLAY · BASED ON ${shortTitle(seedTitle).toUpperCase()}` : "AUTOPLAY"}
              </Text>
              {suggestions.map((t, i) => {
                const qIdx = suggestionsAt + i;
                return (
                  <QueueTrackRow
                    key={`ap-${t.id}-${qIdx}`}
                    track={t}
                    liked={likedIds.has(t.id)}
                    onPlay={() => jumpTo(qIdx)}
                    onToggleLike={() => toggleLike(t)}
                    onRemove={() => removeAt(qIdx)}
                    onMenu={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(t))}
                  />
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {history.length === 0 ? (
            <Text style={{ paddingVertical: 28, textAlign: "center", fontSize: 13.5, color: theme.inkFaint }}>
              Nothing here yet — tracks you play land in Recently played.
            </Text>
          ) : (
            <>
              <View style={{ alignItems: "flex-end", marginBottom: 8 }}>
                <Pressable onPress={confirmClearHistory} hitSlop={8} style={styles.clearBtn}>
                  <Trash2 size={14} color={theme.inkDim} />
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.inkDim }}>Clear history</Text>
                </Pressable>
              </View>
              {history.slice(0, 50).map((t, i) => (
                <QueueTrackRow
                  key={`${t.id}-${i}`}
                  track={t}
                  onPlay={() => playTrack(t)}
                  onRemove={() => useLibrary.getState().removeFromHistory(t.id)}
                  onMenu={() => useUI.getState().openContextMenu(0, 0, historyMenuItems(t))}
                />
              ))}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

export function QueueSheetModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: theme.panel,
              borderColor: theme.hairlineColor,
              paddingBottom: Math.max(12, insets.bottom),
            },
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          <QueuePanel onClose={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  sheet: {
    height: "82%",
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  headerBar: {
    height: 54,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabRow: {
    flexDirection: "row",
    gap: 6,
  },
  tabPill: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: RADII.pill,
    justifyContent: "center",
  },
  closeBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 36,
  },
  microLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.1,
    marginBottom: 6,
    paddingHorizontal: 4,
  },
  actionHeader: {
    marginBottom: 8,
    gap: 8,
  },
  miniBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  autoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  iconBtn: {
    minWidth: 36,
    minHeight: 44,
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
