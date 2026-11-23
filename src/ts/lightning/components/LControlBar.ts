import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LPlayPauseButton } from './LPlayPauseButton';
import { LSeekBar } from './LSeekBar';
import { LTimeLabel } from './LTimeLabel';
import { LFocusable } from '../input/LFocusable';
import { APP_WIDTH } from '../LightningStage';

/**
 * Bottom bar with a gradient backdrop, the seek bar on top, and the play/pause button and time label below it.
 */
export class LControlBar extends LComponent {
  readonly seekBar: LSeekBar;
  readonly playPauseButton: LPlayPauseButton;
  private readonly children: LComponent[];

  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    const { theme } = context;
    super(context, {
      w: APP_WIDTH,
      h: theme.controlBarHeight,
      colorTop: theme.colorGradientStart,
      colorBottom: theme.colorGradientEnd,
      parent,
    });

    const contentWidth = APP_WIDTH - 2 * theme.sidePadding;
    this.seekBar = new LSeekBar(context, this.node, contentWidth, actions);
    this.seekBar.root.x = theme.sidePadding;
    this.seekBar.root.y = 60;

    const rowY = 100;
    this.playPauseButton = new LPlayPauseButton(context, this.node, actions);
    this.playPauseButton.root.x = theme.sidePadding;
    this.playPauseButton.root.y = rowY;

    const timeLabel = new LTimeLabel(context, this.node);
    timeLabel.root.x = theme.sidePadding + theme.iconSize + 32;
    timeLabel.root.y = rowY + (theme.iconSize - theme.fontSize) / 2;

    this.children = [this.seekBar, this.playPauseButton, timeLabel];
  }

  /**
   * Focusable components in visual order, one array per row.
   */
  get focusRows(): LFocusable[][] {
    return [[this.seekBar], [this.playPauseButton]];
  }

  /**
   * Pins the bar to the bottom; called when the stage size changes.
   */
  layout(_width: number, height: number): void {
    this.node.y = height - this.theme.controlBarHeight;
  }

  update(state: Readonly<PlayerViewState>): void {
    this.children.forEach(child => child.update(state));
  }

  release(): void {
    this.children.forEach(child => child.release());
    super.release();
  }
}
