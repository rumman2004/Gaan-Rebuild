/**
 * Root Navigator — the single-pane / three-pane shell that hosts every screen.
 *
 * Phone (width < 768):
 *   TopBar → active screen → PlayerBar → 4-item BottomTabBar
 *   (Home | Explore | Search | Library)
 *   Extra pages (Downloads, Local, Replay, Podcasts, Spotify, Settings) are
 *   reachable from the avatar menu / overflow in TopBar.
 *
 * Tablet (width ≥ 768):
 *   TopBar spans full width.
 *   Below: [Sidebar 240] | [Main area flex-1] | [RightRail 280 when open]
 *   The main area renders the active screen. Settings overlays the main area.
 *   PlayerBar is 92 px high, anchored above the tab bar / bottom inset.
 *
 * Android BackHandler is wired to useUI.getState().goBack().
 */
import React, { useCallback, useEffect, useRef } from "react";
import {
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Compass,
  Library,
  Music2,
  Search as SearchIcon,
} from "lucide-react-native";
import { useUI } from "../store/ui";
import { RADII, TOUCH_TARGET_MIN, useTheme } from "../theme";
import { TopBar } from "../components/TopBar";
import { Sidebar } from "../components/Sidebar";
import { PlayerBar } from "../components/PlayerBar";
import { LyricsCenter } from "../components/LyricsCenter";
import { QueuePanel } from "../components/QueuePanel";
import { RoomPanel } from "../components/RoomPanel";

/* -- screen imports -- */
import { HomeScreen }            from "../screens/HomeScreen";
import { ExploreScreen }         from "../screens/ExploreScreen";
import { SearchScreen }          from "../screens/SearchScreen";
import { LibraryScreen }         from "../screens/LibraryScreen";
import { LikedScreen }           from "../screens/LikedScreen";
import { PlaylistScreen }        from "../screens/PlaylistScreen";
import { FolderScreen }          from "../screens/FolderScreen";
import { AlbumScreen }           from "../screens/AlbumScreen";
import { ArtistScreen }          from "../screens/ArtistScreen";
import { MoodScreen }            from "../screens/MoodScreen";
import { RemotePlaylistScreen }  from "../screens/RemotePlaylistScreen";
import { MatchedPlaylistScreen } from "../screens/MatchedPlaylistScreen";
import { SpotifyScreen }         from "../screens/SpotifyScreen";
import { PodcastsScreen }        from "../screens/PodcastsScreen";
import { PodcastScreen }         from "../screens/PodcastScreen";
import { DownloadsScreen }       from "../screens/DownloadsScreen";
import { LocalMusicScreen }      from "../screens/LocalMusicScreen";
import { ReplayScreen }          from "../screens/ReplayScreen";
import { SettingsScreen }        from "../screens/SettingsScreen";
import type { View as NavView, ViewName } from "../store/ui";

/* ------------------------------------------------------------------ screen router */

function ActiveScreen({ view }: { view: NavView }) {
  switch (view.name) {
    case "home":      return <HomeScreen />;
    case "explore":   return <ExploreScreen />;
    case "search":    return <SearchScreen />;
    case "library":
      return view.param === "liked" ? <LikedScreen /> : <LibraryScreen />;
    case "playlists": return <LibraryScreen />;
    case "playlist":  return <PlaylistScreen playlistId={view.param ?? ""} />;
    case "folder":    return <FolderScreen folderId={view.param ?? ""} />;
    case "album":     return <AlbumScreen albumId={view.param ?? ""} />;
    case "artist":    return <ArtistScreen artistId={view.param ?? ""} />;
    case "mood":      return view.param ? <MoodScreen params={view.param} /> : null;
    case "ytplaylist":return <RemotePlaylistScreen playlistId={view.param ?? ""} />;
    case "import":    return <MatchedPlaylistScreen key={view.param} spotifyId={null} importId={view.param ?? ""} />;
    case "downloads": return <DownloadsScreen />;
    case "local":     return <LocalMusicScreen />;
    case "replay":    return <ReplayScreen />;
    case "spotify":   return view.param ? <MatchedPlaylistScreen key={view.param} spotifyId={view.param} /> : <SpotifyScreen />;
    case "podcasts":  return <PodcastsScreen />;
    case "podcast":   return view.param ? <PodcastScreen id={view.param} /> : null;
    default:          return <HomeScreen />;
  }
}

/* ------------------------------------------------------------------ bottom tab bar */

type TabName = "home" | "explore" | "search" | "library";

const TABS: { name: TabName; label: string; icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
  { name: "home",    label: "Home",    icon: Music2 },
  { name: "explore", label: "Explore", icon: Compass },
  { name: "search",  label: "Search",  icon: SearchIcon },
  { name: "library", label: "Library", icon: Library },
];

