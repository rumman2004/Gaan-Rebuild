import React from "react";
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AlertCircle, Download, X } from "lucide-react-native";
import { useTheme } from "../theme";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { openLatestRelease, useUpdater } from "../services/updater";

function formatBytes(n: number): string {
  if (!n) return "Size unavailable";
  return `${(n / 1024 / 1024).toFixed(n > 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

function MarkdownNotes({ body, ink, muted, link }: { body: string; ink: string; muted: string; link: string }) {
  return <View style={{ gap: 7 }}>{body.split(/\r?\n/).map((line, index) => {
    const clean = line.trim();
    if (!clean) return <View key={index} style={{ height: 2 }} />;
    const heading = /^(#{1,3})\s+(.+)$/.exec(clean);
    const bullet = /^[-*+]\s+(.+)$/.exec(clean);
    const content = heading?.[2] ?? bullet?.[1] ?? clean;
    const pieces = content.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\))/g);
    return <View key={index} style={{ flexDirection: "row", gap: 7 }}>
      {bullet && <Text style={{ color: muted }}>•</Text>}
      <Text style={{ flex: 1, color: heading ? ink : muted, fontSize: heading ? 15 : 13, fontWeight: heading ? "800" : "400", lineHeight: 19 }}>
        {pieces.map((piece, i) => {
          const bold = /^\*\*(.+)\*\*$/.exec(piece);
          const markdownLink = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(piece);
          if (bold) return <Text key={i} style={{ fontWeight: "800", color: ink }}>{bold[1]}</Text>;
          if (markdownLink) return <Text key={i} style={{ color: link, textDecorationLine: "underline" }} onPress={() => void Linking.openURL(markdownLink[2])}>{markdownLink[1]}</Text>;
          return piece;
        })}
      </Text>
    </View>;
  })}</View>;
}

export function UpdateModal() {
  const theme = useTheme();
  const reduceMotion = useSettings((s) => s.reduceAnimation);
  const nowPlayingOpen = useUI((s) => s.nowPlayingOpen);
  const { status, update, error, progress, downloadedBytes, updateNow, skipThisVersion, later, cancelDownload } = useUpdater();
  const visible = !!update && !nowPlayingOpen && ["available", "downloading", "error"].includes(status);
  const downloading = status === "downloading";
  const date = update?.publishedAt ? new Date(update.publishedAt).toLocaleDateString() : "";
  const barBg = theme.hairlineColor;

  return <Modal transparent visible={visible} animationType={reduceMotion ? "none" : "slide"} onRequestClose={later}>
    <View style={s.backdrop}>
      <View style={[s.sheet, { backgroundColor: theme.glassStrongBg, borderColor: theme.hairlineColor }]}>
        <View style={s.header}>
          <View style={{ flex: 1 }}><Text style={[s.title, { color: theme.inkHi }]}>Update available</Text><Text style={{ color: theme.inkDim, marginTop: 3 }}>v{update?.currentVersion} → v{update?.latestVersion} · {date} · {formatBytes(update?.sizeBytes ?? 0)}</Text></View>
          <Pressable onPress={later} hitSlop={10}><X color={theme.inkDim} size={21} /></Pressable>
        </View>
        {Platform.OS === "ios" && <Text style={[s.iosNote, { color: theme.warningAmber }]}>iOS cannot install an IPA directly. After verifying it, send the file to AltStore, SideStore, TrollStore, or another sideloading app.</Text>}
        <ScrollView style={s.notes} contentContainerStyle={{ paddingVertical: 14 }}>
          <MarkdownNotes body={update?.notes ?? ""} ink={theme.inkHi} muted={theme.inkDim} link={theme.accent} />
        </ScrollView>
        {downloading && <View style={{ gap: 7, marginBottom: 14 }}>
          <View style={[s.track, { backgroundColor: barBg }]}><View style={[s.fill, { width: `${Math.round(progress * 100)}%`, backgroundColor: theme.primary }]} /></View>
          <Text style={{ color: theme.inkDim, fontSize: 12 }}>{Math.round(progress * 100)}% · {formatBytes(downloadedBytes)} / {formatBytes(update?.sizeBytes ?? 0)}</Text>
        </View>}
        {!!error && <View style={s.error}><AlertCircle size={17} color={theme.destructiveRed} /><Text style={{ flex: 1, color: theme.destructiveRed, fontSize: 13 }}>{error}</Text></View>}
        <View style={s.actions}>
          {downloading ? <>
            <Pressable onPress={() => void cancelDownload()} style={[s.secondary, { borderColor: theme.hairlineStrongColor }]}><Text style={{ color: theme.inkHi, fontWeight: "700" }}>Cancel</Text></Pressable>
          </> : <>
            {!!error && <Pressable onPress={() => void openLatestRelease()} style={[s.secondary, { borderColor: theme.hairlineStrongColor }]}><Text style={{ color: theme.inkHi, fontWeight: "700" }}>Open in browser</Text></Pressable>}
            <Pressable onPress={later} style={[s.secondary, { borderColor: theme.hairlineStrongColor }]}><Text style={{ color: theme.inkHi, fontWeight: "700" }}>Later</Text></Pressable>
            <Pressable onPress={() => void skipThisVersion()} style={s.textButton}><Text style={{ color: theme.inkDim, fontWeight: "700" }}>Skip this version</Text></Pressable>
            <Pressable onPress={() => void updateNow().catch(() => undefined)} style={[s.primary, { backgroundColor: theme.primary }]}><Download size={16} color={theme.onPrimary} /><Text style={{ color: theme.onPrimary, fontWeight: "800" }}>{error ? "Try again" : "Update now"}</Text></Pressable>
          </>}
        </View>
      </View>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,.56)" },
  sheet: { maxHeight: "86%", borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, paddingTop: 22, paddingHorizontal: 20, paddingBottom: 28 },
  header: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  title: { fontSize: 22, fontWeight: "900" },
  iosNote: { fontSize: 12, lineHeight: 17, marginTop: 12 },
  notes: { maxHeight: 290, marginTop: 8 },
  track: { height: 6, borderRadius: 6, overflow: "hidden" },
  fill: { height: 6, borderRadius: 6 },
  error: { flexDirection: "row", gap: 8, alignItems: "center", marginBottom: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 9 },
  primary: { minHeight: 44, borderRadius: 22, paddingHorizontal: 17, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center" },
  secondary: { minHeight: 44, borderRadius: 22, borderWidth: 1, paddingHorizontal: 15, alignItems: "center", justifyContent: "center" },
  textButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
});
