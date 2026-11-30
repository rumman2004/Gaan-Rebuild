/**
 * Local Audio Files & Imported Folders Screen — ported from SOURCE src/views/LocalMusicView.tsx.
 * Lets listeners import device audio files or folders (via expo-document-picker & Storage Access Framework),
 * view embedded artwork/tags/durations, browse by Songs/Albums/Artists, search/sort, rename/remove folders,
 * and play tracks seamlessly offline.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import {
  AlertTriangle,
  FileAudio,
  FolderOpen,
  FolderPlus,
  HardDrive,
  ListMusic,
  MoreHorizontal,
  Music2,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  X,
} from "lucide-react-native";
import { CollectionHero } from "../components/CollectionHero";
import { CoverStack } from "../components/CoverStack";
import { Artwork, Btn, EmptyState, Pills } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { TrackList } from "../components/TrackList";
import { trackMenuItems } from "../services/actions";
import {
  forgetOpenedFile,
  getLocalLibrary,
  getOpenedFiles,
  libraryFolderStatuses,
  onFilesOpened,
  pickAndAddFolder,
  pickAndImportAudioFiles,
  removeLibraryFolder,
  renameLibraryFolder,
  scanLibrary,
} from "../services/localLibrary";
import { usePlayer } from "../store/player";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { FolderStatus, LocalFolderEntry, LocalLibrary, LocalTrack, Track } from "../types";
import { collectionFacts } from "../utils/collection";
import { shortTitle } from "../utils/format";
import { isUnderPath } from "../utils/localPaths";
import { localToTrack } from "../utils/localTrack";

const ALL = "__all__";
const OPENED = "__opened__";

type Tab = "songs" | "albums" | "artists";
type Sort = "title" | "artist" | "recent";

export function LocalMusicScreen({ param }: { param?: string }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { contentBottomPadding } = useFloatingInsets();
  const filterNonMusicAudio = useSettings((s) => s.filterNonMusicAudio);
  const setLocalMusicFolder = useSettings((s) => s.setLocalMusicFolder);
  const navigate = useUI((s) => s.navigate);
  const toast = useUI((s) => s.toast);

  const [lib, setLib] = useState<LocalLibrary | null>(null);
  const [opened, setOpened] = useState<LocalTrack[]>([]);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);

  const [tab, setTab] = useState<Tab>("songs");
  const [sort, setSort] = useState<Sort>("title");
  const [q, setQ] = useState("");
  const [albumFilter, setAlbumFilter] = useState<string | null>(null);
  const [artistFilter, setArtistFilter] = useState<string | null>(null);

  const openFolder = useMemo(
    () => (param && param !== ALL && param !== OPENED ? lib?.folders.find((f) => f.path === param) ?? null : null),
    [param, lib]
  );
  const openPath = param === ALL || param === OPENED || openFolder ? param : null;

  const refresh = async () => {
    const [l, files, statuses] = await Promise.all([
      getLocalLibrary(),
      getOpenedFiles(),
      libraryFolderStatuses(),
    ]);
    setLib(l);
    setOpened(files);
    setMissing(new Set(statuses.filter((s: FolderStatus) => !s.exists).map((s: FolderStatus) => s.path)));
  };

  useEffect(() => {
    void refresh();
    return onFilesOpened(() => void refresh());
  }, []);

  useEffect(() => {
    setTab("songs");
    setQ("");
    setAlbumFilter(null);
    setArtistFilter(null);
  }, [openPath]);

  const rescan = async () => {
    setScanning(true);
    try {
      const next = await scanLibrary(filterNonMusicAudio);
      setLib(next);
      await refresh();
      toast("Local library scanned", "success");
    } catch {
      toast("Scan failed", "error");
    } finally {
      setScanning(false);
    }
  };

  const addFolder = async () => {
    setScanning(true);
    try {
      const res = await pickAndAddFolder();
      if (!res.added.length) {
        setLib(res.lib);
        if (res.skipped.length) toast("That folder is already imported", "info");
        return;
      }
      setLocalMusicFolder(res.added[0].path);
      const scanned = await scanLibrary(filterNonMusicAudio);
      setLib(scanned);
      await refresh();
      toast(`Imported "${res.added[0].name}"`, "success");
    } catch {
      toast("Couldn't import that folder", "error");
    } finally {
      setScanning(false);
    }
  };

  const importFiles = async () => {
    setScanning(true);
    try {
      const tracks = await pickAndImportAudioFiles();
      await refresh();
      if (tracks.length) toast(`Imported ${tracks.length} audio file(s)`, "success");
    } catch {
      toast("Couldn't read selected files", "error");
    } finally {
      setScanning(false);
    }
  };

  const renameFolder = (entry: LocalFolderEntry) => {
    useUI.getState().openDialog({
      title: `Rename "${entry.displayName ?? entry.name}"`,
      body: "Changes the name shown inside GAAN only — your folder on device keeps its own name.",
      initialValue: entry.displayName ?? entry.name,
      confirmLabel: "Rename",
      onConfirm: (val) => {
        void renameLibraryFolder(entry.path, val).then((next) => {
          setLib(next);
          toast("Renamed", "success");
        });
      },
    });
  };

  const removeFolder = (entry: LocalFolderEntry) => {
    useUI.getState().openDialog({
      title: `Remove "${entry.displayName ?? entry.name}"?`,
      body: "Removes the folder from GAAN only — your audio files are never deleted.",
      confirmLabel: "Remove",
      danger: true,
      onConfirm: () => {
        void removeLibraryFolder(entry.path).then((next) => {
          setLib(next);
          if (param === entry.path) navigate({ name: "local" });
          toast("Removed folder from GAAN", "success");
        });
      },
    });
  };

  const scoped = useMemo(() => {
    const all = lib?.tracks ?? [];
    if (!openPath) return [];
    if (openPath === ALL) return all;
    if (openPath === OPENED) return opened;
    return all.filter((t) => isUnderPath(t.path, openPath));
  }, [lib, openPath, opened]);

  const tracks = useMemo(() => {
    let out = scoped.map(localToTrack);
    const needle = q.trim().toLowerCase();
    if (needle) {
      out = out.filter(
        (t) =>
          t.title.toLowerCase().includes(needle) ||
          t.artist.toLowerCase().includes(needle) ||
          (t.album ?? "").toLowerCase().includes(needle)
      );
    }
    if (albumFilter) out = out.filter((t) => t.album === albumFilter);
    if (artistFilter) out = out.filter((t) => t.artist === artistFilter);
    const sorted = [...out];
    if (sort === "title") sorted.sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "artist") sorted.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
    if (sort === "recent") sorted.sort((a, b) => b.mtime - a.mtime);
    return sorted;
  }, [scoped, q, sort, albumFilter, artistFilter]);

  const albums = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; count: number; art?: string }>();
    for (const t of scoped) {
      const key = `${t.album}|${t.artist}`;
      const cur = map.get(key) ?? { name: t.album, artist: t.artist, count: 0, art: t.art };
      cur.count += 1;
      if (!cur.art && t.art) cur.art = t.art;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [scoped]);

  const artists = useMemo(() => {
    const map = new Map<string, { name: string; count: number; art?: string }>();
    for (const t of scoped) {
      const cur = map.get(t.artist) ?? { name: t.artist, count: 0, art: t.art };
      cur.count += 1;
      if (!cur.art && t.art) cur.art = t.art;
      map.set(t.artist, cur);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [scoped]);

  const playLocal = (list: Track[], shuffle = false) => {
    if (!list.length) return;
    if (shuffle) usePlayer.setState({ shuffle: true });
    usePlayer.getState().playQueue(list, shuffle ? Math.floor(Math.random() * list.length) : 0, "__local__");
  };

  const cardSize = width >= 768 ? 168 : Math.floor((width - 44) / 2);
  const folderTitle = (f: LocalFolderEntry) => f.displayName ?? f.name;
  const openFolderMenu = (f: LocalFolderEntry) =>
    useUI.getState().openContextMenu(0, 0, [
      { label: "Rename in GAAN", icon: Pencil, action: () => renameFolder(f) },
      { label: "Remove from GAAN", icon: Trash2, danger: true, action: () => removeFolder(f) },
    ]);

  if (!lib || (lib.folders.length === 0 && opened.length === 0)) {
    return (
      <ScrollView contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
        <EmptyState
          icon={FolderOpen}
          title="Play your own audio files"
          body="Import a folder of music or pick MP3, M4A, FLAC, OGG, or WAV files from this device."
          action={
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
              <Btn variant="primary" icon={FolderPlus} loading={scanning} onPress={() => void addFolder()}>
                Choose folder
              </Btn>
              <Btn variant="glass" icon={FileAudio} loading={scanning} onPress={() => void importFiles()}>
                Import audio files
              </Btn>
            </View>
          }
        />
      </ScrollView>
    );
  }

  if (!openPath) {
    const everything = lib.tracks.map(localToTrack);
    const facts = collectionFacts(everything);
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
        <CollectionHero
          icon={HardDrive}
          kind="On this device"
          title="Local Music"
          covers={lib.tracks.map((t) => t.art)}
          facts={
            <Text style={styles.factsText}>
              {[facts.songs, `${lib.folders.length} folder${lib.folders.length === 1 ? "" : "s"}`].join(" · ")}
            </Text>
          }
        >
          <Btn variant="white" icon={Play} disabled={!everything.length} onPress={() => playLocal(everything)}>
            Play
          </Btn>
          <Btn variant="glass" icon={Shuffle} disabled={!everything.length} onPress={() => playLocal(everything, true)}>
            Shuffle
          </Btn>
          <Btn variant="glass" icon={FolderPlus} loading={scanning} onPress={() => void addFolder()}>
            Add folder
          </Btn>
          <Btn variant="glass" icon={FileAudio} loading={scanning} onPress={() => void importFiles()}>
            Files
          </Btn>
          <Btn variant="glass" icon={RefreshCw} loading={scanning} onPress={() => void rescan()}>
            Rescan
          </Btn>
        </CollectionHero>

        <View style={styles.gridWrap}>
          {lib.folders.length > 0 && (
            <CoverStack
              size={cardSize}
              covers={lib.tracks.map((t) => t.art)}
              title="All songs"
              subtitle={`${lib.tracks.length} tracks`}
              fallback={ListMusic}
              onOpen={() => navigate({ name: "local", param: ALL })}
              onPlay={everything.length ? () => playLocal(everything) : undefined}
            />
          )}
          {lib.folders.map((f) => {
            const inside = lib.tracks.filter((t) => isUnderPath(t.path, f.path));
            const gone = missing.has(f.path);
            return (
              <CoverStack
                key={f.path}
                size={cardSize}
                covers={inside.map((t) => t.art)}
                title={folderTitle(f)}
                subtitle={gone ? "Missing folder" : `${inside.length} songs`}
                warn={gone}
                fallback={FolderOpen}
                onOpen={() => navigate({ name: "local", param: f.path })}
                onPlay={inside.length ? () => playLocal(inside.map(localToTrack)) : undefined}
                onMenu={() => openFolderMenu(f)}
              />
            );
          })}
          {opened.length > 0 && (
            <CoverStack
              size={cardSize}
              covers={opened.map((t) => t.art)}
              title="Imported files"
              subtitle={`${opened.length} files`}
              fallback={FileAudio}
              onOpen={() => navigate({ name: "local", param: OPENED })}
              onPlay={() => playLocal(opened.map(localToTrack))}
            />
          )}
        </View>
      </ScrollView>
    );
  }

  const collectionTitle =
    openPath === ALL ? "All songs" : openPath === OPENED ? "Imported files" : folderTitle(openFolder!);
  const facts = collectionFacts(scoped.map(localToTrack));

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}>
      <CollectionHero
        icon={openPath === OPENED ? FileAudio : FolderOpen}
        kind="Local Music"
        title={collectionTitle}
        covers={scoped.map((t) => t.art)}
        facts={<Text style={styles.factsText}>{[facts.songs, facts.length].filter(Boolean).join(" · ")}</Text>}
      >
        <Btn variant="white" icon={Play} disabled={!tracks.length} onPress={() => playLocal(tracks)}>
          Play
        </Btn>
        <Btn variant="glass" icon={Shuffle} disabled={!tracks.length} onPress={() => playLocal(tracks, true)}>
          Shuffle
        </Btn>
        <Btn variant="glass" icon={RefreshCw} loading={scanning} onPress={() => void rescan()}>
          Rescan
        </Btn>
        {openFolder && (
          <Btn variant="glass" icon={MoreHorizontal} onPress={() => openFolderMenu(openFolder)}>
            More
          </Btn>
        )}
      </CollectionHero>

      {openFolder && missing.has(openFolder.path) && (
        <View style={styles.warnBox}>
          <AlertTriangle size={16} color={theme.warningAmber} />
          <Text style={{ flex: 1, fontSize: 12.5, color: theme.warningAmber }}>
            This folder isn&apos;t reachable right now. Rescan or remove it from GAAN.
          </Text>
        </View>
      )}

      <View style={styles.controlsArea}>
        <Pills
          items={[
            { key: "songs", label: `Songs (${scoped.length})` },
            { key: "albums", label: `Albums (${albums.length})` },
            { key: "artists", label: `Artists (${artists.length})` },
          ]}
          active={tab}
          onSelect={setTab}
        />

        {tab === "songs" && (
          <View style={styles.searchSortRow}>
            <View style={[styles.searchBox, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
              <Search size={15} color={theme.inkFaint} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search local files…"
                placeholderTextColor={theme.inkFaint}
                style={[styles.searchInput, { color: theme.inkHi }]}
              />
              {!!q && (
                <Pressable onPress={() => setQ("")} hitSlop={8}>
                  <X size={15} color={theme.inkDim} />
                </Pressable>
              )}
            </View>
            <Pills
              items={[
                { key: "title", label: "Title" },
                { key: "artist", label: "Artist" },
                { key: "recent", label: "Recent" },
              ]}
              active={sort}
              onSelect={setSort}
            />
          </View>
        )}

        {(albumFilter || artistFilter) && (
          <Pressable
            onPress={() => {
              setAlbumFilter(null);
              setArtistFilter(null);
            }}
            style={styles.clearFilterBtn}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.accent }}>
              ← Clear filter: {albumFilter ?? artistFilter}
            </Text>
          </Pressable>
        )}
      </View>

      {tab === "songs" && (
        <TrackList
          tracks={tracks}
          from="__local__"
          menuFor={
            openPath === OPENED
              ? (t) => [
                  ...trackMenuItems(t),
                  {
                    label: "Remove from Imported files",
                    icon: X,
                    separatorBefore: true,
                    action: () => void forgetOpenedFile(t.id).then(() => refresh()),
                  },
                ]
              : trackMenuItems
          }
          emptyLabel="No matching audio tracks."
        />
      )}

      {tab === "albums" && (
        <View style={styles.gridWrap}>
          {albums.map((a) => (
            <CoverStack
              key={`${a.name}|${a.artist}`}
              size={cardSize}
              covers={[a.art]}
              title={shortTitle(a.name || "Unknown Album")}
              subtitle={`${a.artist} · ${a.count} songs`}
              fallback={Music2}
              onOpen={() => {
                setAlbumFilter(a.name);
                setTab("songs");
              }}
            />
          ))}
        </View>
      )}

      {tab === "artists" && (
        <View style={{ paddingHorizontal: 16, gap: 6 }}>
          {artists.map((ar) => (
            <Pressable
              key={ar.name}
              onPress={() => {
                setArtistFilter(ar.name);
                setTab("songs");
              }}
              style={[styles.artistRow, { borderBottomColor: theme.hairlineColor }]}
            >
              <Artwork src={ar.art} size={46} radius={23} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.inkHi }}>{ar.name}</Text>
                <Text style={{ fontSize: 12.5, color: theme.inkDim }}>{ar.count} songs</Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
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
  gridWrap: {
    paddingHorizontal: 16,
    paddingTop: 18,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  warnBox: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: "rgba(255,214,10,0.12)",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  controlsArea: {
    paddingTop: 12,
    gap: 8,
  },
  searchSortRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  searchBox: {
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  clearFilterBtn: {
    paddingHorizontal: 16,
    minHeight: 36,
    justifyContent: "center",
  },
  artistRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
