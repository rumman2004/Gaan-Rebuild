# UI Upgrade Progress (`PROGRESS.md`)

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
- [ ] **Task 3 — Hero Section (`AccordionGallery` + `CarouselGallery` + `HeroSection`)**
- [ ] **Task 2 — Modular Home Screen Sections + `HOME_SECTIONS` config array**
- [ ] **Task 4 — Floating Tab Bar, Floating Mini Player, `AppShell`, `useFloatingInsets`**
- [ ] **Task 6 — Final Polish, Performance Audit & Build/Test Verification**
