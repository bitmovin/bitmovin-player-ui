import { PlayerAPI, PlayerEventBase, Thumbnail } from 'bitmovin-player';
import { PlayerUtils } from '../../utils/PlayerUtils';
import { initialPlayerViewState, PlayerViewState, TrackOption } from './PlayerViewState';

export type PlayerViewStateListener = (state: Readonly<PlayerViewState>) => void;

/**
 * Observes the player and exposes a {@link PlayerViewState} snapshot. Listeners are only notified when a value
 * actually changed, so frequent events like TimeChanged do not cause redundant scene updates.
 */
export class PlayerStore {
  private readonly player: PlayerAPI;
  private readonly playerListeners: [string, (event: PlayerEventBase) => void][] = [];
  private readonly listeners: PlayerViewStateListener[] = [];
  private state: PlayerViewState = { ...initialPlayerViewState };
  private buffering = false;

  constructor(player: PlayerAPI) {
    this.player = player;

    const PlayerEvent = player.exports.PlayerEvent;
    const refresh = () => this.refresh();
    this.buffering = player.isStalled();
    const setBuffering = (buffering: boolean) => () => {
      this.buffering = buffering;
      this.refresh();
    };
    // Like the HTML UI's BufferingOverlay, seeks only count while playing, so paused seeks show no loader
    const setBufferingIfPlaying = () => {
      if (player.isPlaying()) {
        setBuffering(true)();
      }
    };
    const bufferingEvents = [
      [PlayerEvent.StallStarted, setBuffering(true)],
      [PlayerEvent.Play, setBuffering(true)],
      [PlayerEvent.Seek, setBufferingIfPlaying],
      [PlayerEvent.TimeShift, setBufferingIfPlaying],
      [PlayerEvent.StallEnded, setBuffering(false)],
      [PlayerEvent.Playing, setBuffering(false)],
      [PlayerEvent.Paused, setBuffering(false)],
      [PlayerEvent.Seeked, setBuffering(false)],
      [PlayerEvent.TimeShifted, setBuffering(false)],
      [PlayerEvent.SourceUnloaded, setBuffering(false)],
    ] as const;
    bufferingEvents.forEach(([event, callback]) => {
      player.on(event, callback);
      this.playerListeners.push([event, callback]);
    });
    [
      PlayerEvent.Ready,
      PlayerEvent.SourceLoaded,
      PlayerEvent.SourceUnloaded,
      PlayerEvent.Play,
      PlayerEvent.Playing,
      PlayerEvent.Paused,
      PlayerEvent.PlaybackFinished,
      PlayerEvent.TimeChanged,
      PlayerEvent.Seeked,
      PlayerEvent.TimeShifted,
      PlayerEvent.StallStarted,
      PlayerEvent.StallEnded,
      // Introduced with player 8.19; also signals a live stream turning into VOD
      PlayerEvent.DurationChanged,
      PlayerEvent.Muted,
      PlayerEvent.Unmuted,
      PlayerEvent.VolumeChanged,
      PlayerEvent.ViewModeChanged,
      PlayerEvent.SubtitleAdded,
      PlayerEvent.SubtitleRemoved,
      PlayerEvent.SubtitleEnabled,
      PlayerEvent.SubtitleDisabled,
      PlayerEvent.AudioAdded,
      PlayerEvent.AudioRemoved,
      PlayerEvent.AudioChanged,
    ]
      .filter(event => event != null)
      .forEach(event => {
        player.on(event, refresh);
        this.playerListeners.push([event, refresh]);
      });

    this.refresh();
  }

  getState(): Readonly<PlayerViewState> {
    return this.state;
  }

