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
import {
  Check,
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
import { FloatingMiniPlayer } from "./layout/FloatingMiniPlayer";
import { useLibrary } from "../store/library";
import { shownTrack, usePlayer } from "../store/player";
import { useRoom } from "../store/room";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import { shortTitle } from "../utils/format";
import { SleepTimerButton } from "./AudioModals";
import { FitText } from "./FitText";
import { RepeatIcon, ShuffleIcon } from "./ModeIcons";
import { Artwork } from "./primitives";
import { SeekBar, VolumeRow } from "./SeekBar";

export function PlayerBar({ bottomOffset }: { bottomOffset?: number }) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const theme = useTheme();

  const track = usePlayer(shownTrack);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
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

  if (!isTablet) {
    return <FloatingMiniPlayer bottomOverride={bottomOffset} />;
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
  miniTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  miniArtist: {
    fontSize: 12,
    marginTop: 1,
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
