# Component Inventory & Package Registry (`COMPONENTS.md`)

Tracks all modular UI components, props, theme tokens, and third-party React Native packages used in **Gaan Mobile**.

---

## Libraries Used (React Native Compatible)

- `expo-image` (`~58.0.19`) — Cached remote & local artwork (`cachePolicy="memory-disk"`)
- `expo-linear-gradient` (`~58.0.4`) — Gradient scrims, sleeve art, genre washes, dynamic theme background wash
- `expo-blur` (`~58.0.6`) — Frosted glass surfaces (`BlurView`) for floating chrome on iOS / compatible targets
- `expo-haptics` (`~58.0.8`) — Tactile press, selection, and hero slide change feedback
- `react-native-reanimated` (`4.7.1`) + `react-native-worklets` (`0.13.0`) — UI-thread springs, accordion hero layout transitions, slider/button micro-interactions, dynamic color interpolation
- `react-native-gesture-handler` (`~3.3.0`) — Swipe gestures for sliders, hero gallery, and mini player
- `react-native-safe-area-context` (`~5.11.1`) — Top & bottom hardware/system insets
- `lucide-react-native` (`^1.84.0`) — Vector icon set

---

## Theme (`src/theme/`)

| Export | Location | Purpose |
| --- | --- | --- |
| `THEMES`, `SPACING`, `RADII`, `SHADOWS`, `TYPOGRAPHY`, `MOTION`, `TOUCH_TARGET_MIN`, `CARD_PASTELS` | [tokens.ts](src/theme/tokens.ts) | Design tokens for Dark, Light, Olive & Cream, and Rose Velvet themes plus spacing, shadows, typography scale, and Reanimated motion timings. |
| `useTheme`, `resolveThemeId` | [useTheme.ts](src/theme/useTheme.ts) | Reactive theme hook resolving `ThemeMode` against OS color scheme. |
| `DynamicThemeProvider`, `useDynamicTheme` | [DynamicThemeProvider.tsx](src/theme/DynamicThemeProvider.tsx) | Cover-art color extractor & WCAG contrast normalizer with Reanimated 480ms transitions (`accent`, `washTop`, `glowBorder`). |
| `computeDynamicColors`, `ensureContrastRgb`, `contrastRatio` | [colorContrast.ts](src/theme/colorContrast.ts) | WCAG 2.1 luminance & minimum 4.5:1 text / 3.0:1 border contrast normalizers. |

---

## UI Primitives (`src/components/ui/`)

| Component | Props | Where Used |
| --- | --- | --- |
| `Button` | `variant?: "primary" \| "white" \| "secondary" \| "glass" \| "ghost" \| "danger"`, `size?: "sm" \| "md" \| "lg"`, `icon`, `loading`, `disabled`, `haptic`, `accessibilityLabel`, `onPress`, `children`, `style` | Action pills, empty/error CTA buttons, headers, dialogs |
| `IconButton` | `icon`, `title`, `size`, `buttonSize`, `color`, `fill`, `backgroundColor`, `active`, `haptic`, `disabled`, `onPress`, `onLongPress`, `style` | Player controls, headers, floating chrome buttons, card pins |
| `Chip`, `ChipGroup` | `Chip`: `label`, `active`, `icon`, `tintColor`, `onPress`, `style` / `ChipGroup`: `items`, `active`, `onSelect`, `style` | Mood/genre quick filters, library filters, Explore categories |
| `Skeleton`, `CardSkeleton`, `RowSkeleton`, `ShelfSkeleton`, `HeroSkeleton` | `width`, `height`, `radius`, `count`, `circle`, `style` | Section loading states across Home & detail views |
| `Slider` | `value`, `min`, `max`, `onChange`, `onChangeComplete`, `trackHeight`, `thumbSize`, `activeColor`, `trackColor`, `disabled`, `accessibilityLabel`, `style` | Audio seek/scrubber and equalizer controls |
| `Surface` | `elevation?: "base" \| "surface" \| "panel" \| "elevated" \| "glass"`, `radius`, `shadow`, `bordered`, `style`, `children` | Modular cards, floating chrome containers, grouped settings panels |
| `AppText` | `variant?: "display" \| "h1" \| "h2" \| "h3" \| "body" \| "sub" \| "caption" \| "eyebrow"`, `tone`, `color`, `align`, `...TextProps` | Semantic typography across sections, cards, and headers |

---

## Media Cards (`src/components/cards/`)

