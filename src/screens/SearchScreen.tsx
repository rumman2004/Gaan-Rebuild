/**
 * Unified Search Screen — ported from SOURCE src/views/SearchView.tsx & TopBar search dropdown.
 * Features persistent search field, live YTM autocomplete suggestions, Recent Searches, Recently Opened,
 * filter pills (All, Songs, Videos, Albums, Artists, Playlists, Podcasts), Top Result spotlight, and Load More pagination.
 */
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  ArrowUpLeft,
  ChevronRight,
  Clock,
  Disc3,
  ListPlus,
  MoreHorizontal,
  Play,
  Search as SearchIcon,
  X,
} from "lucide-react-native";
import { browseMenuItems, searchPageOnce, trackMenuItems } from "../services/actions";
import { getSuggestions, searchMore } from "../services/musicService";
import { usePlayer } from "../store/player";
import { useRecentItems } from "../store/recentItems";
import { useRecents } from "../store/recents";
import { tintHoverHandlers, useUI, type MenuItem } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import type { BrowseItem, SearchFilter, SearchPageResult, SearchRow, SearchSuggestion, Track } from "../types";
import { fmtTime, shortTitle } from "../utils/format";
import { Artwork, Btn, ExplicitBadge, ListSkeleton, Pills } from "../components/primitives";
import { useFloatingInsets } from "../hooks/useFloatingInsets";

const FILTERS: ReadonlyArray<{ key: SearchFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "songs", label: "Songs" },
  { key: "videos", label: "Videos" },
  { key: "albums", label: "Albums" },
  { key: "artists", label: "Artists" },
  { key: "playlists", label: "Playlists" },
  { key: "podcasts", label: "Podcasts" },
];

const BROWSE_KIND_LABEL: Record<BrowseItem["type"], string> = {
  artist: "Artist",
  album: "Album",
  playlist: "Playlist",
  podcast: "Podcast",
  other: "Item",
};

