/**
 * Offline Downloads Screen — ported from SOURCE src/views/DownloadsView.tsx.
 */
import React, { useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  AlertCircle,
  Check,
  Clock3,
  Download,
  MoreHorizontal,
  Play,
  RotateCcw,
  Share2,
  Shuffle,
  X,
} from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { Artwork, Btn, EmptyState, EqBars } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { downloadMenuItems } from "../services/actions";
import { cancelDownload, downloadedFileExists, resumeDownload, startDownload } from "../services/downloadsOrchestrator";
import { useLibrary, type DownloadItem } from "../store/library";
import { usePlayer } from "../store/player";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { collectionFacts } from "../utils/collection";
import { fmtTime, shortTitle } from "../utils/format";

export function DownloadsScreen() {
  const theme = useTheme();
  const downloads = useLibrary((s) => s.downloads);
  const removeDownload = useLibrary((s) => s.removeDownload);
  const currentId = usePlayer((s) => s.queue[s.index]?.id ?? null);
  const playing = usePlayer((s) => s.playing);
  const playQueue = usePlayer((s) => s.playQueue);
  const navigate = useUI((s) => s.navigate);
  const { contentBottomPadding } = useFloatingInsets();

  const items = useMemo(() => Object.values(downloads), [downloads]);
  const doneItems = useMemo(() => items.filter((d) => d.status === "done"), [items]);
  const failedItems = useMemo(() => items.filter((d) => d.status === "failed"), [items]);
  const activeCount = useMemo(
    () => items.filter((d) => d.status === "downloading" || d.status === "queued" || d.status === "finalizing").length,
    [items]
  );

  const playableTracks = useMemo(
    () =>
      doneItems.map((d) =>
        downloadedFileExists(d) && d.path ? { ...d.track, localPath: d.path } : d.track
      ),
    [doneItems]
  );
  const facts = collectionFacts(playableTracks);

  const play = (shuffle: boolean) => {
    if (!playableTracks.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    playQueue(
      playableTracks,
      shuffle ? Math.floor(Math.random() * playableTracks.length) : 0,
      "__downloads__"
    );
  };

  const retryFailed = () => {
    for (const item of failedItems) {
      void startDownload(item.track);
    }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <CollectionHero
        icon={Download}
        kind="Saved offline"
        title="Downloads"
        covers={doneItems.map((d) => d.track.thumb)}
        facts={
          <Text style={styles.factsText}>
            {doneItems.length ? [facts.songs, facts.length].filter(Boolean).join(" · ") : "No offline songs yet"}
            {activeCount > 0 ? ` · ${activeCount} downloading` : ""}
            {failedItems.length > 0 ? ` · ${failedItems.length} failed` : ""}
          </Text>
        }
      >
        <Btn variant="white" icon={Play} disabled={!playableTracks.length} onPress={() => play(false)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!playableTracks.length} onPress={() => play(true)}>
          Shuffle
        </Btn>
        {failedItems.length > 0 && (
          <Btn variant="glass" icon={RotateCcw} onPress={retryFailed}>
            Retry failed ({failedItems.length})
          </Btn>
        )}
      </CollectionHero>

      <View style={styles.list}>
        {items.length === 0 ? (
          <EmptyState
            icon={Download}
            title="Offline listening starts here"
            body="Tap Download from any track, album, or playlist menu to save M4A audio with embedded metadata & cover art."
            action={
              <Btn variant="white" onPress={() => navigate({ name: "search" })}>
                Find music to save
              </Btn>
            }
          />
        ) : (
          items.map((item: DownloadItem) => {
            const busy = item.status === "downloading" || item.status === "queued" || item.status === "finalizing";
            const isDone = item.status === "done";
            const isCurrent = isDone && currentId === item.track.id;
            const playIdx = playableTracks.findIndex((t) => t.id === item.track.id);
            const pct = isDone ? 100 : Math.min(99, Math.floor(Math.max(0, item.progress) * 100));

            return (
              <Pressable
                key={item.track.id}
                disabled={!isDone}
                onPress={() => {
                  if (isDone && playIdx >= 0) playQueue(playableTracks, playIdx, "__downloads__");
                }}
                onLongPress={() => {
                  if (isDone) useUI.getState().openContextMenu(0, 0, downloadMenuItems(item.track, item.path));
                }}
                style={[
                  styles.row,
                  { backgroundColor: isCurrent ? theme.selectedTint : "transparent", borderBottomColor: theme.hairlineColor },
                ]}
              >
                <View style={{ position: "relative" }}>
                  <Artwork src={item.track.thumb} size={50} radius={8} iconSize={16} />
                  {busy && (
                    <View style={styles.artDim}>
                      <ActivityIndicator size="small" color="#ffffff" />
                    </View>
                  )}
                  {isCurrent && playing && (
                    <View style={styles.artDim}>
                      <EqBars size={14} />
                    </View>
                  )}
                </View>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={{ fontSize: 15, fontWeight: "700", color: isCurrent ? theme.accent : theme.inkHi }}
                    numberOfLines={1}
                  >
                    {shortTitle(item.track.title)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: theme.inkDim, marginTop: 2 }} numberOfLines={1}>
                    {item.track.artist}
                    {item.track.duration > 0 ? ` · ${fmtTime(item.track.duration)}` : ""}
                  </Text>
                  <View style={styles.statusRow}>
                    {item.status === "downloading" && (
                      <>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: theme.accent }}>
                          Downloading · {pct}%
                        </Text>
                      </>
                    )}
                    {item.status === "finalizing" && (
                      <>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: theme.accent }}>
                          Finalizing · {pct}%
                        </Text>
                      </>
                    )}
                    {item.status === "queued" && (
                      <>
                        <Clock3 size={12} color={theme.inkDim} />
                        <Text style={{ fontSize: 12, color: theme.inkDim }}>Queued</Text>
                      </>
                    )}
                    {item.status === "paused" && (
                      <>
                        <Clock3 size={12} color={theme.inkDim} />
                        <Text style={{ fontSize: 12, color: theme.inkDim }}>Paused · {pct}%</Text>
                      </>
                    )}
                    {item.status === "failed" && (
                      <>
                        <AlertCircle size={12} color={theme.destructiveRed} />
                        <Text style={{ fontSize: 12, color: theme.destructiveRed, flex: 1 }} numberOfLines={2}>
                          {item.reason || "Couldn't download"}
                        </Text>
                      </>
                    )}
                    {item.status === "done" && (
                      <>
                        <Check size={12} color={theme.successGreen} />
                        <Text style={{ fontSize: 12, color: theme.inkFaint }}>Saved offline</Text>
                      </>
                    )}
                  </View>
                </View>

                {item.status === "paused" && (
                  <Pressable
                    onPress={() => resumeDownload(item.track.id)}
                    hitSlop={6}
                    style={styles.iconBtn}
                    accessibilityLabel="Resume download"
                  >
                    <Play size={18} color={theme.inkHi} />
                  </Pressable>
                )}

                {item.status === "failed" && (
                  <Pressable
                    onPress={() => void startDownload(item.track)}
                    hitSlop={6}
                    style={styles.iconBtn}
                    accessibilityLabel="Retry download"
                  >
                    <RotateCcw size={18} color={theme.inkHi} />
                  </Pressable>
                )}

                {isDone && (
                  <Pressable
                    onPress={() =>
                      useUI.getState().openContextMenu(0, 0, downloadMenuItems(item.track, item.path))
                    }
                    hitSlop={6}
                    style={styles.iconBtn}
                    accessibilityLabel="Download options"
                  >
                    <MoreHorizontal size={18} color={theme.inkFaint} />
                  </Pressable>
                )}

                <Pressable
                  onPress={() => {
                    if (busy || item.status === "paused" || item.status === "failed") {
                      cancelDownload(item.track.id);
                    } else {
                      removeDownload(item.track.id);
                    }
                  }}
                  hitSlop={6}
                  style={styles.iconBtn}
                  accessibilityLabel={busy ? "Cancel download" : "Remove download"}
                >
                  <X size={18} color={theme.inkFaint} />
                </Pressable>
              </Pressable>
            );
          })
        )}
      </View>

      {false && <Share2 />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 120,
  },
  factsText: {
    marginTop: 6,
    fontSize: 13.5,
    color: "rgba(255,255,255,0.82)",
  },
  list: {
    paddingTop: 10,
    paddingHorizontal: 12,
  },
  row: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: RADII.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  artDim: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.52)",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  iconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
});