| Component | Props | Where Used |
| --- | --- | --- |
| `SongCard` | `track: Track`, `menu?: () => MenuItem[]`, `size?: number`, `onPress?: () => void` | Recommended tracks, Recently played, Favorites, Downloads, YTM shelves |
| `PlaylistCard` | `playlist?: PlaylistCard`, `localPlaylist?: Playlist`, `size?: number` | Your Playlists section, Search, Explore, YTM crates |
| `ArtistCard` | `artist: Artist`, `size?: number` | Top Artists section, Search, More like artist shelves |
| `AlbumCard` | `album: Album`, `size?: number` | New Releases, Albums for you, Artist/Search views |
| `GenreCard` | `title: string`, `color?: string \| null`, `subtitle?: string`, `width?: number`, `height?: number`, `onPress?: () => void`, `style` | Browse by Genre & Mood section, Explore screen |
| `SongRow` | `track: Track`, `rank?: number`, `note?: string`, `showDuration?: boolean`, `showLike?: boolean`, `showMore?: boolean`, `onPress?: () => void`, `menu?: () => MenuItem[]`, `style` | Trending charts, Quick Picks / Heavy Rotation / Liked / Playlist lists |

---

## Layout Primitives (`src/components/layout/`)

| Component | Props | Where Used |
| --- | --- | --- |
| `ScreenHeader` | `title`, `subtitle`, `onBack`, `rightSlot`, `style` | Library, Explore, Playlist, Album, Search sub-screens |
| `SectionHeader` | `title`, `subtitle`, `eyebrow`, `onEyebrowPress`, `actionLabel`, `onSeeAll`, `rightSlot`, `style` | All Home screen sections & horizontal shelves |
| `AppShell` | `children`, `rightRail` | Responsive phone/tablet chrome wrapper (`RootNavigator.tsx`) |
| `FloatingTabBar` | — | Detached pill tab bar with iOS BlurView + Reanimated active pill |
| `FloatingMiniPlayer` | `bottomOverride?: number` | Detached floating mini player with swipe-up expand & swipe L/R track skip |
| `useFloatingInsets` | hook (`src/hooks/useFloatingInsets.ts`) | Computes dynamic bottom padding for scrollable screens cleanly above both floating bars |

---

## Hero Gallery (`src/components/hero/`)

| Component | Props | Where Used |
| --- | --- | --- |
| `AccordionGallery` | `items: HeroItem[]`, `activeIndex`, `onChangeIndex`, `onPlayItem`, `onOpenItem`, `height` | Default expandable-strip gallery inside `HeroSection` |
| `CarouselGallery` | `items: HeroItem[]`, `activeIndex`, `onChangeIndex`, `onPlayItem`, `onOpenItem`, `height` | Centered scaled/tilted carousel alternative inside `HeroSection` |
| `HeroSection` | `variant?: "accordion" \| "carousel"`, `autoplayOnSelect?: boolean`, `items`, `loading`, `error`, `onRetry`, `title`, `subtitle`, `onSeeAll`, `height` | Top showcase section of Home screen |

---

## Modular Home Sections (`src/components/sections/`)

Composed via `HOME_SECTIONS` in [HomeScreen.tsx](src/screens/HomeScreen.tsx). Every section fetches/reads real app data independently and handles loading/empty/error states:

| Component | Props | Data Source |
| --- | --- | --- |
| `HorizontalShelf` | `data`, `renderItem`, `keyExtractor`, `itemWidth`, `loading`, `error`, `onRetry`, `ListHeaderComponent` | Shared FlatList virtualized shelf wrapper |
| `GreetingHeaderSection` | — | `useSession` + `StreakChip` + Profile/Settings shortcuts |
| `HomeHeroSection` | `variant?: "accordion" \| "carousel"`, `autoplayOnSelect?: boolean` | `useHomeFeed` + library history fallback |
| `QuickPicksSection` | — | `profile.heavyRotation`, `jump-back-in`, library tracks |
| `RecommendedForYouSection` | — | `recommended-today`, `your-mixes`, `dust-off`, YTM feed fallback |
| `YourPlaylistsSection` | — | `useLibrary().playlists` + Create playlist trigger |
| `RecentlyPlayedSection` | — | `useLibrary().history` + active player resume |
| `BecauseYouListenedToSection` | `maxArtists?: number` | `more-like-*` sections from `useHomeFeed` (top 2–3 artists) |
| `NewReleasesSection` | — | `new-from-your-artists` & `albums-for-you` |
| `TrendingSection` | `limit?: number`, `refreshSignal?: number` | `musicService.getCharts()` (numbered `SongRow` list) |
| `TopArtistsSection` | — | `favorite-artists` & `useLibrary().followedArtists` |
| `BrowseByGenreMoodSection` | `refreshSignal?: number` | `loadMoods()` from YTM moods & genres |
| `FavoritesSection` | — | `useLibrary().liked` (hidden when empty) |
| `DownloadsSection` | — | `useLibrary().downloads` completed offline tracks (hidden when empty) |
| `YtmDiscoverSection` | — | `playlists-for-you` crate, stations, extra `yt-shelf` shelves |
