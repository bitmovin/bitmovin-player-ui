import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { LPlayPauseButton } from './LPlayPauseButton';
import { LSeekBar } from './LSeekBar';
import { LTimeLabel } from './LTimeLabel';
import { APP_WIDTH } from '../LightningStage';

/**
 * Bottom bar with a gradient backdrop, the seek bar on top, and the play/pause button and time label below it.
 */
export class LControlBar extends LComponent {
  private readonly children: LComponent[];

  constructor(context: LComponentContext, parent: INode) {
    const { theme } = context;
    super(context, {
      w: APP_WIDTH,
      h: theme.controlBarHeight,
      colorTop: theme.colorGradientStart,
      colorBottom: theme.colorGradientEnd,
      parent,
    });

    const contentWidth = APP_WIDTH - 2 * theme.sidePadding;
    const seekBar = new LSeekBar(context, this.node, contentWidth);
    seekBar.root.x = theme.sidePadding;
    seekBar.root.y = 60;

    const rowY = 100;
    const playPause = new LPlayPauseButton(context, this.node);
    playPause.root.x = theme.sidePadding;
    playPause.root.y = rowY;

    const timeLabel = new LTimeLabel(context, this.node);
    timeLabel.root.x = theme.sidePadding + theme.iconSize + 32;
    timeLabel.root.y = rowY + (theme.iconSize - theme.fontSize) / 2;

    this.children = [seekBar, playPause, timeLabel];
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
