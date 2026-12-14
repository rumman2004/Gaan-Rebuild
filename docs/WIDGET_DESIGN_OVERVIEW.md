# GAAN Mobile Widgets: Design and Implementation Overview

This document maps the current mobile player widget code and data flow so the layouts can be redesigned with clear, platform-aware specifications.

## Current widget

The app currently registers one widget, `GaanPlayer`, on iOS and Android. It shows the current track, artist, cover art, playback progress, GAAN wordmark treatment, and previous / play-pause / next controls. It does not currently show lyrics, a queue, seek controls, or multiple widget styles as separately selectable widgets.

## Source files

| File | Responsibility |
| --- | --- |
| [`src/widgets/GaanPlayerWidget.ios.tsx`](src/widgets/GaanPlayerWidget.ios.tsx) | SwiftUI-based widget views for iOS small, medium, and large families. |
| [`src/widgets/GaanPlayerWidget.android.tsx`](src/widgets/GaanPlayerWidget.android.tsx) | Jetpack Compose-based Android widget layout. |
| [`src/widgets/types.ts`](src/widgets/types.ts) | Shared snapshot shape and initial empty-state values. |
| [`src/services/widgets.ts`](src/services/widgets.ts) | Connects player state to the native widget, copies artwork to shared storage, and handles button actions. |
| [`app.config.ts`](app.config.ts) | Registers the widget name, display name, supported sizes, initial layouts, and Android minimum dimensions. |
| [`App.tsx`](App.tsx) | Starts the widget bridge after the audio/player engine boots. |

## Data available to the design

`GaanPlayerWidgetProps` in `src/widgets/types.ts` contains:

| Property | Type | Meaning |
| --- | --- | --- |
| `title` | `string` | Current track title, or onboarding text when there is no track. |
| `artist` | `string` | Track artist, or supporting empty-state text. |
| `artworkUri` | `string` | URI to artwork copied into the widget-accessible shared directory. Empty when unavailable. |
| `playing` | `boolean` | Whether the player is currently playing. |
| `position` | `number` | Playback position in seconds, published in 5-second buckets. |
| `duration` | `number` | Track duration in seconds. |

The UI calculates progress as `position / duration`, clamped between 0 and 1. A widget redesign should tolerate blank artwork, long titles, unknown duration, and the initial no-track state.

## Current visual treatment

### iOS

- Uses `@expo/ui/swift-ui` primitives.
- Supports `systemSmall`, `systemMedium`, and `systemLarge`.
- Small: vertical layout with brand header, 48 pt cover art, title/artist, and three transport buttons.
- Medium: horizontal cover and metadata/control column, with 72 pt cover art.
- Large: decorative double-circle record motif, 82 pt artwork centered in the record, metadata, progress, and transport controls.
- Uses a hard-coded `#211522` widget background. Text responds to the widget color scheme, but the background does not.
- Current accent is pink `#FF63A5`; fallback artwork tile is purple `#7D2674`.

### Android

- Uses `@expo/ui/jetpack-compose` primitives.
- One responsive layout is registered, with a minimum of 220 × 120 dp and a 3 × 2 target grid size.
- Shows a 76 dp outer cover tile, GAAN header, metadata, progress bar, and transport buttons.
- The cover art itself is 44 dp inside the outer tile.
- The background and text colors are hard-coded dark-theme values (`#211522`, `#F7F2F8`, `#B9AFBC`). There is no light/dark color selection in this layout today.
- Button glyphs use text characters; iOS uses SF Symbols for transport controls.

## Playback and widget update flow

1. `App.tsx` calls `startWidgetBridge()` after the player engine boots.
2. `src/services/widgets.ts` checks that the native `ExpoWidgets` module exists before loading the widget package. Older app binaries can therefore continue without the native widget feature.
3. The bridge reads the current track and player state from the Zustand player store.
4. Artwork is copied/downloaded into `widgetsDirectory`, making it available to native widget rendering.
5. The bridge publishes a snapshot and subscribes to player state changes.
6. Track changes, play/pause changes, and progress bucket changes refresh the widget. Position is rounded down to a 5-second interval to avoid excessive widget refreshes.
7. Tapping previous, toggle, or next sends a native interaction event back to the bridge, which invokes the matching player action.

## Design constraints and opportunities

- Widgets are glanceable surfaces. Keep the track title and play/pause action visually primary; use title truncation and a clear empty state.
- Design iOS small, medium, and large layouts separately. The small family has much less room than the large record-inspired view.
- Android widget sizing is launcher-dependent. Keep critical content within the configured minimum dimensions and allow text to truncate cleanly.
- Keep action targets aligned with the bridge targets: `previous`, `toggle`, and `next`.
- Artwork is supplied as a URI, not a bundled image. Include a fallback visual for empty or unavailable artwork.
- Playback position is only refreshed every five seconds; avoid visual treatments that imply frame-level progress precision.
- Current colors and brand marks are inline in the component files. A design system pass should centralize or consistently define color tokens across both platforms.
- The current config supports one widget family entry named `GaanPlayer`; adding another distinct widget requires a new registration and corresponding implementation.
- Lyrics, queue browsing, seek gestures, and widget configuration controls are not currently part of the data model or bridge.

## Suggested design handoff checklist

For each proposed widget, specify:

1. Platform and size/family.
2. Layout hierarchy and alignment.
3. Artwork dimensions, shape, and fallback.
4. Typography sizes, weights, truncation, and contrast for light and dark surfaces.
5. Exact controls and their action targets.
6. Empty, loading/unavailable artwork, paused, and playing states.
7. Background, accent, and surface colors with accessible contrast.
8. Minimum size behavior and what can disappear first when space is constrained.

Use the platform source files above as the implementation starting point; the shared props and service bridge define the data and actions available to the design.
