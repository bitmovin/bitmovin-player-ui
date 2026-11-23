import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LightningIcons } from '../theme/LightningIcons';
import { LFocusable } from '../input/LFocusable';

const FOCUS_PADDING = 16;

export class LPlayPauseButton extends LComponent implements LFocusable {
  private readonly actions: PlayerActions;
  private readonly focusHighlight: INode;
  private readonly icon: INode;
  private showsPause: boolean;

  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    const size = context.theme.iconSize;
    super(context, { w: size, h: size, parent });
    this.actions = actions;

    this.focusHighlight = this.stage.createNode({
      x: -FOCUS_PADDING,
      y: -FOCUS_PADDING,
      w: size + 2 * FOCUS_PADDING,
      h: size + 2 * FOCUS_PADDING,
      color: this.theme.colorFocus,
      alpha: 0,
      parent: this.node,
    });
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
