import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { LightningIcons } from '../theme/LightningIcons';

export class LPlayPauseButton extends LComponent {
  private readonly icon: INode;
  private showsPause: boolean;

  constructor(context: LComponentContext, parent: INode) {
    const size = context.theme.iconSize;
    super(context, { w: size, h: size, parent });

    this.icon = this.stage.createNode({
      w: size,
      h: size,
      src: LightningIcons.play,
      imageType: 'svg',
      color: this.theme.colorPrimary,
      parent: this.node,
    });
    this.showsPause = false;
  }

  update(state: Readonly<PlayerViewState>): void {
    const showPause = state.playback === 'playing';
    if (showPause !== this.showsPause) {
      this.showsPause = showPause;
      this.icon.src = showPause ? LightningIcons.pause : LightningIcons.play;
    }
  }
}
