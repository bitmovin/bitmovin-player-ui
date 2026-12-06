import { PlayerAPI } from 'bitmovin-player';
import { PlayerUtils } from '../../utils/PlayerUtils';
import { VolumeController, VolumeTransition } from '../../utils/VolumeController';
import { PlayerStore } from './PlayerStore';

/**
 * The only place where the Lightning UI changes player state. Components express intents here instead of calling the
 * player directly.
 */
export class PlayerActions {
  private readonly player: PlayerAPI;
  private readonly store: PlayerStore;
  // Shares the HTML UI's mute and volume rules: unmuting restores the last volume, and a slider at 0 mutes
  private readonly volumeController: VolumeController;

  constructor(player: PlayerAPI, store: PlayerStore) {
    this.player = player;
    this.store = store;
    this.volumeController = new VolumeController(player);
  }

  release(): void {
    this.volumeController.release();
  }

  togglePlay(): void {
    if (this.player.isPlaying()) {
      this.player.pause('ui');
    } else {
      this.player.play('ui');
    }
  }

  /**
   * Seeks to a position on the seek bar.
   * @param fraction position in `[0, 1]`; for live streams `1` is the live edge
   */
  seekToFraction(fraction: number): void {
    const state = this.store.getState();
    const target = Math.min(1, Math.max(0, fraction));

    if (state.isLive) {
      if (state.timeShiftAvailable) {
        this.player.timeShift(state.maxTimeShift * (1 - target), 'ui');
      }
    } else if (state.duration > 0) {
      const seekableRangeStart = PlayerUtils.getSeekableRangeStart(this.player, 0);
      this.player.seek(seekableRangeStart + target * state.duration, 'ui');
    }
  }

  toggleMute(): void {
    this.volumeController.toggleMuted();
  }

  /**
   * Starts a volume change from the volume slider. Update it while dragging and finish it on release; finishing at
   * `0` mutes and keeps the previous volume for unmuting.
   */
  startVolumeChange(): VolumeTransition {
    return this.volumeController.startTransition();
  }

  toggleFullscreen(): void {
    const ViewMode = this.player.exports.ViewMode;
    this.player.setViewMode(this.store.getState().fullscreen ? ViewMode.Inline : ViewMode.Fullscreen);
  }

  /**
   * Shows the given subtitle track only, or turns subtitles off.
   * @param id the subtitle track id, or `null` for off
   */
  selectSubtitle(id: string | null): void {
    if (id !== null) {
      // Exclusive: the player disables every other subtitle track
      this.player.subtitles.enable(id, true);
      return;
    }
    this.store
      .getState()
      .subtitles.filter(track => track.selected)
      .forEach(track => this.player.subtitles.disable(track.id));
  }

  selectAudio(id: string): void {
    this.player.setAudio(id);
  }
}
