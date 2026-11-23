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
 * Bottom bar laid out like the standard skin: a row with the current time, the seek bar and the total time, and a
 * row of buttons below it, on a gradient that fades the video towards the bottom edge.
 */
export class LControlBar extends LComponent {
  readonly seekBar: LSeekBar;
  readonly playPauseButton: LPlayPauseButton;
  private readonly currentTimeLabel: LTimeLabel;
  private readonly totalTimeLabel: LTimeLabel;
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

    const seekRowCenterY = theme.padding + theme.seekBarMarkerSize / 2;
    const relayoutSeekRow = () => this.layoutSeekRow();

    this.currentTimeLabel = new LTimeLabel(context, this.node, 'current', relayoutSeekRow);
    this.currentTimeLabel.root.x = theme.padding + theme.labelMargin;
    this.currentTimeLabel.root.y = seekRowCenterY - theme.fontSize / 2;

    this.totalTimeLabel = new LTimeLabel(context, this.node, 'total', relayoutSeekRow);
    this.totalTimeLabel.root.y = seekRowCenterY - theme.fontSize / 2;

    this.seekBar = new LSeekBar(context, this.node, actions);
    this.seekBar.root.y = theme.padding;

    this.playPauseButton = new LPlayPauseButton(context, this.node, actions);
    this.playPauseButton.root.x = theme.padding - theme.buttonPadding;
    this.playPauseButton.root.y = theme.padding + theme.seekBarMarkerSize + theme.rowGap;

    this.children = [this.currentTimeLabel, this.seekBar, this.totalTimeLabel, this.playPauseButton];
    this.layoutSeekRow();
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

  /**
   * Gives the seek bar the space between the two time labels, which depends on their rendered text width.
   */
  private layoutSeekRow(): void {
    const { padding, seekBarGap, labelMargin } = this.theme;
    const currentWidth = this.currentTimeLabel.width;
    const totalWidth = this.totalTimeLabel.width;

    const seekBarX = padding + (currentWidth > 0 ? labelMargin + currentWidth + seekBarGap : 0);
    const seekBarEnd = APP_WIDTH - padding - (totalWidth > 0 ? labelMargin + totalWidth + seekBarGap : 0);

    this.totalTimeLabel.root.x = APP_WIDTH - padding - labelMargin - totalWidth;
    this.seekBar.root.x = seekBarX;
    this.seekBar.setWidth(seekBarEnd - seekBarX);
  }
}
