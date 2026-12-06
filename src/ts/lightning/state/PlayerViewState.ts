/**
 * A selectable subtitle or audio track.
 */
export interface TrackOption {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
}

/**
 * Renderer-independent snapshot of everything the Lightning UI displays. Recomputed from player getters, so the player
 * stays the source of truth; only {@link buffering} follows player events, because no getter reports a pending play or
 * seek.
 */
export interface PlayerViewState {
  playback: 'idle' | 'prepared' | 'playing' | 'paused' | 'finished';
  /**
   * The player is waiting for data: stalled, between play and the first frame, or seeking while playing. Same events
   * as the HTML UI's BufferingOverlay.
   */
  buffering: boolean;
  isLive: boolean;
  timeShiftAvailable: boolean;
  /** VOD: current time relative to the seekable range start. Live: the raw current time. */
  currentTime: number;
  /** VOD duration in seconds, 0 when unknown or live. */
  duration: number;
  /** Live only: current time shift offset, `0` at the live edge and negative behind it. */
  timeShift: number;
  /** Live only: maximum (most negative) time shift offset, `0` when timeshift is unavailable. */
  maxTimeShift: number;
  /** VOD: position up to which video is buffered, on the same scale as {@link currentTime}. */
  bufferedUntil: number;
  /** Muted, or at volume 0; the HTML UI shows both as muted too. */
  muted: boolean;
  /** Volume in `[0, 100]` as the volume slider shows it: `0` while muted. */
  volume: number;
  fullscreen: boolean;
  fullscreenAvailable: boolean;
  /** Subtitle and caption tracks; at most one is selected, none means subtitles are off. */
  subtitles: readonly TrackOption[];
  audioTracks: readonly TrackOption[];
}

export const initialPlayerViewState: PlayerViewState = {
  playback: 'idle',
  buffering: false,
  isLive: false,
  timeShiftAvailable: false,
  currentTime: 0,
  duration: 0,
  timeShift: 0,
  maxTimeShift: 0,
  bufferedUntil: 0,
  muted: false,
  volume: 100,
  fullscreen: false,
  fullscreenAvailable: false,
  subtitles: [],
  audioTracks: [],
};

/**
 * Playback progress in `[0, 1]`. For live streams with timeshift, `1` is the live edge.
 */
export function getPlaybackFraction(state: PlayerViewState): number {
  if (state.isLive) {
    if (!state.timeShiftAvailable || state.maxTimeShift === 0) {
      return 1;
    }
    return clamp01(1 - state.timeShift / state.maxTimeShift);
  }
  return state.duration > 0 ? clamp01(state.currentTime / state.duration) : 0;
}

export function getBufferFraction(state: PlayerViewState): number {
  if (state.isLive) {
    return getPlaybackFraction(state);
  }
  return state.duration > 0 ? clamp01(state.bufferedUntil / state.duration) : 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
