import { Directory, File } from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import { usePlayer, type PlayerState } from "../store/player";
import type { Track } from "../types";
import { resolveArtworkUri } from "../utils/artwork";
import type { GaanPlayerWidgetProps } from "../widgets/types";

const NO_TRACK: GaanPlayerWidgetProps = {
  title: "",
  artist: "",
  artworkUri: "",
  playing: false,
  position: 0,
  duration: 0,
};

/** Registered widget names (must match `widgets[].name` in app.config.ts and createWidget). */
const WIDGET_SOURCES = new Set(["GaanTurntable", "GaanRecord", "GaanCompact"]);

let started = false;
let artworkFor: string | null = null;
let artworkUri = "";
let latestTrackId: string | null = null;
let lastSnapshotKey = "";
let sharedWidgetsDirectory: string | null = null;
let updateWidgetSnapshot: ((props: GaanPlayerWidgetProps) => void) | null = null;

function getCurrentTrack(state: PlayerState): Track | null {
  return state.queue[state.index] ?? null;
}

async function makeArtworkAvailable(track: Track): Promise<string> {
  const source = resolveArtworkUri(track.thumb, 544);
  if (!source || !sharedWidgetsDirectory) return "";

  const directory = new Directory(sharedWidgetsDirectory);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  const fileName = `${track.id.replace(/[^a-z0-9_-]/gi, "_").slice(0, 80)}.jpg`;
  const destination = new File(directory, fileName);
  if (destination.exists) return destination.uri;

  if (/^https?:\/\//i.test(source)) {
    return (await File.downloadFileAsync(source, destination, { idempotent: true })).uri;
  }
  if (/^file:\/\//i.test(source)) {
    await new File(source).copy(destination, { overwrite: true });
    return destination.uri;
  }
  return "";
}

function publish(state: PlayerState, force = false): void {
  const track = getCurrentTrack(state);
  const id = track?.id ?? null;
  if (id !== latestTrackId) {
    latestTrackId = id;
    artworkFor = null;
    artworkUri = "";
    if (track) {
      const requestedTrack = track;
      void makeArtworkAvailable(requestedTrack).then((uri) => {
        if (latestTrackId !== requestedTrack.id) return;
        artworkFor = requestedTrack.id;
        artworkUri = uri;
        publish(usePlayer.getState(), true);
      }).catch(() => undefined);
    }
  }

  const position = Math.floor(Math.max(0, state.position) / 5) * 5;
  const props: GaanPlayerWidgetProps = track
    ? {
        title: track.title,
        artist: track.artist,
        artworkUri: artworkFor === track.id ? artworkUri : "",
        playing: state.playing,
        position,
        duration: state.duration || track.duration || 0,
      }
    : NO_TRACK;

  const key = JSON.stringify(props);
  if (!force && key === lastSnapshotKey) return;
  lastSnapshotKey = key;
  try {
    updateWidgetSnapshot?.(props);
  } catch {
    // Native widget support becomes available after the development build is installed.
  }
}

export function startWidgetBridge(): void {
  if (started) return;
  started = true;

  void initializeWidgetBridge();
}

async function initializeWidgetBridge(): Promise<void> {
  // Keep older development builds usable until they are rebuilt with expo-widgets.
  if (!requireOptionalNativeModule("ExpoWidgets")) return;

  try {
    const [
      { addUserInteractionListener, widgetsDirectory },
      { default: turntable },
      { default: record },
      { default: compact },
    ] = await Promise.all([
      import("expo-widgets"),
      import("../widgets/GaanTurntableWidget"),
      import("../widgets/GaanRecordWidget"),
      import("../widgets/GaanCompactWidget"),
    ]);
    sharedWidgetsDirectory = widgetsDirectory;

    const widgets = [turntable, record, compact];
    updateWidgetSnapshot = (props) => {
      // One widget failing must not stop the others from updating.
      for (const widget of widgets) {
        try {
          widget.updateSnapshot(props);
        } catch {
          // ignore; retried on the next snapshot
        }
      }
    };

    addUserInteractionListener((event) => {
      if (!WIDGET_SOURCES.has(event.source)) return;
      const player = usePlayer.getState();
      switch (event.target) {
        case "toggle":
          player.toggle();
          break;
        case "previous":
          player.prev();
          break;
        case "next":
          player.next(true);
          break;
      }
    });
  } catch {
    return;
  }

  publish(usePlayer.getState(), true);

  usePlayer.subscribe((state, previous) => {
    const trackChanged = getCurrentTrack(state)?.id !== getCurrentTrack(previous)?.id;
    const playbackChanged = state.playing !== previous.playing;
    const progressBucketChanged = Math.floor(state.position / 5) !== Math.floor(previous.position / 5);
    if (trackChanged || playbackChanged || progressBucketChanged) publish(state, trackChanged || playbackChanged);
  });
}