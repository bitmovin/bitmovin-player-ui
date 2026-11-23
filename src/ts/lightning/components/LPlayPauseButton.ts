import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LightningIcons } from '../theme/LightningIcons';
import { LFocusable } from '../input/LFocusable';

/**
 * Control bar play/pause toggle. Like the skin's buttons it is an icon with padding around it, and focus shows as a
 * translucent rounded background.
 */
export class LPlayPauseButton extends LComponent implements LFocusable {
  private readonly actions: PlayerActions;
  private readonly focusHighlight: INode;
  private readonly icon: INode;
  private showsPause: boolean;

  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    const { theme } = context;
    const size = theme.iconSize + 2 * theme.buttonPadding;
    super(context, { w: size, h: size, parent });
    this.actions = actions;

    this.focusHighlight = this.stage.createNode({
      w: size,
      h: size,
      color: theme.colorFocus,
      shader: this.stage.createRoundedShader(theme.focusRadius),
      alpha: 0,
      parent: this.node,
    });
    this.icon = this.stage.createNode({
      x: theme.buttonPadding,
      y: theme.buttonPadding,
      w: theme.iconSize,
      h: theme.iconSize,
      src: LightningIcons.play,
      imageType: 'svg',
      color: theme.colorPrimary,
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

  onFocus(): void {
    this.focusHighlight.alpha = 1;
  }

  onBlur(): void {
    this.focusHighlight.alpha = 0;
  }

  handleSelect(): boolean {
    this.actions.togglePlay();
    return true;
  }
}
