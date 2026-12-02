let allowed = true;

/** Gate used by the multi-device playback coordinator before any local native audio starts. */
export function playbackAudioAllowed(): boolean {
  return allowed;
}

export function setPlaybackAudioAllowed(value: boolean): void {
  allowed = value;
}
