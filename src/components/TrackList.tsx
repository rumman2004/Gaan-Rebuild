/**
 * Interactive Track List & Row Component — ported from SOURCE src/components/TrackList.tsx.
 * Enforces 58pt mobile row targets, inline Like & Overflow ContextMenu buttons, long-press Action Sheet,
 * download status glyph, explicit badge, and current-track EqBars.
 */
import React, { Fragment } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { AlertCircle, Check, Clock3, Heart, MoreHorizontal, Play } from "lucide-react-native";
import { trackMenuItems } from "../services/actions";
import { useLibrary } from "../store/library";
import { usePlayer } from "../store/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { fmtTime, shortTitle } from "../utils/format";
import { Artwork, EmptyState, EqBars, ExplicitBadge } from "./primitives";

export function DownloadBadge({ id }: { id: string }) {
  const theme = useTheme();
  const dl = useLibrary((s) => s.downloads[id]);
  if (!dl) return null;
  if (dl.status === "downloading" || dl.status === "queued" || dl.status === "finalizing") {
    return (
      <View style={styles.badgeSlot}>
        <ActivityIndicator size="small" color={theme.inkHi} />
      </View>
    );
  }
  if (dl.status === "paused") {
    return (
      <View style={styles.badgeSlot}>
        <Clock3 size={15} color={theme.inkDim} />
      </View>
    );
  }
  if (dl.status === "done") {
    return (
      <View style={styles.badgeSlot}>
        <Check size={15} color={theme.successGreen} />
      </View>
    );
  }
  return (
    <View style={styles.badgeSlot}>
      <AlertCircle size={15} color={theme.destructiveRed} />
    </View>
  );
}

function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  onPlay,
  menuFor,
  showAlbum,
}: {
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: (index: number) => void;
  menuFor: (track: Track) => MenuItem[];
  showAlbum: boolean;
}) {
  const theme = useTheme();
  const liked = useLibrary((s) => s.liked.some((t) => t.id === track.id));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const openContextMenu = useUI((s) => s.openContextMenu);
  const tint = tintHoverHandlers(track.thumb);

  const openMenu = () => openContextMenu(0, 0, menuFor(track));

  return (
    <Pressable
      onPress={() => onPlay(index)}
      onLongPress={openMenu}
      {...tint}
      accessibilityRole="button"
      accessibilityLabel={`${track.title} by ${track.artist}`}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: isCurrent ? theme.selectedTint : pressed ? theme.glassBg : "transparent",
        },
      ]}
    >
      <View style={styles.idxCol}>
        {isCurrent && isPlaying ? (
          <EqBars size={14} />
        ) : (
          <Text style={[styles.idxText, { color: isCurrent ? theme.accent : theme.inkFaint, fontWeight: isCurrent ? "700" : "500" }]}>
            {index + 1}
          </Text>
        )}
      </View>

      <Artwork src={track.thumb} size={48} radius={8} iconSize={16} />

      <View style={styles.midCol}>
        <View style={styles.titleLine}>
          {track.explicit && <ExplicitBadge />}
          <Text style={[styles.titleText, { color: isCurrent ? theme.accent : theme.inkHi }]} numberOfLines={1}>
            {shortTitle(track.title)}
          </Text>
        </View>
        <Text style={[styles.subText, { color: theme.inkDim }]} numberOfLines={1}>
          {track.artist}
          {showAlbum && track.album ? ` · ${shortTitle(track.album)}` : ""}
        </Text>
      </View>

      <DownloadBadge id={track.id} />

      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          toggleLike(track);
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={liked ? "Remove from Liked" : "Add to Liked"}
        style={styles.actionBtn}
      >
        <Heart
          size={17}
          color={liked ? theme.accent : theme.inkFaint}
          fill={liked ? theme.accent : "transparent"}
        />
      </Pressable>

      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          openMenu();
        }}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="More options"
        style={styles.actionBtn}
      >
        <MoreHorizontal size={18} color={theme.inkFaint} />
      </Pressable>

      {track.duration > 0 && (
        <Text style={[styles.durText, { color: theme.inkFaint }]}>{fmtTime(track.duration)}</Text>
      )}
    </Pressable>
  );
}

export function TrackList({
  tracks,
  onPlay,
  from,
  showAlbum = true,
  menuFor = trackMenuItems,
  emptyLabel,
  emptyTitle = "Nothing here yet",
}: {
  tracks: Track[];
  onPlay?: (index: number) => void;
  from?: string;
  showAlbum?: boolean;
  menuFor?: (track: Track) => MenuItem[];
  emptyLabel?: string;
  emptyTitle?: string;
}) {
  const theme = useTheme();
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  const playing = usePlayer((s) => s.playing);
  const playQueue = usePlayer((s) => s.playQueue);
  const play = onPlay ?? ((i: number) => playQueue(tracks, i, from));

  if (!tracks.length) {
    return <EmptyState icon={Play} title={emptyTitle} body={emptyLabel ?? "Tracks will appear here."} />;
  }

  return (
    <View style={styles.list}>
      {tracks.map((track, i) => (
        <Fragment key={`${track.id}-${i}`}>
          <TrackRow
            track={track}
            index={i}
            isCurrent={track.id === currentId}
            isPlaying={playing}
            onPlay={play}
            menuFor={menuFor}
            showAlbum={showAlbum}
          />
          {i < tracks.length - 1 && (
            <View style={[styles.divider, { backgroundColor: theme.hairlineColor }]} />
          )}
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: 8,
  },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
  },
  idxCol: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  idxText: {
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
  },
  midCol: {
    flex: 1,
    minWidth: 0,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  titleText: {
    fontSize: 15,
    fontWeight: "600",
    flexShrink: 1,
  },
  subText: {
    fontSize: 13,
    marginTop: 2,
  },
  badgeSlot: {
    paddingHorizontal: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  durText: {
    width: 38,
    textAlign: "right",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 90,
    marginRight: 10,
  },
});
