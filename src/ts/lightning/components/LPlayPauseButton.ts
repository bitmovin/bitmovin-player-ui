import { INode } from '@lightningjs/renderer';
import { LComponentContext } from './LComponent';
import { LIconButton } from './LIconButton';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LightningIcons } from '../theme/LightningIcons';

export class LPlayPauseButton extends LIconButton {
  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    super(context, parent, LightningIcons.play, () => actions.togglePlay());
  }

  update(state: Readonly<PlayerViewState>): void {
    this.setIcon(state.playback === 'playing' ? LightningIcons.pause : LightningIcons.play);
  }
}
