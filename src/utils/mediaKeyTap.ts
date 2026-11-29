/**
 * Headset / hardware media-key double-tap recognizer — ported verbatim from SOURCE src/lib/media-key-tap.ts.
 */
export const MEDIA_KEY_DOUBLE_TAP_MS = 500;

export type MediaPlayPauseKind = "play" | "pause";

export interface MediaKeyTapDeps {
  schedule(fn: () => void, ms: number): () => void;
}

export interface MediaKeyTapHandlers {
  single(kind: MediaPlayPauseKind): void;
  multi(): void;
}

export interface MediaKeyTap {
  press(kind: MediaPlayPauseKind): void;
  cancelPending(): void;
}

export function createMediaKeyTap(deps: MediaKeyTapDeps, handlers: MediaKeyTapHandlers): MediaKeyTap {
  let count = 0;
  let lastKind: MediaPlayPauseKind = "pause";
  let cancel: (() => void) | null = null;

  const settle = (): void => {
    cancel = null;
    const n = count;
    count = 0;
    if (n === 1) handlers.single(lastKind);
    else if (n > 1) handlers.multi();
  };

  return {
    press(kind) {
      count += 1;
      lastKind = kind;
      cancel?.();
      cancel = deps.schedule(settle, MEDIA_KEY_DOUBLE_TAP_MS);
    },
    cancelPending() {
      if (cancel) {
        cancel();
        cancel = null;
        count = 0;
      }
    },
  };
}
