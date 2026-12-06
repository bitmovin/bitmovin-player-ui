import { INode } from '@lightningjs/renderer';
import { LComponentContext } from './LComponent';
import { LIconButton } from './LIconButton';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LightningIcons } from '../theme/LightningIcons';

export class LMuteButton extends LIconButton {
  constructor(
    context: LComponentContext,
    parent: INode,
    actions: PlayerActions,
    onHighlightChange?: (highlighted: boolean) => void,
  ) {
    super(context, parent, LightningIcons.volume, () => actions.toggleMute(), onHighlightChange);
  }

  update(state: Readonly<PlayerViewState>): void {
    this.setIcon(state.muted ? LightningIcons.volumeMute : LightningIcons.volume);
  }
}

export class LFullscreenButton extends LIconButton {
  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    super(context, parent, LightningIcons.fullscreen, () => actions.toggleFullscreen());
  }

  update(state: Readonly<PlayerViewState>): void {
    // Like FullscreenToggleButton: only offered where the player supports fullscreen
    this.setAvailable(state.fullscreenAvailable);
    this.setIcon(state.fullscreen ? LightningIcons.fullscreenExit : LightningIcons.fullscreen);
  }
}
