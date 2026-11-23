import { PlayerAPI, PlayerEventBase } from 'bitmovin-player';
import { PlayerUtils } from '../../utils/PlayerUtils';
import { initialPlayerViewState, PlayerViewState } from './PlayerViewState';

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

  constructor(player: PlayerAPI) {
    this.player = player;

    const PlayerEvent = player.exports.PlayerEvent;
    const refresh = () => this.refresh();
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
   * Recomputes the state from the player and notifies listeners if anything changed.
   */
  refresh(): void {
    const next = this.computeState();
    const changed = (Object.keys(next) as (keyof PlayerViewState)[]).some(key => next[key] !== this.state[key]);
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
    if (player.getSource() == null) {
      return { ...initialPlayerViewState };
    }

    const isLive = player.isLive();
    const currentTime = PlayerUtils.getCurrentTimeRelativeToSeekableRange(player);
    const duration = isLive ? 0 : player.getDuration();
    const timeShiftAvailable = PlayerUtils.isTimeShiftAvailable(player);

    return {
      playback: getPlayback(player),
      stalled: player.isStalled(),
      isLive,
      timeShiftAvailable,
      currentTime,
      duration: duration > 0 && isFinite(duration) ? duration : 0,
      timeShift: isLive ? player.getTimeShift() : 0,
      maxTimeShift: timeShiftAvailable ? player.getMaxTimeShift() : 0,
      bufferedUntil: isLive ? 0 : currentTime + (player.getVideoBufferLength() || 0),
    };
  }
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
