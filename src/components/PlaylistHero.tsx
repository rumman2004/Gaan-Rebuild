/**
 * Playlist Hero Header — ported from SOURCE src/components/PlaylistHero.tsx.
 */
import React, { type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ListMusic } from "lucide-react-native";
import { useTheme } from "../theme";
import { resolveArtworkUri } from "../utils/artwork";
import { PAGE_TITLE_FONT_SIZES, titleStep } from "../utils/format";

export function PlaylistHero({
  thumb,
  title,
  credit,
  meta,
  children,
}: {
  thumb?: string | null;
  title: string;
  credit?: string;
  meta?: string;
  children: ReactNode;
}) {
  const theme = useTheme();
  const uri = resolveArtworkUri(thumb, 1088);
  const titleFontSize = PAGE_TITLE_FONT_SIZES[titleStep(title)];

  return (
    <View style={[styles.host, { backgroundColor: theme.surface }]}>
      <View style={StyleSheet.absoluteFill}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.fallback, { backgroundColor: theme.elevated }]}>
            <ListMusic size={48} color={theme.inkGhost} />
          </View>
        )}
        <LinearGradient
          colors={["rgba(13,13,15,0.18)", "rgba(13,13,15,0.52)", theme.surface]}
          locations={[0, 0.56, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View style={styles.body}>
        <Text style={[styles.title, { fontSize: titleFontSize }]} numberOfLines={3}>
          {title}
        </Text>
        {!!credit && (
          <Text style={[styles.credit, { color: theme.accent }]} numberOfLines={1}>
            {credit}
          </Text>
        )}
        {!!meta && (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        )}
        <View style={styles.actions}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "relative",
    overflow: "hidden",
    minHeight: 280,
    justifyContent: "flex-end",
  },
  fallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 150,
    paddingBottom: 20,
    alignItems: "center",
  },
  title: {
    fontWeight: "900",
    letterSpacing: -0.7,
    color: "#ffffff",
    textAlign: "center",
  },
  credit: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
  },
  meta: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "rgba(255,255,255,0.72)",
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    marginTop: 16,
  },
});
