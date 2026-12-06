import { IAnimationController, INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { LightningIcons } from '../theme/LightningIcons';

const HIDDEN_SCALE = 2;

/**
 * Large play icon in the center while playback is not running, like the skin's HugePlaybackToggleButton. It fades in
 * from twice its size and fades out growing to twice its size when playback starts.
 */
export class LHugePlayButton extends LComponent {
  private readonly icon: INode;
  private animation: IAnimationController | null = null;
  private shown = false;

  constructor(context: LComponentContext, parent: INode) {
    const { theme } = context;
    super(context, { w: theme.hugePlayButtonSize, h: theme.hugePlayButtonSize, mount: 0.5, parent });

    this.icon = this.stage.createNode({
      x: theme.hugePlayButtonSize / 2,
      y: theme.hugePlayButtonSize / 2,
      w: theme.hugePlayIconSize,
      h: theme.hugePlayIconSize,
      mount: 0.5,
      alpha: 0,
      src: LightningIcons.play,
      imageType: 'svg',
      color: theme.colorPrimary,
      parent: this.node,
    });
  }

  /**
   * Centers the button; called when the stage size changes.
   */
  layout(width: number, height: number): void {
    this.node.x = width / 2;
    this.node.y = height / 2;
  }

  update(state: Readonly<PlayerViewState>): void {
    const show = state.playback === 'prepared' || state.playback === 'paused';
    if (show === this.shown) {
      return;
    }

    this.shown = show;
    this.animation?.stop();
    if (show) {
      this.icon.scale = HIDDEN_SCALE;
    }
    const scale = show ? 1 : HIDDEN_SCALE;
    // `scale` is only a setter shortcut; the animation system needs the individual axes
    this.animation = this.icon
      .animate(
        { alpha: show ? 1 : 0, scaleX: scale, scaleY: scale },
        { duration: this.theme.animationDurationMs, easing: show ? 'ease-out' : 'ease-in', stopMethod: false },
      )
      .start();
  }

  release(): void {
    this.animation?.stop();
    super.release();
  }
}
