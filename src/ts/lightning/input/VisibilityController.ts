import { Timeout } from '../../utils/Timeout';
import { Action, Direction } from '../../spatialnavigation/types';
import { PlayerViewState } from '../state/PlayerViewState';

export type HoldReason = 'panel' | 'pointer';

export interface Hideable {
  show(): void;
  hide(): void;
}

/**
 * Hides the controls after a period without input while playing, and keeps them visible otherwise. Meant to run as
 * the first {@link FocusManager} interceptor: the first key press on hidden controls only reveals them, as TV users
 * expect, and Back hides visible controls.
 */
export class VisibilityController {
  private readonly target: Hideable;
  private readonly hideTimeout: Timeout;
  private visible = true;
  private playing = false;
  private readonly holds = new Set<HoldReason>();

  constructor(target: Hideable, autoHideDelayMs: number) {
    this.target = target;
    this.hideTimeout = new Timeout(autoHideDelayMs, () => this.setVisible(false));
  }

  get isVisible(): boolean {
    return this.visible;
  }

  readonly handleInput = (input: Direction | Action): boolean => {
    if (!this.visible) {
      if (input === Action.BACK) {
        // Let the host app handle Back when there is nothing to dismiss
        return false;
      }
      this.setVisible(true);
      return true;
    }

    if (input === Action.BACK && this.playing) {
      this.setVisible(false);
      return true;
    }

    this.scheduleHide();
    return false;
  };

  /**
   * Shows the controls after pointer input and restarts the auto-hide delay.
   * @returns whether the controls were hidden
   */
  reveal(): boolean {
    const wasHidden = !this.visible;
    if (wasHidden) {
      this.setVisible(true);
    } else {
      this.scheduleHide();
    }
    return wasHidden;
  }

  /**
   * Hides the controls right away during playback, e.g. when a touch user taps the video.
   */
  hideIfPlaying(): void {
    if (this.playing) {
      this.setVisible(false);
    }
  }

  /**
   * Keeps the controls visible, e.g. while a panel is open or the mouse rests on a control, and resumes auto-hiding
   * once no reason holds them anymore.
   */
  setHeld(reason: HoldReason, held: boolean): void {
    if (held) {
      this.holds.add(reason);
    } else {
      this.holds.delete(reason);
    }
    if (held) {
      this.hideTimeout.clear();
      this.setVisible(true);
    } else {
      this.scheduleHide();
    }
  }

  update(state: Readonly<PlayerViewState>): void {
    const playing = state.playback === 'playing';
    if (playing === this.playing) {
      return;
    }

    this.playing = playing;
    if (playing) {
      this.scheduleHide();
    } else {
      this.hideTimeout.clear();
      this.setVisible(true);
    }
  }

  release(): void {
    this.hideTimeout.clear();
  }

  private scheduleHide(): void {
    if (this.playing && this.holds.size === 0) {
      this.hideTimeout.start();
    }
  }

  private setVisible(visible: boolean): void {
    if (visible === this.visible) {
      return;
    }

    this.visible = visible;
    if (visible) {
      this.target.show();
      this.scheduleHide();
    } else {
      this.hideTimeout.clear();
      this.target.hide();
    }
  }
}
