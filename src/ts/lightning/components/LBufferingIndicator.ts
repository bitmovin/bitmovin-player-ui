import { IAnimationController, INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { LightningIcons } from '../theme/LightningIcons';
import { Timeout } from '../../utils/Timeout';

const SIZE = 120;
/** Like the HTML UI's BufferingOverlay: short waits, e.g. a quick seek, show no loader. */
const SHOW_DELAY_MS = 1000;

/**
 * Spinning loader in the center of the stage while the player is buffering, see {@link PlayerViewState.buffering}.
 */
export class LBufferingIndicator extends LComponent {
  private readonly spinner: INode;
  private readonly showDelay: Timeout;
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
    this.showDelay = new Timeout(SHOW_DELAY_MS, () => this.startSpinning());
  }

  /**
   * Centers the indicator; called when the stage size changes.
   */
  layout(width: number, height: number): void {
    this.node.x = width / 2;
    this.node.y = height / 2;
  }

  update(state: Readonly<PlayerViewState>): void {
    if (state.buffering) {
      if (!this.spin && !this.showDelay.isActive()) {
        this.showDelay.start();
      }
    } else {
      this.showDelay.clear();
      if (this.spin) {
        this.spin.stop();
        this.spin = null;
        this.hide();
      }
    }
  }

  release(): void {
    this.showDelay.clear();
    this.spin?.stop();
    super.release();
  }

  private startSpinning(): void {
    this.spinner.rotation = 0;
    this.spin = this.spinner.animate({ rotation: Math.PI * 2 }, { duration: 1000, loop: true }).start();
    this.show();
  }
}
