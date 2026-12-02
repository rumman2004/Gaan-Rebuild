# UI Upgrade Progress (`PROGRESS.md`)

> **PROVISIONAL: built on an unverified contract.** Live verification is NOT
> RUN; this mobile work must not be treated as release-ready.

## Multi-device playback integration

### Phase 0: preflight — passed, live verification NOT RUN

- Desktop reference is clean at `0c8a85451b020938bf89f096c16e2e3ed9357da9`,
  at or after the known baseline.
- Read desktop `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md`, `DESIGN.md`,
  `LIVE_TEST_RUNBOOK.md`, `PROGRESS.md`, migrations 0006/0007 and portable
  source. Confirmed only `playback_request` and `playback_topic_ok` are granted
  to `authenticated`; receipt has no payload; private topic predicate is scoped
  to live same-account playback registration.
- Copied `MOBILE_HANDOFF.md`, `MOBILE_PROMPT.md` and `mobile-handoff/` from the
  desktop project because they were absent. All seven portable source files
  compare byte-for-byte to their desktop sources. They typecheck under the
  mobile TypeScript configuration.
- No live API request was made. The backend migration state is not independently
  verified; all cross-device acceptance remains provisional.

### Phase 1: mobile audit — complete

- Audit and file-level integration plan: [MOBILE_PLAN.md](./MOBILE_PLAN.md).
- Baseline: TypeScript PASS; lint 0 errors / 87 warnings; Jest 10 suites / 48
  tests PASS. Existing native module lacks ownership fencing and native lease
  cutoff. Existing account Auth flow/client and app audio engine will be reused.
- Changed this phase: `MOBILE_PLAN.md`, this progress log and `README.md`; copied
  handoff documents and source bundle. No runtime/backend/desktop code changed.
- Next: implement the mobile RPC/private-Realtime adapter and lifecycle; use
  simulated transport only. Keep all changes phase-scoped and commit after each
  completed phase. iOS native compilation is unavailable on this Windows host.

### Provisional verification gate

- Live backend, Cron, token refresh against deployed Auth, cross-account denial,
  Realtime, physical Android/iOS audio, lock-screen/focus/interruption behavior,
  takeover/expiry and real restart scenarios remain NOT RUN.
- Playback-only registration removal does not sign out Supabase Auth; do not
  label it “Log out”. Preserve this limitation in UI and docs.

- [x] **Task 1 — Modular Components & Theme Tokens**
  - Expanded `src/theme/tokens.ts` (`SHADOWS`, `TYPOGRAPHY`, `MOTION`) & `src/theme/index.ts`.
  - Built `src/components/ui/` (`Button`, `IconButton`, `Chip`, `Skeleton`, `Slider`, `Surface`, `Text`).
  - Built memoized `src/components/cards/` (`SongCard`, `PlaylistCard`, `ArtistCard`, `AlbumCard`, `GenreCard`, `SongRow`) with `expo-image` memory+disk caching and `>=44pt` touch targets.
  - Built `src/components/layout/` (`ScreenHeader`, `SectionHeader`) and kept `src/components/Cards.tsx` backwards-compatible.
  - Added Reanimated + BlurView Jest mocks in `__tests__/setup.ts`.
  - Documented components in `COMPONENTS.md`.
- [x] **Task 5 — Dynamic Theme from Cover Art (`DynamicThemeProvider` + Settings toggles)**
  - Added WCAG 2.1 contrast normalizer utilities in `src/theme/colorContrast.ts` (`contrastRatio`, `ensureContrastRgb`, `computeDynamicColors`).
  - Added `DynamicThemeProvider` + `useDynamicTheme()` in `src/theme/DynamicThemeProvider.tsx` backed by cached native artwork extraction (`useCoverRead`/`coverPalette`) and Reanimated 480ms transitions.
  - Added persisted `dynamicTheme` and `dynamicThemeIntensity` settings in `src/store/settings.ts` and controls in `src/screens/SettingsScreen.tsx`.
  - Wrapped root tree in `App.tsx` with `DynamicThemeProvider`.
- [x] **Task 3 — Hero Section (`AccordionGallery` + `CarouselGallery` + `HeroSection`)**
  - Built Reanimated 4 + Gesture Handler `AccordionGallery` with spring width transitions, image parallax, gradient scrim overlay, haptic feedback, swipe L/R, and responsive panel count for tablets/landscape.
  - Built Reanimated 4 `CarouselGallery` with centered enlarged active card and tilted/scaled neighboring cards.
  - Built `HeroSection` exposing `variant?: "accordion" | "carousel"` and `autoplayOnSelect`, handling loading skeletons, empty state, error state, and pagination indicators.
- [x] **Task 2 — Modular Home Screen Sections + `HOME_SECTIONS` config array**
  - Created 15 independent section files under `src/components/sections/` (`HorizontalShelf`, `GreetingHeaderSection`, `HomeHeroSection`, `QuickPicksSection`, `RecommendedForYouSection`, `YourPlaylistsSection`, `RecentlyPlayedSection`, `BecauseYouListenedToSection`, `NewReleasesSection`, `TrendingSection`, `TopArtistsSection`, `BrowseByGenreMoodSection`, `FavoritesSection`, `DownloadsSection`, `YtmDiscoverSection`).
  - Replaced monolithic `HomeScreen.tsx` with `HOME_SECTIONS` config-driven rendering + dynamic cover wash gradient + pull-to-refresh.
  - All horizontal lists virtualized via `FlatList` with `getItemLayout` where fixed-width and `expo-image` memory+disk caching.
- [x] **Task 4 — Floating Tab Bar, Floating Mini Player, `AppShell`, `useFloatingInsets`**
  - Added `src/hooks/useFloatingInsets.ts` tracking safe areas, active track state, and keyboard visibility.
  - Built detached `FloatingTabBar` (`expo-blur` on iOS, translucent fallback on Android, Reanimated spring indicator pill) and `FloatingMiniPlayer` (animated enter/collapse, subtle dynamic cover border glow, tap/swipe-up to expand Full Player, swipe L/R skip, progress bar).
  - Built `AppShell`, integrated with `RootNavigator.tsx` & `PlayerBar.tsx` (preserving Tablet 3-column bar), and wired `contentBottomPadding` across all scrollable screens.
- [x] **Task 6 — Final Polish, Performance Audit & Build/Test Verification**
  - Guarded nested press handlers (`e?.stopPropagation?.()`), verified >=44pt touch targets, memoized cards, Reanimated UI-thread animations, and dynamic WCAG contrast math.
  - Added `__tests__/uiUpgrade.test.tsx` covering dynamic cover theme contrast math, `HeroSection` variants & states, `FloatingTabBar`, `FloatingMiniPlayer`, and Home sections.
  - Verified `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm test` (10 suites, 48/48 tests passing), iOS autolinking resolution (`expo-modules-autolinking resolve --platform ios`), and Android debug APK build (`BUILD SUCCESSFUL`).