function BottomTabBar() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const view = useUI((s) => s.view);
  const navigate = useUI((s) => s.navigate);

  const activeTab: TabName =
    (["home", "explore", "search", "library"] as TabName[]).includes(view.name as TabName)
      ? (view.name as TabName)
      : view.name === "playlists"
      ? "library"
      : "home";

  return (
    <View
      style={[
        styles.tabBar,
        {
          backgroundColor: theme.chromeGlassBg,
          borderTopColor: theme.hairlineColor,
          paddingBottom: Math.max(insets.bottom, 8),
        },
      ]}
    >
      {TABS.map(({ name, label, icon: Icon }) => {
        const active = activeTab === name;
        return (
          <Pressable
            key={name}
            onPress={() => navigate({ name })}
            style={styles.tabItem}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={label}
          >
            <Icon size={22} color={active ? theme.accent : theme.inkDim} />
            <Text
              style={[
                styles.tabLabel,
                { color: active ? theme.accent : theme.inkDim },
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ right rail (tablet) */

function RightRailPanel() {
  const theme = useTheme();
  const rightPanel     = useUI((s) => s.rightPanel);
  const collapsed      = useUI((s) => s.rightRailCollapsed);
  const toggleRail     = useUI((s) => s.toggleRightRail);
  const setRightPanel  = useUI((s) => s.setRightPanel);

  if (collapsed) {
    return (
      <Pressable
        onPress={toggleRail}
        style={[styles.railCollapsed, { borderLeftColor: theme.hairlineColor, backgroundColor: theme.surface }]}
        accessibilityLabel="Expand Now Playing panel"
      >
        <Music2 size={20} color={theme.inkDim} />
      </Pressable>
    );
  }

  return (
    <View style={[styles.rail, { borderLeftColor: theme.hairlineColor, backgroundColor: theme.surface }]}>
      {/* Panel tab strip */}
      <View style={[styles.railTabs, { borderBottomColor: theme.hairlineColor }]}>
        {(["details", "queue", "room"] as const).map((p) => (
          <Pressable
            key={p}
            onPress={() => setRightPanel(p)}
            style={[styles.railTab, rightPanel === p && { borderBottomColor: theme.accent, borderBottomWidth: 2 }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: rightPanel === p }}
          >
            <Text style={[styles.railTabLabel, { color: rightPanel === p ? theme.accent : theme.inkDim }]}>
              {p === "details" ? "Now Playing" : p === "queue" ? "Queue" : "Room"}
            </Text>
          </Pressable>
        ))}
        <Pressable
          onPress={toggleRail}
          style={styles.railCollapseBtn}
          hitSlop={4}
          accessibilityLabel="Collapse panel"
        >
          <Music2 size={16} color={theme.inkDim} />
        </Pressable>
      </View>

      {rightPanel === "queue"   && <QueuePanel />}
      {rightPanel === "room"    && <RoomPanel />}
      {rightPanel === "details" && <NowPlayingDetails />}
    </View>
  );
}

function NowPlayingDetails() {
  // Show lyrics center in the right panel "details" column on tablet.
  // LyricsCenter is already imported at the top of this file.
  return (
    <View style={{ flex: 1, overflow: "hidden" }}>
      <LyricsCenter />
    </View>
  );
}

/* ------------------------------------------------------------------ navigator */

export function RootNavigator() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const view         = useUI((s) => s.view);
  const settingsOpen = useUI((s) => s.settingsOpen);
  const lyricsOpen   = useUI((s) => s.lyricsOpen);
  const goBack       = useUI((s) => s.goBack);

  /* Android hardware back button */
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      return goBack();
    });
    return () => sub.remove();
  }, [goBack]);

  /* Phone layout */
  if (!isTablet) {
    return (
      <View style={[styles.root, { backgroundColor: theme.base }]}>
        <TopBar />

        <View style={styles.mainArea}>
          {settingsOpen ? (
            <SettingsScreen />
          ) : lyricsOpen ? (
            <LyricsCenter />
          ) : (
            <ActiveScreen view={view} />
          )}
        </View>

        <PlayerBar />
        <BottomTabBar />
      </View>
    );
  }

  /* Tablet layout */
  return (
    <View style={[styles.root, { backgroundColor: theme.base }]}>
      <TopBar />
      <View style={styles.tabletBody}>
        <Sidebar />
        <View style={styles.tabletMain}>
          {settingsOpen ? (
            <SettingsScreen />
          ) : (
            <ActiveScreen view={view} />
          )}
        </View>
        <RightRailPanel />
      </View>
      <PlayerBar />
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  mainArea: {
    flex: 1,
  },
  tabletBody: {
    flex: 1,
    flexDirection: "row",
  },
  tabletMain: {
    flex: 1,
  },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 8,
    paddingBottom: 4,
    minHeight: TOUCH_TARGET_MIN,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: "600",
    marginTop: 2,
  },
  rail: {
    width: 280,
    borderLeftWidth: StyleSheet.hairlineWidth,
    flexDirection: "column",
  },
  railCollapsed: {
    width: 44,
    borderLeftWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    paddingTop: 14,
  },
  railTabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    height: 44,
    alignItems: "center",
  },
  railTab: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  railTabLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  railCollapseBtn: {
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
});
