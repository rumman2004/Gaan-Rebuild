/**
 * SongRow — memoized horizontal track row supporting chart rank numbers, playing equalizer,
 * explicit badge, secondary note/duration, like button, and context menu.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { Heart, MoreHorizontal } from "lucide-react-native";
import { trackMenuItems } from "../../services/actions";
import { useLibrary } from "../../store/library";
import { usePlayer, useTrackPlayback } from "../../store/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../../theme";
import type { Track } from "../../types";
import { fmtTime, shortTitle } from "../../utils/format";
import { Artwork, EqBars, ExplicitBadge } from "../primitives";

export interface SongRowProps {
  track: Track;
  rank?: number;
  note?: string;
  showDuration?: boolean;
  showLike?: boolean;
  showMore?: boolean;
  onPress?: () => void;
  menu?: () => MenuItem[];
  style?: StyleProp<ViewStyle>;
}

export const SongRow = React.memo(function SongRow({
  track,
  rank,
  note,
  showDuration = false,
  showLike = false,
  showMore = true,
  onPress,
  menu,
  style,
}: SongRowProps) {
  const theme = useTheme();
  const playTrack = usePlayer((s) => s.playTrack);
  const state = useTrackPlayback(track.id);
  const liked = useLibrary((s) => s.isLiked(track.id));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const tint = tintHoverHandlers(track.thumb);
  const resolveMenu = menu ?? (() => trackMenuItems(track));

  const handlePress = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (onPress) onPress();
    else void playTrack(track);
  };

  const openMenu = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    useUI.getState().openContextMenu(0, 0, resolveMenu());
  };

  return (
    <Pressable
      onPress={handlePress}
      onLongPress={openMenu}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`${rank ? `${rank}. ` : ""}${track.title} by ${track.artist}`}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: state !== null ? theme.selectedTint : pressed ? theme.selectedTint : "transparent",
        },
        style,
      ]}
    >
      {typeof rank === "number" ? (
        <View style={styles.rankBox}>
          <Text style={[styles.rankText, { color: rank <= 3 ? theme.accent : theme.inkDim }]}>{rank}</Text>
        </View>
      ) : null}

      <View style={styles.artWrap}>
        <Artwork src={track.thumb} size={48} radius={RADII.sm} iconSize={18} />
        {state === "playing" ? (
          <View style={styles.eqOverlay}>
            <EqBars size={14} />
          </View>
        ) : null}
      </View>

      <View style={styles.meta}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: state !== null ? theme.accent : theme.inkHi }]} numberOfLines={1}>
            {shortTitle(track.title)}
          </Text>
          {track.explicit ? <ExplicitBadge /> : null}
        </View>
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {note ? `${track.artist} · ${note}` : track.artist}
        </Text>
      </View>

      {showDuration && track.duration > 0 ? (
        <Text style={[styles.dur, { color: theme.inkFaint }]}>{fmtTime(track.duration)}</Text>
      ) : null}

      {showLike ? (
        <Pressable
          onPress={(e) => {
            e?.stopPropagation?.();
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            toggleLike(track);
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={liked ? "Unlike" : "Like"}
          style={styles.actionBtn}
        >
          <Heart size={18} color={liked ? theme.accent : theme.inkDim} fill={liked ? theme.accent : "none"} />
        </Pressable>
      ) : null}

      {showMore ? (
        <Pressable
          onPress={(e) => {
            e?.stopPropagation?.();
            openMenu();
          }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Options for ${track.title}`}
          style={styles.actionBtn}
        >
          <MoreHorizontal size={18} color={theme.inkDim} />
        </Pressable>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 60,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  rankBox: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: {
    fontSize: 15,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  artWrap: {
    position: "relative",
  },
  eqOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: RADII.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  meta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  title: {
    fontSize: 14.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  sub: {
    fontSize: 12.5,
  },
  dur: {
    fontSize: 12,
    fontVariant: ["tabular-nums"],
    marginRight: 2,
  },
  actionBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
