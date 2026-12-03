/**
 * HomeScreen — vertically scrolling stack composed declaratively from HOME_SECTIONS.
 * Reorder, restyle, or remove any section independently by editing HOME_SECTIONS or its section file.
 */
import React, { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { reloadHomeFeed } from "../services/recs/feed";
import { curateHomePicks } from "../services/aiHomeCurator";
import { useFloatingInsets } from "../hooks/useFloatingInsets";
import { useDynamicTheme } from "../theme";
import {
  BecauseYouListenedToSection,
  BrowseByGenreMoodSection,
  DownloadsSection,
  FavoritesSection,
  GreetingHeaderSection,
  HomeHeroSection,
  NewReleasesSection,
  QuickPicksSection,
  RecentlyPlayedSection,
  RecommendedForYouSection,
  TopArtistsSection,
  TrendingSection,
  YourPlaylistsSection,
  YtmDiscoverSection,
  invalidateTrendingCache,
} from "../components/sections";

export interface HomeSectionConfig {
  id: string;
  render: (ctx: { refreshSignal: number }) => React.ReactNode;
}

export const HOME_SECTIONS: HomeSectionConfig[] = [
  { id: "greeting", render: () => <GreetingHeaderSection /> },
  { id: "hero", render: () => <HomeHeroSection variant="accordion" /> },
  { id: "quick-picks", render: () => <QuickPicksSection /> },
  { id: "recommended-for-you", render: () => <RecommendedForYouSection /> },
  { id: "recently-played", render: () => <RecentlyPlayedSection /> },
  { id: "your-playlists", render: () => <YourPlaylistsSection /> },
  { id: "because-you-listened-to", render: () => <BecauseYouListenedToSection maxArtists={3} /> },
  { id: "new-releases", render: () => <NewReleasesSection /> },
  { id: "trending", render: ({ refreshSignal }) => <TrendingSection refreshSignal={refreshSignal} /> },
  { id: "top-artists", render: () => <TopArtistsSection /> },
  { id: "browse-genre-mood", render: ({ refreshSignal }) => <BrowseByGenreMoodSection refreshSignal={refreshSignal} /> },
  { id: "favorites", render: () => <FavoritesSection /> },
  { id: "downloads", render: () => <DownloadsSection /> },
  { id: "ytm-discover", render: () => <YtmDiscoverSection /> },
];

export function HomeScreen() {
  const dyn = useDynamicTheme();
  const { contentBottomPadding } = useFloatingInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const onRefresh = () => {
    setRefreshing(true);
    invalidateTrendingCache();
    reloadHomeFeed();
    void curateHomePicks(null, { force: true });
    setRefreshSignal((n) => n + 1);
    setTimeout(() => setRefreshing(false), 750);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottomPadding }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={dyn.accent}
            colors={[dyn.accent]}
          />
        }
      >
        {HOME_SECTIONS.map((entry) => (
          <React.Fragment key={entry.id}>
            {entry.render({ refreshSignal })}
          </React.Fragment>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 8,
    paddingBottom: 156,
  },
});
