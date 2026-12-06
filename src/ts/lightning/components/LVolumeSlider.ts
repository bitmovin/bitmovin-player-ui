import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LPointerTarget } from '../input/LPointerTarget';
import { VolumeTransition } from '../../utils/VolumeController';
import { BrowserUtils } from '../../utils/BrowserUtils';

const MARKER_HOVER_SCALE = 1.3;

/**
 * Volume slider styled like the standard skin's: a translucent bar filled up to the volume, with a marker in the
 * highlight color. It only takes mouse and touch input; arrow keys pass it by, like the TV layout of the HTML UI, which
 * leaves volume to the mute button and the remote's own volume keys.
 *
 * Like the HTML UI's slider, it stays hidden on mobile devices and where the browser does not allow changing the
 * volume, e.g. iOS.
 */
export class LVolumeSlider extends LComponent implements LPointerTarget {
  readonly hitPadding: number;
  /** Whether the slider is shown at all; fixed for the session. */
  readonly available: boolean;
  private readonly actions: PlayerActions;
  private readonly level: INode;
  private readonly marker: INode;
  private volume = 0;
  private transition: VolumeTransition | null = null;
  /** Volume under the dragging pointer, shown instead of the player's while the drag lasts. */
  private dragVolume = 0;

  /**
   * @param rowHeight height of the button row; the slider takes pointer input over its full height
   */
  constructor(context: LComponentContext, parent: INode, actions: PlayerActions, rowHeight: number) {
    const { theme } = context;
    super(context, { w: theme.volumeSliderWidth, h: theme.volumeSliderMarkerSize, parent });
    this.actions = actions;
    this.hitPadding = (rowHeight - theme.volumeSliderMarkerSize) / 2;
    this.available = !BrowserUtils.isMobile && isVolumeControlAvailable();

    const track = this.stage.createNode({
      y: (theme.volumeSliderMarkerSize - theme.seekBarHeight) / 2,
      w: theme.volumeSliderWidth,
      h: theme.seekBarHeight,
      color: theme.colorTrack,
      parent: this.node,
    });
    this.level = this.stage.createNode({ w: 0, h: theme.seekBarHeight, color: theme.colorAccent, parent: track });
    this.marker = this.stage.createNode({
      y: theme.volumeSliderMarkerSize / 2,
      w: theme.volumeSliderMarkerSize,
      h: theme.volumeSliderMarkerSize,
      mount: 0.5,
      color: theme.colorAccent,
      shader: this.stage.createRoundedShader(theme.volumeSliderMarkerSize / 2),
      parent: this.node,
    });

    if (!this.available) {
      this.node.alpha = 0;
    }
  }

  update(state: Readonly<PlayerViewState>): void {
    this.volume = state.volume;
    this.render();
  }

  onPointerHover(hovered: boolean): void {
    this.marker.scale = hovered || this.transition ? MARKER_HOVER_SCALE : 1;
  }

  onPointerDown(x: number): boolean {
    if (!this.available) {
      return false;
    }
    this.transition = this.actions.startVolumeChange();
    this.dragTo(x);
    return true;
  }

  onPointerMove(x: number): void {
    if (this.transition) {
      this.dragTo(x);
    }
  }

  onPointerUp(x: number): void {
    if (!this.transition) {
      return;
    }
    this.dragVolume = this.toVolume(x);
    this.transition.finish(this.dragVolume);
    this.transition = null;
    this.render();
  }

  release(): void {
    // A drag cut short by a UI switch still leaves the player at a consistent volume
    this.transition?.finish(this.dragVolume);
    this.transition = null;
    super.release();
  }

  private dragTo(x: number): void {
    this.dragVolume = this.toVolume(x);
    this.transition.update(this.dragVolume);
    this.render();
  }

  private toVolume(x: number): number {
    const fraction = Math.min(1, Math.max(0, x / this.theme.volumeSliderWidth));
    return Math.round(fraction * 100);
  }

  private render(): void {
    const volume = this.transition ? this.dragVolume : this.volume;
    const x = (volume / 100) * this.theme.volumeSliderWidth;
    this.level.w = x;
    this.marker.x = x;
  }
}

/**
 * Probes a detached video element, because some browsers ignore volume changes, e.g. iOS, where only the hardware
 * buttons change the volume. Probing the player's own element could unmute and so pause a muted autoplay.
 */
function isVolumeControlAvailable(): boolean {
  const video = document.createElement('video');
  video.volume = 0.7;
  return video.volume !== 1;
}
