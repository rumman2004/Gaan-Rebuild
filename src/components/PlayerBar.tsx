/**
 * Persistent Sticky Miniplayer (Phone) & 3-Column PlayerBar (Tablet) — ported from SOURCE src/components/PlayerBar.tsx.
 */
import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  Check,
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Speaker,
  Users,
} from "lucide-react-native";
import { openCreateMenu } from "./CreateMenuButton";
import { useLibrary } from "../store/library";
import { shownTrack, usePlayer } from "../store/player";
import { useRoom } from "../store/room";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { shortTitle } from "../utils/format";
import { SleepTimerButton } from "./AudioModals";
import { FitText } from "./FitText";
import { RepeatIcon, ShuffleIcon } from "./ModeIcons";
import { Artwork } from "./primitives";
import { SeekBar, VolumeRow } from "./SeekBar";

export function PlayerBar({ bottomOffset = 0 }: { bottomOffset?: number }) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const theme = useTheme();

  const track = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);

  const liked = useLibrary((s) => (track ? s.liked.some((t) => t.id === track.id) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const hideVolumeBar = useSettings((s) => s.hideVolumeBar);

  const lyricsOpen = useUI((s) => s.lyricsOpen);
  const rightPanel = useUI((s) => s.rightPanel);
  const rightRailCollapsed = useUI((s) => s.rightRailCollapsed);
  const roomCode = useRoom((s) => s.view.state?.code ?? null);

  const swipe = Gesture.Pan()
    .runOnJS(true)
    .enabled(!!track && !isTablet)
    .activeOffsetX([-24, 24])
    .onEnd((e) => {
      if (e.translationX < -48) next(true);
      else if (e.translationX > 48) prev();
    });

  if (!track && !isTablet) return null;

  const progressRatio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;

  if (!isTablet && track) {
    return (
      <GestureDetector gesture={swipe}>
        <Pressable
          onPress={() => useUI.getState().openNowPlaying()}
          accessibilityRole="button"
          accessibilityLabel={`Now playing ${track.title} by ${track.artist}. Tap to expand.`}
          style={[
            styles.miniDock,
            {
              bottom: bottomOffset,
              backgroundColor: theme.playerGlassBg,
              borderColor: theme.hairlineStrongColor,
            },
          ]}
        >
          <Artwork src={track.thumb} size={44} radius={8} iconSize={16} />

          <View style={styles.miniMeta}>
            <FitText text={shortTitle(track.title)} style={[styles.miniTitle, { color: theme.inkHi }]} />
            <Text style={[styles.miniArtist, { color: theme.inkDim }]} numberOfLines={1}>
              {track.artist}
            </Text>
          </View>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              useUI.getState().openPlaylistPicker([track]);
            }}
            onLongPress={(e) => {
              e.stopPropagation();
              toggleLike(track);
            }}
            hitSlop={6}
            accessibilityLabel={liked ? "Liked track options" : "Add to playlist or like"}
            style={styles.miniAction}
          >
            {liked ? <Heart size={18} color={theme.accent} fill={theme.accent} /> : <Plus size={19} color={theme.inkDim} />}
          </Pressable>

          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              toggle();
            }}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={playing ? "Pause" : "Play"}
            style={styles.miniPlayBtn}
          >
            {buffering ? (
              <ActivityIndicator size="small" color={theme.inkHi} />
            ) : playing ? (
              <Pause size={20} color={theme.inkHi} fill={theme.inkHi} />
            ) : (
              <Play size={20} color={theme.inkHi} fill={theme.inkHi} />
            )}
          </Pressable>

          <View style={[styles.miniTrack, { backgroundColor: theme.inkGhost }]}>
            <View style={[styles.miniFill, { width: `${progressRatio * 100}%`, backgroundColor: theme.accent }]} />
          </View>
        </Pressable>
      </GestureDetector>
    );
  }

  return (
    <View style={[styles.tabletBar, { backgroundColor: theme.base, borderTopColor: theme.hairlineColor }]}>
      {/* Left: Track Info */}
      <View style={styles.tabLeft}>
        <Pressable
          onPress={() => useUI.getState().toggleNowPlaying()}
          accessibilityRole="button"
          accessibilityLabel="Open fullscreen now playing"
          style={styles.tabTrackTap}
        >
          <Artwork src={track?.thumb} size={52} radius={8} iconSize={20} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <FitText text={track ? shortTitle(track.title) : "Nothing playing"} style={[styles.miniTitle, { color: theme.inkHi }]} />
            <Text style={[styles.miniArtist, { color: theme.inkDim }]} numberOfLines={1}>
              {track ? track.artist : "Search for something to play"}
            </Text>
          </View>
        </Pressable>
        {track && (
          <Pressable
            onPress={() => toggleLike(track)}
            onLongPress={() => useUI.getState().openPlaylistPicker([track])}
            hitSlop={6}
            style={styles.tabIconBtn}
            accessibilityLabel={liked ? "Liked" : "Add to Liked"}
          >
            {liked ? <Check size={17} color={theme.accent} /> : <Plus size={17} color={theme.inkDim} />}
          </Pressable>
        )}
      </View>

      {/* Center: Transport + SeekBar */}
      <View style={styles.tabCenter}>
        <View style={styles.tabTransport}>
          <Pressable onPress={toggleShuffle} style={styles.tabIconBtn} accessibilityLabel="Shuffle">
            <ShuffleIcon on={shuffle} size={17} color={shuffle ? theme.accent : theme.inkDim} />
          </Pressable>
          <Pressable onPress={() => prev()} style={styles.tabIconBtn} accessibilityLabel="Previous">
            <SkipBack size={18} color={theme.inkHi} fill={theme.inkHi} />
          </Pressable>
          <Pressable
            onPress={toggle}
            accessibilityLabel={playing ? "Pause" : "Play"}
            style={[styles.playDisc, { backgroundColor: theme.primary }]}
          >
            {buffering ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : playing ? (
              <Pause size={18} color={theme.onPrimary} fill={theme.onPrimary} />
            ) : (
              <Play size={18} color={theme.onPrimary} fill={theme.onPrimary} style={{ marginLeft: 2 }} />
            )}
          </Pressable>
          <Pressable onPress={() => next(true)} style={styles.tabIconBtn} accessibilityLabel="Next">
            <SkipForward size={18} color={theme.inkHi} fill={theme.inkHi} />
          </Pressable>
          <Pressable onPress={cycleRepeat} style={styles.tabIconBtn} accessibilityLabel="Repeat">
            <RepeatIcon mode={repeat} size={17} color={repeat !== "off" ? theme.accent : theme.inkDim} />
          </Pressable>
        </View>
        <SeekBar />
      </View>

      {/* Right: Aux Controls */}
      <View style={styles.tabRight}>
        <SleepTimerButton />
        <Pressable
          onPress={() => useUI.getState().toggleLyrics()}
          style={styles.tabIconBtn}
          accessibilityLabel="Lyrics"
        >
          <Mic2 size={17} color={lyricsOpen ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().toggleQueue()}
          style={styles.tabIconBtn}
          accessibilityLabel="Queue"
        >
          <ListMusic size={17} color={rightPanel === "queue" && !rightRailCollapsed ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().setRightPanel(rightPanel === "room" && !rightRailCollapsed ? "details" : "room")}
          style={styles.tabIconBtn}
          accessibilityLabel="Listen together room"
        >
          <Users size={17} color={roomCode || (rightPanel === "room" && !rightRailCollapsed) ? theme.accent : theme.inkDim} />
        </Pressable>
        <Pressable
          onPress={() => useUI.getState().setOutputPickerOpen(true)}
          style={styles.tabIconBtn}
          accessibilityLabel="Audio output devices"
        >
          <Speaker size={17} color={theme.inkDim} />
        </Pressable>
        {!hideVolumeBar && (
          <View style={{ width: 120 }}>
            <VolumeRow />
          </View>
        )}
        <Pressable
          onPress={() => useUI.getState().toggleNowPlaying()}
          onLongPress={openCreateMenu}
          style={styles.tabIconBtn}
          accessibilityLabel="Expand now playing"
        >
          <Maximize2 size={17} color={theme.inkDim} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  miniDock: {
    position: "absolute",
    left: 10,
    right: 10,
    height: 60,
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 10,
    zIndex: 50,
  },
  miniMeta: {
    flex: 1,
    minWidth: 0,
  },
  miniTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  miniArtist: {
    fontSize: 12,
    marginTop: 1,
  },
  miniAction: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  miniPlayBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  miniTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 2.5,
  },
  miniFill: {
    height: "100%",
  },
  tabletBar: {
    height: 92,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  tabLeft: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  tabTrackTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tabCenter: {
    flex: 4,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  tabTransport: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  playDisc: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  tabRight: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
  },
  tabIconBtn: {
    minWidth: 38,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
