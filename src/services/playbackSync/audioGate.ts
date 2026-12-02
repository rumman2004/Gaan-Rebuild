let allowed = true;
let resumeValidator: (() => boolean) | null = null;

/** Gate used by the multi-device playback coordinator before any local native audio starts. */
export function playbackAudioAllowed(): boolean {
  return allowed;
}

export function setPlaybackAudioAllowed(value: boolean): void {
  allowed = value;
}

export function setPlaybackResumeValidator(validator: (() => boolean) | null): void {
  resumeValidator = validator;
}

export function canResumePlaybackAudio(): boolean {
  return allowed && (resumeValidator?.() ?? true);
}
