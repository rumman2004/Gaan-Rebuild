/**
 * SongCard — memoized square track card with cached cover art, active playing indicator,
 * quick-play button, long-press context menu, and haptic feedback.
 */
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { trackMenuItems } from "../../services/actions";
import { usePlayer, useTrackPlayback } from "../../store/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../../theme";
import type { Track } from "../../types";
import { shortTitle } from "../../utils/format";
import { FitText } from "../FitText";
import { Artwork, EqBars, PlayOverlay } from "../primitives";

export interface SongCardProps {
  track: Track;
  menu?: () => MenuItem[];
  size?: number;
  onPress?: () => void;
}

export const SongCard = React.memo(function SongCard({ track, menu, size = 152, onPress }: SongCardProps) {
  const theme = useTheme();
  const playTrack = usePlayer((s) => s.playTrack);
  const playback = useTrackPlayback(track.id);
  const tint = tintHoverHandlers(track.thumb);
  const resolveMenu = menu ?? (() => trackMenuItems(track));

  const handlePlay = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (onPress) onPress();
    else void playTrack(track);
  };

  return (
    <Pressable
      onPress={handlePlay}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        useUI.getState().openContextMenu(0, 0, resolveMenu());
      }}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.82 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={track.thumb} size={size} radius={RADII.md} iconSize={28} />
        {playback === "playing" ? (
          <View style={[styles.eqBadge, { backgroundColor: theme.glassStrongBg, borderColor: theme.hairlineColor }]}>
            <EqBars size={13} />
          </View>
        ) : null}
        <View style={styles.playPin}>
          <PlayOverlay onPress={handlePlay} title={`Play ${track.title}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText
          lines={2}
          text={shortTitle(track.title)}
          full={track.title}
          style={[styles.title, { color: playback !== null ? theme.accent : theme.inkHi }]}
        />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {track.artist}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexShrink: 0,
  },
  artWrap: {
    position: "relative",
  },
  eqBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
  },
  meta: {
    marginTop: 8,
    gap: 2,
  },
  title: {
    fontSize: 14.5,
    fontWeight: "700",
    lineHeight: 19,
  },
  sub: {
    fontSize: 12.5,
  },
});