export function SearchScreen() {
  const theme = useTheme();
  const { contentBottomPadding } = useFloatingInsets();
  const query = useUI((s) => s.searchQuery);
  const setQuery = useUI((s) => s.setSearchQuery);
  const navigate = useUI((s) => s.navigate);
  const playQueue = usePlayer((s) => s.playQueue);

  const recentSearches = useRecents((s) => s.searches);
  const pushSearch = useRecents((s) => s.pushSearch);
  const removeSearch = useRecents((s) => s.removeSearch);
  const clearSearches = useRecents((s) => s.clearSearches);
  const recentItems = useRecentItems((s) => s.items);

  const [inputText, setInputText] = useState(query);
  const [focused, setFocused] = useState(false);
  const [suggests, setSuggests] = useState<SearchSuggestion[]>([]);
  const [submittedQuery, setSubmittedQuery] = useState(query.trim());
  const [filter, setFilter] = useState<SearchFilter>("all");
  const [result, setResult] = useState<SearchPageResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    setInputText(query);
    if (query.trim()) setSubmittedQuery(query.trim());
  }, [query]);

  useEffect(() => {
    const q = inputText.trim();
    if (!focused || q.length < 2) {
      setSuggests([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      void getSuggestions(q)
        .then((res) => {
          if (!cancelled) setSuggests(res.items ?? []);
        })
        .catch(() => {
          if (!cancelled) setSuggests([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [inputText, focused]);

  useEffect(() => {
    if (!submittedQuery) {
      setResult(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setResult(null);
    void searchPageOnce(submittedQuery, filter)
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch(() => {
        if (!cancelled) setResult({ rows: [], continuation: null });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [submittedQuery, filter]);

  const submitSearch = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setInputText(clean);
    setQuery(clean);
    setSubmittedQuery(clean);
    pushSearch(clean);
    setFocused(false);
  };

  const openSuggestion = (s: SearchSuggestion) => {
    const clean = inputText.trim();
    if (clean) pushSearch(clean);
    setFocused(false);
    const recent = useRecentItems.getState();
    if (s.track) {
      recent.pushTrack(s.track);
      playQueue([s.track], 0);
      return;
    }
    if (s.browse) {
      const b = s.browse;
      recent.pushBrowse(b);
      if (b.type === "artist" || b.browseId.startsWith("UC")) navigate({ name: "artist", param: b.browseId });
      else if (b.type === "album") navigate({ name: "album", param: b.browseId });
      else if (b.type === "playlist") navigate({ name: "ytplaylist", param: b.browseId });
      else navigate({ name: "podcast", param: b.browseId });
      return;
    }
    submitSearch(s.text);
  };

  const loadMore = async () => {
    if (loadingMore || !result?.continuation) return;
    setLoadingMore(true);
    try {
      const more = await searchMore(result.continuation, filter);
      setResult((prev) =>
        prev ? { rows: [...prev.rows, ...more.rows], continuation: more.continuation } : more
      );
    } catch {
      /* keep current list */
    } finally {
      setLoadingMore(false);
    }
  };

  const openRow = (row: SearchRow) => {
    const recent = useRecentItems.getState();
    if (row.kind === "top" || row.kind === "track") {
      recent.pushTrack(row.song);
      const allSongs = (result?.rows ?? [])
        .filter((r): r is Extract<SearchRow, { song: Track }> => r.kind === "top" || r.kind === "track")
        .map((r) => r.song);
      const idx = allSongs.findIndex((t) => t.id === row.song.id);
      playQueue(allSongs.length ? allSongs : [row.song], Math.max(0, idx));
      return;
    }
    const b = row.item;
    recent.pushBrowse(b);
    if (b.type === "artist" || b.browseId.startsWith("UC")) navigate({ name: "artist", param: b.browseId });
    else if (b.type === "album") navigate({ name: "album", param: b.browseId });
    else if (b.type === "playlist") navigate({ name: "ytplaylist", param: b.browseId });
    else navigate({ name: "podcast", param: b.browseId });
  };

  const showSuggestionsOverlay = focused && inputText.trim().length >= 2 && suggests.length > 0;
  const topTrackRow = result?.rows.find((r) => r.kind === "top") as Extract<SearchRow, { kind: "top" }> | undefined;
  const listRows = (result?.rows ?? []).filter((r) => r !== topTrackRow);

  return (
    <View style={styles.root}>
      {/* Search Bar */}
      <View style={styles.barWrap}>
        <View style={[styles.searchField, { backgroundColor: theme.elevated, borderColor: focused ? theme.accent : theme.hairlineColor }]}>
          <SearchIcon size={18} color={theme.inkDim} />
          <TextInput
            value={inputText}
            onChangeText={(t) => {
              setInputText(t);
              if (!t.trim()) {
                setQuery("");
                setSubmittedQuery("");
              }
            }}
            onFocus={() => setFocused(true)}
            onSubmitEditing={() => submitSearch(inputText)}
            placeholder="What do you want to play?"
            placeholderTextColor={theme.inkFaint}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: theme.inkHi }]}
          />
          {!!inputText && (
            <Pressable
              onPress={() => {
                setInputText("");
                setQuery("");
                setSubmittedQuery("");
                setResult(null);
              }}
              hitSlop={8}
              style={styles.clearIconBtn}
              accessibilityLabel="Clear search"
            >
              <X size={18} color={theme.inkDim} />
            </Pressable>
          )}
        </View>
      </View>

      {!!submittedQuery && !showSuggestionsOverlay && (
        <View style={styles.pillsRow}>
          <Pills items={FILTERS} active={filter} onSelect={setFilter} />
        </View>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}
      >
        {showSuggestionsOverlay ? (
          <View style={{ paddingHorizontal: 14 }}>
            <Pressable
              onPress={() => submitSearch(inputText)}
              style={[styles.sugRow, { borderBottomColor: theme.hairlineColor }]}
            >
              <SearchIcon size={17} color={theme.inkDim} />
              <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.inkHi }} numberOfLines={1}>
                Search “{inputText.trim()}”
              </Text>
            </Pressable>
            {suggests.map((s, idx) => (
              <Pressable
                key={`${s.id ?? s.text}-${idx}`}
                onPress={() => openSuggestion(s)}
                style={styles.sugRow}
              >
                {s.kind ? (
                  <>
                    <Artwork
                      src={s.thumb}
                      size={44}
                      radius={s.kind === "artist" ? 22 : 8}
                      iconSize={16}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                        {s.text}
                      </Text>
                      {!!s.subtitle && (
                        <Text style={{ fontSize: 12.5, color: theme.inkDim }} numberOfLines={1}>
                          {s.subtitle}
                        </Text>
                      )}
                    </View>
                  </>
                ) : (
                  <>
                    <SearchIcon size={17} color={theme.inkDim} />
                    <Text style={{ flex: 1, fontSize: 14.5, color: theme.inkHi }} numberOfLines={1}>
                      {s.text}
                    </Text>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        setInputText(s.text);
                      }}
                      hitSlop={8}
                      style={styles.fillBtn}
                    >
                      <ArrowUpLeft size={17} color={theme.inkFaint} />
                    </Pressable>
                  </>
                )}
              </Pressable>
            ))}
          </View>
        ) : submittedQuery ? (
          <View style={{ paddingHorizontal: 14 }}>
            {loading ? (
              <ListSkeleton rows={7} />
            ) : !result?.rows.length ? (
              <View style={{ paddingVertical: 48, alignItems: "center" }}>
                <Text style={{ fontSize: 17, fontWeight: "700", color: theme.inkHi }}>
                  No results found for “{submittedQuery}”
                </Text>
                <Text style={{ fontSize: 13.5, color: theme.inkDim, marginTop: 6 }}>
                  Check the spelling or try a broader filter.
                </Text>
              </View>
            ) : (
              <>
                {topTrackRow && (
                  <View style={{ marginBottom: 18 }}>
                    <Text style={[styles.secHead, { color: theme.inkHi }]}>Top result</Text>
                    <View style={[styles.topCard, { backgroundColor: theme.elevated, borderColor: theme.hairlineColor }]}>
                      <Pressable
                        onPress={() => openRow(topTrackRow)}
                        onLongPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(topTrackRow.song))}
                        {...tintHoverHandlers(topTrackRow.song.thumb)}
                        style={styles.topInfoRow}
                      >
                        <Artwork src={topTrackRow.song.thumb} size={72} radius={10} iconSize={24} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            {topTrackRow.song.explicit && <ExplicitBadge />}
                            <Text style={{ fontSize: 18, fontWeight: "800", color: theme.inkHi, flexShrink: 1 }} numberOfLines={2}>
                              {shortTitle(topTrackRow.song.title)}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 13.5, color: theme.inkDim, marginTop: 3 }} numberOfLines={1}>
                            {topTrackRow.song.artist}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(topTrackRow.song))}
                          hitSlop={8}
                          style={styles.iconSlot}
                        >
                          <MoreHorizontal size={20} color={theme.inkDim} />
                        </Pressable>
                      </Pressable>
                      <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                        <Btn variant="primary" size="sm" icon={Play} onPress={() => openRow(topTrackRow)}>
                          Play
                        </Btn>
                        <Btn
                          variant="glass"
                          size="sm"
                          icon={ListPlus}
                          onPress={() => useUI.getState().openPlaylistPicker([topTrackRow.song])}
                        >
                          Save
                        </Btn>
                      </View>
                    </View>
                  </View>
                )}

                {listRows.map((row, idx) => {
                  if (row.kind === "top" || row.kind === "track") {
                    const s = row.song;
                    return (
                      <Pressable
                        key={`${s.id}-${idx}`}
                        onPress={() => openRow(row)}
                        onLongPress={() => useUI.getState().openContextMenu(0, 0, trackMenuItems(s))}
                        {...tintHoverHandlers(s.thumb)}
                        style={({ pressed }) => [styles.resRow, { opacity: pressed ? 0.75 : 1 }]}
                      >
                        <Artwork src={s.thumb} size={50} radius={8} iconSize={16} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            {s.explicit && <ExplicitBadge />}
                            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.inkHi, flexShrink: 1 }} numberOfLines={1}>
                              {shortTitle(s.title)}
                            </Text>
                          </View>
                          <Text style={{ fontSize: 13, color: theme.inkDim, marginTop: 2 }} numberOfLines={1}>
                            {s.artist}
                            {s.duration > 0 ? ` · ${fmtTime(s.duration)}` : ""}
                          </Text>
                        </View>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            useUI.getState().openContextMenu(0, 0, trackMenuItems(s));
                          }}
                          hitSlop={8}
                          style={styles.iconSlot}
                        >
                          <MoreHorizontal size={18} color={theme.inkFaint} />
                        </Pressable>
                      </Pressable>
                    );
                  }
                  const b = row.item;
                  const menu: MenuItem[] = browseMenuItems(b);
                  return (
                    <Pressable
                      key={`${b.browseId}-${idx}`}
                      onPress={() => openRow(row)}
                      onLongPress={() => {
                        if (menu.length) useUI.getState().openContextMenu(0, 0, menu);
                      }}
                      {...tintHoverHandlers(b.thumb)}
                      style={({ pressed }) => [styles.resRow, { opacity: pressed ? 0.75 : 1 }]}
                    >
                      <Artwork src={b.thumb} size={50} radius={b.type === "artist" ? 25 : 8} iconSize={18} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 15, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                          {b.title}
                        </Text>
                        <Text style={{ fontSize: 13, color: theme.inkDim, marginTop: 2 }} numberOfLines={1}>
                          {b.subtitle || b.type}
                        </Text>
                      </View>
                      <ChevronRight size={18} color={theme.inkFaint} />
                    </Pressable>
                  );
                })}

                {result.continuation && (
                  <View style={{ paddingVertical: 16, alignItems: "center" }}>
                    <Btn variant="glass" loading={loadingMore} onPress={() => void loadMore()}>
                      Load more results
                    </Btn>
                  </View>
                )}
              </>
            )}
          </View>
        ) : (
          <View style={{ paddingHorizontal: 16, gap: 22 }}>
            {recentItems.length > 0 && (
              <View>
                <View style={styles.secRowHead}>
                  <Text style={[styles.secHead, { color: theme.inkHi }]}>Recently opened</Text>
                  <Pressable onPress={() => useRecentItems.getState().clearItems()} hitSlop={8}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.inkFaint }}>Clear all</Text>
                  </Pressable>
                </View>
                <View style={{ gap: 6 }}>
                  {recentItems.map((it) => {
                    const isTrack = it.kind === "track";
                    const thumb = isTrack ? it.track.thumb : it.item.thumb;
                    const title = isTrack ? it.track.title : it.item.title;
                    const sub = isTrack
                      ? `Song · ${it.track.artist}`
                      : `${BROWSE_KIND_LABEL[it.item.type]}${it.item.subtitle ? ` · ${it.item.subtitle}` : ""}`;
                    const round = !isTrack && it.item.type === "artist";
                    return (
                      <Pressable
                        key={it.key}
                        onPress={() => {
                          if (isTrack) {
                            playQueue([it.track], 0);
                          } else {
                            const b = it.item;
                            if (b.type === "artist" || b.browseId.startsWith("UC")) {
                              navigate({ name: "artist", param: b.browseId });
                            } else if (b.type === "album") {
                              navigate({ name: "album", param: b.browseId });
                            } else if (b.type === "playlist") {
                              navigate({ name: "ytplaylist", param: b.browseId });
                            } else {
                              navigate({ name: "podcast", param: b.browseId });
                            }
                          }
                        }}
                        style={[styles.recentTile, { backgroundColor: theme.elevated }]}
                      >
                        <Artwork src={thumb} size={52} radius={round ? 26 : 8} iconSize={18} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ fontSize: 14, fontWeight: "700", color: theme.inkHi }} numberOfLines={1}>
                            {title}
                          </Text>
                          <Text style={{ fontSize: 12, color: theme.inkDim, marginTop: 2 }} numberOfLines={1}>
                            {sub}
                          </Text>
                        </View>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            useRecentItems.getState().removeItem(it.key);
                          }}
                          hitSlop={8}
                          style={styles.iconSlot}
                        >
                          <X size={16} color={theme.inkFaint} />
                        </Pressable>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {recentSearches.length > 0 && (
              <View>
                <View style={styles.secRowHead}>
                  <Text style={[styles.secHead, { color: theme.inkHi }]}>Recent searches</Text>
                  <Pressable onPress={clearSearches} hitSlop={8}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.inkFaint }}>Clear all</Text>
                  </Pressable>
                </View>
                <View style={{ gap: 2 }}>
                  {recentSearches.map((qText) => (
                    <Pressable key={qText} onPress={() => submitSearch(qText)} style={styles.recentSearchRow}>
                      <Clock size={16} color={theme.inkFaint} />
                      <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "600", color: theme.inkHi }} numberOfLines={1}>
                        {qText}
                      </Text>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          removeSearch(qText);
                        }}
                        hitSlop={8}
                        style={styles.iconSlot}
                      >
                        <X size={16} color={theme.inkFaint} />
                      </Pressable>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {recentItems.length === 0 && recentSearches.length === 0 && (
              <View style={{ paddingVertical: 56, alignItems: "center", gap: 10 }}>
                <Disc3 size={42} color={theme.inkGhost} />
                <Text style={{ fontSize: 16.5, fontWeight: "700", color: theme.inkHi }}>Search GAAN</Text>
                <Text style={{ fontSize: 13.5, color: theme.inkDim, textAlign: "center", maxWidth: 280 }}>
                  Find songs, albums, artists, playlists, and podcasts on YouTube Music.
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  barWrap: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  searchField: {
    minHeight: 48,
    borderRadius: RADII.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
  },
  clearIconBtn: {
    minWidth: 36,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  pillsRow: {
    paddingBottom: 6,
  },
  scrollContent: {
    paddingTop: 8,
    paddingBottom: 120,
  },
  sugRow: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
  },
  fillBtn: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  secRowHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  secHead: {
    fontSize: 18,
    fontWeight: "800",
    marginBottom: 8,
  },
  topCard: {
    borderRadius: RADII.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  topInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  resRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
  },
  iconSlot: {
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
    alignItems: "center",
    justifyContent: "center",
  },
  recentTile: {
    borderRadius: RADII.md,
    padding: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  recentSearchRow: {
    minHeight: TOUCH_TARGET_MIN,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
});