  /**
   * Registers a listener that is called immediately with the current state and on every change.
   * @returns a function that unsubscribes the listener
   */
  subscribe(listener: PlayerViewStateListener): () => void {
    this.listeners.push(listener);
    listener(this.state);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index > -1) {
        this.listeners.splice(index, 1);
      }
    };
  }

  /**
   * Thumbnail for a seek bar position, using the same time mapping as the HTML SeekBarLabel.
   * @param fraction seek bar position in `[0, 1]`; for live streams `1` is the live edge
   * @returns the thumbnail, or `null` when the source has no thumbnail track
   */
  getThumbnailAt(fraction: number): Thumbnail | null {
    const player = this.player;
    if (player.getSource() == null) {
      return null;
    }

    if (player.isLive()) {
      const maxTimeShift = player.getMaxTimeShift();
      const targetTimeShift = maxTimeShift - maxTimeShift * fraction;
      // Live thumbnails are looked up by wall-clock time, not by time shift offset
      const liveEdgeTime = player.getCurrentTime() - player.getTimeShift();
      return player.getThumbnail(liveEdgeTime + targetTimeShift) ?? null;
    }

    const seekableRangeStart = PlayerUtils.getSeekableRangeStart(player, 0);
    return player.getThumbnail(seekableRangeStart + player.getDuration() * fraction) ?? null;
  }

  /**
   * Recomputes the state from the player and notifies listeners if anything changed.
   */
  refresh(): void {
    const next = this.computeState();
    const changed = (Object.keys(next) as (keyof PlayerViewState)[]).some(
      key => !isSameValue(next[key], this.state[key]),
    );
    if (!changed) {
      return;
    }

    this.state = next;
    this.listeners.slice().forEach(listener => listener(next));
  }

  release(): void {
    this.playerListeners.forEach(([event, callback]) => this.player.off(event as any, callback));
    this.playerListeners.length = 0;
    this.listeners.length = 0;
  }

  private computeState(): PlayerViewState {
    const player = this.player;
    const ViewMode = player.exports.ViewMode;
    // Volume and view mode apply to the player itself, so they are tracked even without a source
    const muted = player.isMuted();
    const volume = muted ? 0 : player.getVolume();
    const playerWide = {
      muted: muted || volume === 0,
      volume,
      fullscreen: player.getViewMode() === ViewMode.Fullscreen,
      fullscreenAvailable: player.isViewModeAvailable(ViewMode.Fullscreen),
    };
    if (player.getSource() == null) {
      return { ...initialPlayerViewState, ...playerWide };
    }

    const isLive = player.isLive();
    const currentTime = PlayerUtils.getCurrentTimeRelativeToSeekableRange(player);
    const duration = isLive ? 0 : player.getDuration();
    const timeShiftAvailable = PlayerUtils.isTimeShiftAvailable(player);

    return {
      playback: getPlayback(player),
      buffering: this.buffering,
      isLive,
      timeShiftAvailable,
      currentTime,
      duration: duration > 0 && isFinite(duration) ? duration : 0,
      timeShift: isLive ? player.getTimeShift() : 0,
      maxTimeShift: timeShiftAvailable ? player.getMaxTimeShift() : 0,
      bufferedUntil: isLive ? 0 : currentTime + (player.getVideoBufferLength() || 0),
      ...playerWide,
      subtitles: getSubtitleOptions(player),
      audioTracks: getAudioOptions(player),
    };
  }
}

function getSubtitleOptions(player: PlayerAPI): TrackOption[] {
  return (player.subtitles?.list() ?? []).map(track => {
    const label = track.label || track.lang || track.id;
    return {
      id: track.id,
      // In-stream captions usually share the language label with a subtitle track, so name the channel too
      label: track.kind === 'captions' && label !== track.id ? `${label} (${track.id})` : label,
      selected: track.enabled,
    };
  });
}

function getAudioOptions(player: PlayerAPI): TrackOption[] {
  const activeId = player.getAudio()?.id;
  return (player.getAvailableAudio() ?? []).map(track => ({
    id: track.id,
    label: track.label || track.lang || track.id,
    selected: track.id === activeId,
  }));
}

/**
 * Track lists are rebuilt on every refresh, so they are compared by content rather than by reference.
 */
function isSameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return a === b;
}

function getPlayback(player: PlayerAPI): PlayerViewState['playback'] {
  switch (PlayerUtils.getState(player)) {
    case PlayerUtils.PlayerState.Finished:
      return 'finished';
    case PlayerUtils.PlayerState.Playing:
      return 'playing';
    case PlayerUtils.PlayerState.Paused:
      return 'paused';
    case PlayerUtils.PlayerState.Prepared:
      return 'prepared';
    default:
      return 'idle';
  }
}
