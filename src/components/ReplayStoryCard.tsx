/**
 * 9:16 Shareable Replay Story Card (Capturable via react-native-view-shot) —
 * ported faithfully from SOURCE src/lib/replayCard.ts.
 */
import React, { forwardRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import ViewShot, { type ViewShotRef } from "react-native-view-shot";
import { resolveArtworkUri } from "../utils/artwork";
import { tripletToRgb } from "../utils/palette";
import { BrandLogo, BrandWordmark } from "./BrandMark";

export interface ReplayStoryCardProps {
  periodLabel: string;
  colors: [string, string];
  sleeve?: string | null;
  label?: string | null;
  minutes: number;
  plays: number;
  activeDays: number;
  streak: number;
  songs: { title: string; artist: string; thumb: string }[];
  artists: { name: string; detail: string; thumb?: string }[];
}

export const ReplayStoryCard = forwardRef<ViewShotRef, ReplayStoryCardProps>(function ReplayStoryCard(
  { periodLabel, colors, sleeve, label, minutes, plays, activeDays, streak, songs, artists },
  ref
) {
  const [a, b] = colors;
  const labelUri = resolveArtworkUri(label, 544);
  const sleeveUri = resolveArtworkUri(sleeve ?? label, 544);
  const facts = [
    `${plays.toLocaleString()} ${plays === 1 ? "play" : "plays"}`,
    `${activeDays} ${activeDays === 1 ? "day" : "days"}`,
    ...(streak > 1 ? [`${streak}-day streak`] : []),
  ].join("  ·  ");

  return (
    <ViewShot
      ref={ref}
      options={{ format: "png", quality: 1.0, width: 1080, height: 1920 }}
      style={styles.card}
    >
      <View style={StyleSheet.absoluteFill}>
        {!!labelUri && (
          <Image
            source={{ uri: labelUri }}
            style={[StyleSheet.absoluteFill, { opacity: 0.45 }]}
            blurRadius={45}
            contentFit="cover"
          />
        )}
        <LinearGradient
          colors={[tripletToRgb(a, 0.78), tripletToRgb(b, 0.42), "#08080a"]}
          locations={[0, 0.45, 0.92]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      {/* Header */}
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <BrandLogo size={24} />
          <BrandWordmark height={20} color="#FFFFFF" />
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={styles.replayTag}>REPLAY</Text>
          <Text style={styles.periodTag}>{periodLabel}</Text>
        </View>
      </View>

      {/* Pressing: Sleeve + Vinyl Disc */}
      <View style={styles.pressing}>
        <View style={styles.vinylDisc}>
          <View style={styles.vinylInnerRing} />
          {!!labelUri && (
            <Image source={{ uri: labelUri }} style={styles.vinylLabel} contentFit="cover" />
          )}
          <View style={styles.spindle} />
        </View>
        {!!sleeveUri && (
          <View style={styles.sleeveWrap}>
            <Image source={{ uri: sleeveUri }} style={styles.sleeveImg} contentFit="cover" />
          </View>
        )}
      </View>

      {/* Minutes Hero */}
      <View style={styles.heroStats}>
        <Text style={styles.bigNum}>{minutes.toLocaleString()}</Text>
        <Text style={[styles.minLabel, { color: tripletToRgb(b, 1) }]}>MINUTES LISTENED</Text>
        <Text style={styles.facts}>{facts}</Text>
      </View>

      {/* Top 5 Columns */}
      <View style={styles.cols}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.colHead}>TOP SONGS</Text>
          {songs.slice(0, 5).map((s, i) => {
            const u = resolveArtworkUri(s.thumb, 200);
            return (
              <View key={i} style={styles.topRow}>
                <Text style={[styles.rankNum, { color: i === 0 ? "#fff" : "rgba(255,255,255,0.45)" }]}>{i + 1}</Text>
                <View style={styles.thumbSq}>
                  {!!u && <Image source={{ uri: u }} style={StyleSheet.absoluteFill} contentFit="cover" />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowMain} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>{s.artist}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.colHead}>TOP ARTISTS</Text>
          {artists.slice(0, 5).map((ar, i) => {
            const u = resolveArtworkUri(ar.thumb, 200);
            return (
              <View key={i} style={styles.topRow}>
                <Text style={[styles.rankNum, { color: i === 0 ? "#fff" : "rgba(255,255,255,0.45)" }]}>{i + 1}</Text>
                <View style={styles.thumbRound}>
                  {!!u && <Image source={{ uri: u }} style={StyleSheet.absoluteFill} contentFit="cover" />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowMain} numberOfLines={1}>{ar.name}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>{ar.detail}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>Your listening, counted by GAAN</Text>
        <BrandLogo size={16} />
      </View>
    </ViewShot>
  );
});

const styles = StyleSheet.create({
  card: {
    width: 360,
    height: 640,
    backgroundColor: "#0b0b0d",
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 22,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  replayTag: {
    fontSize: 10.5,
    fontWeight: "900",
    letterSpacing: 3,
    color: "#ffffff",
  },
  periodTag: {
    fontSize: 10,
    fontWeight: "600",
    color: "rgba(255,255,255,0.72)",
    marginTop: 1,
  },
  pressing: {
    height: 158,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
  },
  sleeveWrap: {
    width: 148,
    height: 148,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#141416",
    transform: [{ rotate: "-3deg" }],
    marginLeft: -82,
    zIndex: 2,
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 12,
    elevation: 8,
  },
  sleeveImg: {
    width: "100%",
    height: "100%",
  },
  vinylDisc: {
    width: 146,
    height: 146,
    borderRadius: 73,
    backgroundColor: "#0f0f12",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 64,
    zIndex: 1,
  },
  vinylInnerRing: {
    position: "absolute",
    top: 18,
    right: 18,
    bottom: 18,
    left: 18,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
  },
  vinylLabel: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  spindle: {
    position: "absolute",
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#08080a",
  },
  heroStats: {
    gap: 2,
  },
  bigNum: {
    fontSize: 54,
    fontWeight: "900",
    letterSpacing: -2,
    color: "#ffffff",
    lineHeight: 58,
  },
  minLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 2.5,
  },
  facts: {
    fontSize: 11.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.86)",
    marginTop: 3,
  },
  cols: {
    flexDirection: "row",
    gap: 12,
  },
  colHead: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 2,
    color: "rgba(255,255,255,0.58)",
    marginBottom: 2,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rankNum: {
    width: 11,
    fontSize: 10,
    fontWeight: "800",
  },
  thumbSq: {
    width: 24,
    height: 24,
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  thumbRound: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  rowMain: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#ffffff",
  },
  rowSub: {
    fontSize: 9,
    color: "rgba(255,255,255,0.62)",
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(255,255,255,0.14)",
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  footerText: {
    fontSize: 10,
    fontWeight: "600",
    color: "rgba(255,255,255,0.62)",
  },
});
