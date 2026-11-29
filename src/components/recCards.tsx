/**
 * Personalized Recommendation Cards — ported from SOURCE src/components/recCards.tsx.
 * Includes MixCard, RadioCard, SideCard (record label + cover grid), TrackColumns (4-row columns), and EyebrowHeader.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { EyeOff, Radio } from "lucide-react-native";
import { trackMenuItems } from "../services/actions";
import { playSource } from "../services/recs/playback";
import { pastelFor, type HomeSection } from "../services/recs/sections";
import { useHomeEngagement } from "../store/homeEngagement";
import { usePlayer, useTrackPlayback } from "../store/player";
import { tintHoverHandlers, useUI, type MenuItem } from "../store/ui";
import { TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { Track } from "../types";
import { shortTitle } from "../utils/format";
import { FitText } from "./FitText";
import { Artwork, EqBars, PlayOverlay } from "./primitives";

type MixItem = Extract<HomeSection["items"][number], { style: "mix" }>;
type RadioItem = Extract<HomeSection["items"][number], { style: "radio" }>;
type SideItem = Extract<HomeSection["items"][number], { style: "side" }>;
type TrackItem = Extract<HomeSection["items"][number], { style: "track" }>;

export function homeTrackMenu(track: Track): MenuItem[] {
  return [
    ...trackMenuItems(track),
    {
      label: "Not interested",
      icon: EyeOff,
      separatorBefore: true,
      action: () => {
        useHomeEngagement.getState().notInterested(track);
        useUI.getState().toast(`Hidden from Home: ${shortTitle(track.title)}`);
      },
    },
  ];
}

export function SideCard({ item, size = 152 }: { item: SideItem; size?: number }) {
  const theme = useTheme();
  const [c1, c2] = pastelFor(item.id);
  const play = () => void playSource(item.source);
  const covers = item.thumbs.length >= 4 ? item.thumbs.slice(0, 4) : item.thumbs.slice(0, 1);

  return (
    <Pressable
      onPress={play}
      {...tintHoverHandlers(item.thumbs[0] ?? null)}
      accessibilityRole="button"
      accessibilityLabel={`Play Side ${item.letter}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={[styles.sideGrid, { width: size, height: size, backgroundColor: theme.elevated }]}>
        {covers.length === 4 ? (
          <View style={styles.grid4}>
            {covers.map((src, i) => (
              <Artwork key={`${src}-${i}`} src={src} size={size / 2} radius={0} iconSize={16} />
            ))}
          </View>
        ) : (
          <Artwork src={covers[0]} size={size} radius={12} iconSize={26} />
        )}
        <LinearGradient colors={[c1, c2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.sideDisc}>
          <Text style={styles.sideLetter}>{item.letter}</Text>
        </LinearGradient>
        <View style={styles.playPin}>
          <PlayOverlay onPress={play} title={`Play Side ${item.letter}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <Text style={[styles.title, { color: theme.inkHi }]} numberOfLines={1}>
          Side {item.letter}
        </Text>
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {item.caption}
        </Text>
        <Text style={{ fontSize: 11.5, color: theme.inkFaint }} numberOfLines={1}>
          {item.count} songs{item.fresh ? ` · ${item.fresh} new` : ""}
        </Text>
      </View>
    </Pressable>
  );
}

function ListRow({ track, note, onPlay }: { track: Track; note?: string; onPlay: () => void }) {
  const theme = useTheme();
  const state = useTrackPlayback(track.id);

  return (
    <Pressable
      onPress={onPlay}
      onLongPress={() => useUI.getState().openContextMenu(0, 0, homeTrackMenu(track))}
      {...tintHoverHandlers(track.thumb)}
      accessibilityRole="button"
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: pressed ? theme.selectedTint : "transparent" },
      ]}
    >
      <View style={{ position: "relative" }}>
        <Artwork src={track.thumb} size={46} radius={8} iconSize={16} />
        {state === "playing" && (
          <View style={styles.eqOverlay}>
            <EqBars size={14} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: state ? theme.accent : theme.inkHi }} numberOfLines={1}>
          {shortTitle(track.title)}
        </Text>
        <Text style={{ fontSize: 12.5, color: theme.inkDim, marginTop: 1 }} numberOfLines={1}>
          {track.artist}
        </Text>
      </View>
      {!!note && <Text style={{ fontSize: 11.5, color: theme.inkFaint }}>{note}</Text>}
    </Pressable>
  );
}

export function TrackColumns({ items }: { items: TrackItem[] }) {
  const playQueue = usePlayer((s) => s.playQueue);
  const tracks = items.map((i) => i.track);
  const columns: TrackItem[][] = [];
  for (let i = 0; i < items.length; i += 4) {
    columns.push(items.slice(i, i + 4));
  }

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 16 }}>
      {columns.map((col, colIdx) => (
        <View key={colIdx} style={{ width: 296, gap: 4 }}>
          {col.map((item, idx) => (
            <ListRow
              key={`${item.track.id}-${idx}`}
              track={item.track}
              note={item.note}
              onPlay={() => playQueue(tracks, colIdx * 4 + idx)}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

export function MixCard({ item, size = 152 }: { item: MixItem; size?: number }) {
  const theme = useTheme();
  const [c1, c2] = pastelFor(item.id);
  const play = () => void playSource(item.source);

  return (
    <Pressable
      onPress={play}
      {...tintHoverHandlers(item.thumb ?? null)}
      accessibilityRole="button"
      accessibilityLabel={`Play ${item.name}`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <View style={styles.artWrap}>
        <Artwork src={item.thumb ?? undefined} size={size} radius={12} iconSize={26} />
        <LinearGradient colors={[c1, c2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.mixBand}>
          <FitText text={item.name} style={styles.mixBandText} />
        </LinearGradient>
        <View style={styles.playPin}>
          <PlayOverlay onPress={play} title={`Play ${item.name}`} />
        </View>
      </View>
      <View style={styles.meta}>
        <FitText lines={2} text={item.name} style={[styles.title, { color: theme.inkHi }]} />
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={1}>
          {item.caption}
        </Text>
      </View>
    </Pressable>
  );
}

export function RadioCard({ item, size = 152 }: { item: RadioItem; size?: number }) {
  const theme = useTheme();
  const [c1, c2] = pastelFor(item.id);
  const play = () => void playSource(item.source);

  return (
    <Pressable
      onPress={play}
      {...tintHoverHandlers(item.thumb ?? null)}
      accessibilityRole="button"
      accessibilityLabel={`Play the ${item.name} radio`}
      style={({ pressed }) => [styles.card, { width: size, opacity: pressed ? 0.8 : 1 }]}
    >
      <LinearGradient
        colors={[c1, c2]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[styles.radioTile, { width: size, height: size }]}
      >
        <View style={styles.radioTop}>
          <Radio size={15} color="rgba(0,0,0,0.68)" />
          <Text style={styles.radioBadge}>RADIO</Text>
        </View>
        <View style={styles.radioSeal}>
          <Artwork src={item.thumb ?? undefined} size={Math.round(size * 0.56)} radius={size} iconSize={26} />
        </View>
        <Text style={styles.radioName} numberOfLines={1}>
          {item.name}
        </Text>
      </LinearGradient>
      <View style={styles.meta}>
        <Text style={[styles.sub, { color: theme.inkDim }]} numberOfLines={2}>
          {item.caption}
        </Text>
      </View>
    </Pressable>
  );
}

export function EyebrowHeader({
  eyebrow,
  onOpen,
}: {
  eyebrow: NonNullable<HomeSection["eyebrow"]>;
  onOpen: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.eyebrowRow}>
      <Pressable onPress={onOpen} style={styles.eyebrowLeft} accessibilityRole="button">
        <Artwork src={eyebrow.thumb ?? undefined} size={46} radius={23} iconSize={18} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 12.5, color: theme.inkFaint }} numberOfLines={1}>
            {eyebrow.label}
          </Text>
          <Text style={{ fontSize: 21, fontWeight: "800", letterSpacing: -0.4, color: theme.inkHi }} numberOfLines={1}>
            {eyebrow.name}
          </Text>
        </View>
      </Pressable>
      <Pressable onPress={onOpen} hitSlop={10} style={styles.showAllBtn}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.inkFaint }}>Show all</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexShrink: 0,
  },
  artWrap: {
    position: "relative",
    overflow: "hidden",
    borderRadius: 12,
  },
  playPin: {
    position: "absolute",
    right: 8,
    bottom: 8,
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
  sideGrid: {
    borderRadius: 12,
    overflow: "hidden",
    position: "relative",
  },
  grid4: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  sideDisc: {
    position: "absolute",
    right: 8,
    top: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "rgba(0,0,0,0.28)",
  },
  sideLetter: {
    fontSize: 16,
    fontWeight: "900",
    color: "rgba(0,0,0,0.82)",
  },
  mixBand: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: "13%",
    height: "22%",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  mixBandText: {
    fontSize: 13.5,
    fontWeight: "800",
    color: "rgba(0,0,0,0.84)",
  },
  radioTile: {
    borderRadius: 12,
    padding: 12,
    justifyContent: "space-between",
  },
  radioTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  radioBadge: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.6,
    color: "rgba(0,0,0,0.72)",
  },
  radioSeal: {
    alignSelf: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  radioName: {
    fontSize: 14.5,
    fontWeight: "800",
    color: "rgba(0,0,0,0.84)",
  },
  listRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  eqOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 12,
    gap: 10,
  },
  eyebrowLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  showAllBtn: {
    minHeight: TOUCH_TARGET_MIN,
    justifyContent: "center",
  },
});
