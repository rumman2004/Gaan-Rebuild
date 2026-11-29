/**
 * Multi-Select Playlist Picker Modal — ported from SOURCE src/components/PlaylistPicker.tsx.
 */
import React, { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { useLibrary } from "../store/library";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { addSongsToPlaylists } from "../utils/devicePlaylists";
import { plural, shortTitle } from "../utils/format";
import { Btn } from "./primitives";

export function PlaylistPickerModal() {
  const theme = useTheme();
  const tracks = useUI((s) => s.playlistPickerTracks);
  const close = useUI((s) => s.closePlaylistPicker);
  const playlists = useLibrary((s) => s.playlists);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    setPicked(new Set());
  }, [tracks]);

  if (!tracks) return null;

  const holdsAll = (id: string): boolean => {
    const ids = new Set(playlists.find((p) => p.id === id)?.tracks.map((t) => t.id));
    return tracks.every((t) => ids.has(t.id));
  };

  const toggle = (id: string) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const commit = () => {
    const { told } = addSongsToPlaylists([...picked], tracks);
    if (!told) {
      useUI.getState().toast(
        `Added to ${picked.size} ${picked.size === 1 ? "playlist" : "playlists"}`,
        "success"
      );
    }
    close();
  };

  const what = tracks.length === 1 ? `"${shortTitle(tracks[0].title)}"` : `${tracks.length} songs`;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable
          style={[styles.card, { backgroundColor: theme.panel, borderColor: theme.hairlineColor }]}
          onPress={(e) => e.stopPropagation()}
        >
          <Text style={[styles.title, { color: theme.inkHi }]}>Add to playlists</Text>
          <Text style={[styles.sub, { color: theme.inkDim }]}>Choose where {what} should go.</Text>

          <ScrollView style={styles.scroll}>
            {playlists.length === 0 ? (
              <Text style={{ paddingVertical: 18, fontSize: 13.5, color: theme.inkDim }}>
                You don&apos;t have any playlists yet.
              </Text>
            ) : (
              playlists.map((p) => {
                const already = holdsAll(p.id);
                const on = already || picked.has(p.id);
                return (
                  <Pressable
                    key={p.id}
                    disabled={already}
                    onPress={() => toggle(p.id)}
                    style={[styles.row, { opacity: already ? 0.6 : 1 }]}
                  >
                    <View
                      style={[
                        styles.checkBox,
                        {
                          backgroundColor: on ? theme.accent : "transparent",
                          borderColor: on ? theme.accent : theme.inkFaint,
                        },
                      ]}
                    >
                      {on && <Check size={14} color={theme.onPrimary} />}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: "600", color: theme.inkHi }} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.inkDim }}>
                        {plural(p.tracks.length, "song", "songs")}
                        {already ? " · Already there" : ""}
                      </Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Btn variant="glass" size="sm" onPress={close}>
              Cancel
            </Btn>
            <Btn variant="primary" size="sm" disabled={picked.size === 0} onPress={commit}>
              {picked.size > 0 ? `Add to ${picked.size}` : "Add"}
            </Btn>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    borderRadius: RADII.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
  },
  sub: {
    fontSize: 13.5,
    marginTop: 6,
  },
  scroll: {
    marginTop: 14,
    maxHeight: 280,
  },
  row: {
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  actions: {
    marginTop: 18,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
  },
});
