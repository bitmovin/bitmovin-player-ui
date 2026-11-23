import { IAnimationController, INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { LightningIcons } from '../theme/LightningIcons';

const SIZE = 120;

/**
 * Spinning loader in the center of the stage while the player is stalled.
 */
export class LBufferingIndicator extends LComponent {
  private readonly spinner: INode;
  private spin: IAnimationController | null = null;

  constructor(context: LComponentContext, parent: INode) {
    super(context, { w: SIZE, h: SIZE, mount: 0.5, alpha: 0, parent });

    this.spinner = this.stage.createNode({
      w: SIZE,
      h: SIZE,
      pivot: 0.5,
      src: LightningIcons.loader,
      imageType: 'svg',
      color: this.theme.colorPrimary,
      parent: this.node,
    });
  }

  /**
   * Centers the indicator; called when the stage size changes.
   */
  layout(width: number, height: number): void {
    this.node.x = width / 2;
    this.node.y = height / 2;
  }

  update(state: Readonly<PlayerViewState>): void {
    if (state.stalled && !this.spin) {
      this.spinner.rotation = 0;
      this.spin = this.spinner.animate({ rotation: Math.PI * 2 }, { duration: 1000, loop: true }).start();
      this.show();
    } else if (!state.stalled && this.spin) {
      this.spin.stop();
      this.spin = null;
      this.hide();
    }
  }

  release(): void {
    this.spin?.stop();
    super.release();
  }
}
