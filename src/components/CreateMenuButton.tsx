/**
 * Create Menu Trigger & Actions — ported from SOURCE src/components/CreateMenu.tsx.
 * Opens ContextMenuSheet to create Playlist, Folder, Import from Spotify/Text list, or Import file (.json/.m3u8/.csv/.txt).
 */
import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { ClipboardList, FileUp, Folder, ListPlus, Plus } from "lucide-react-native";
import { importFromText } from "../services/importSongs";
import { parsePlaylistFile, pickPlaylistFileForImport } from "../services/playlistShare";
import { useLibrary } from "../store/library";
import { useUI, type MenuItem } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { askForNewFolder } from "../utils/collection";
import { plural } from "../utils/format";

export async function triggerImportFile(): Promise<void> {
  const ui = useUI.getState();
  try {
    const file = await pickPlaylistFileForImport();
    if (!file) return;
    if (file.ext === "json" || file.ext === "m3u8" || file.ext === "m3u") {
      const parsed = parsePlaylistFile(file.text, file.name);
      if (!parsed.tracks.length) {
        ui.toast("No valid songs found in that file.", "error");
        return;
      }
      const created = useLibrary.getState().importPlaylist(parsed.name, parsed.tracks);
      ui.navigate({ name: "playlist", param: created.id });
      ui.toast(
        `Imported "${created.name}" (${plural(created.tracks.length, "song", "songs")})`,
        "success"
      );
      return;
    }
    await importFromText(file.text, file.name);
  } catch {
    ui.toast("Couldn't read that file.", "error");
  }
}

export function promptCreatePlaylist(): void {
  const suggested = `My Playlist #${useLibrary.getState().playlists.length + 1}`;
  useUI.getState().openDialog({
    title: "New playlist",
    body: "Give your playlist a name.",
    initialValue: suggested,
    placeholder: "Playlist name",
    confirmLabel: "Create",
    onConfirm: (value) => {
      const p = useLibrary.getState().createPlaylist(value.trim() || suggested);
      useUI.getState().navigate({ name: "playlist", param: p.id });
    },
  });
}

export function openCreateMenu(): void {
  const newPlaylist = promptCreatePlaylist;

  const importList = () => {
    useUI.getState().openDialog({
      title: "Import a playlist",
      body: "Paste a Spotify playlist link, or songs one per line (Artist - Title). GAAN finds each song on YouTube Music before you save.",
      initialValue: "",
      placeholder: "https://open.spotify.com/playlist/...\n\nTame Impala - Loser\nColdplay - Yellow",
      confirmLabel: "Import",
      onConfirm: (value) => void importFromText(value),
    });
  };

  const items: MenuItem[] = [
    { label: "Create", header: true },
    { label: "Playlist", icon: ListPlus, action: newPlaylist },
    { label: "Folder", icon: Folder, action: askForNewFolder },
    { label: "Import from Spotify or a list", icon: ClipboardList, separatorBefore: true, action: importList },
    { label: "Import a file (.csv, .txt, .m3u8, .json)", icon: FileUp, action: () => void triggerImportFile() },
  ];

  useUI.getState().openContextMenu(0, 0, items);
}

export function CreateMenuButton({ variant = "icon" }: { variant?: "icon" | "pill" }) {
  const theme = useTheme();
  if (variant === "pill") {
    return (
      <Pressable
        onPress={openCreateMenu}
        accessibilityRole="button"
        accessibilityLabel="Create playlist or folder"
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Plus size={18} color={theme.onPrimary} />
        <Text style={[styles.pillText, { color: theme.onPrimary }]}>Create</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={openCreateMenu}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Create playlist or folder"
      style={({ pressed }) => [
        styles.iconBtn,
        { backgroundColor: theme.elevated, opacity: pressed ? 0.72 : 1 },
      ]}
    >
      <Plus size={19} color={theme.inkHi} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: 18,
    borderRadius: RADII.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pillText: {
    fontSize: 14.5,
    fontWeight: "700",
  },
  iconBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: TOUCH_TARGET_MIN / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
