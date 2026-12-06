import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LPlayPauseButton } from './LPlayPauseButton';
import { LIconButton } from './LIconButton';
import { LFullscreenButton, LMuteButton } from './LToggleButtons';
import { LightningIcons } from '../theme/LightningIcons';
import { LSeekBar, ThumbnailLookup } from './LSeekBar';
import { LTimeLabel } from './LTimeLabel';
import { LVolumeSlider } from './LVolumeSlider';
import { LFocusable } from '../input/LFocusable';
import { LPointerTarget } from '../input/LPointerTarget';
import { APP_WIDTH } from '../LightningStage';
import { Timeout } from '../../utils/Timeout';

/** Like the HTML UI's VolumeControlButton: time to move the pointer from the mute button onto the slider. */
const VOLUME_SLIDER_HIDE_DELAY_MS = 500;

/**
 * Bottom bar laid out like the standard skin: a row with the current time, the seek bar and the total time, and a
 * row of buttons below it, on a gradient that fades the video towards the bottom edge.
 */
export class LControlBar extends LComponent {
  readonly seekBar: LSeekBar;
  readonly playPauseButton: LPlayPauseButton;
  readonly settingsButton: LIconButton;
  private readonly buttons: LIconButton[];
  private readonly volumeSlider: LVolumeSlider;
  private readonly volumeSliderHide: Timeout;
  private muteHighlighted = false;
  private volumeSliderActive = false;
  private readonly currentTimeLabel: LTimeLabel;
  private readonly totalTimeLabel: LTimeLabel;
  private readonly children: LComponent[];

  /**
   * @param getThumbnail looks up the seek preview thumbnail for a seek bar position
   * @param onToggleSettings called when the settings button is selected; the owner opens or closes the panel
   */
  constructor(
    context: LComponentContext,
    parent: INode,
    actions: PlayerActions,
    getThumbnail: ThumbnailLookup,
    onToggleSettings: () => void,
  ) {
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
    // Time labels line up with the outer edges of the button row's icons
    this.currentTimeLabel.root.x = theme.padding;
    this.currentTimeLabel.root.y = seekRowCenterY - theme.fontSize / 2;

    this.totalTimeLabel = new LTimeLabel(context, this.node, 'total', relayoutSeekRow);
    this.totalTimeLabel.root.y = seekRowCenterY - theme.fontSize / 2;

    this.seekBar = new LSeekBar(context, this.node, actions, getThumbnail);
    this.seekBar.root.y = theme.padding;

    // Button row like the skin: playback and volume on the left, settings and fullscreen on the right
    this.playPauseButton = new LPlayPauseButton(context, this.node, actions);
    // The volume slider shows while the mute button is focused or hovered, like the HTML UI's VolumeControlButton
    const muteButton = new LMuteButton(context, this.node, actions, highlighted => {
      this.muteHighlighted = highlighted;
      this.updateVolumeSliderReveal();
    });
    this.settingsButton = new LIconButton(context, this.node, LightningIcons.settings, onToggleSettings);
    const fullscreenButton = new LFullscreenButton(context, this.node, actions);
    this.buttons = [this.playPauseButton, muteButton, this.settingsButton, fullscreenButton];

    const buttonRowY = theme.padding + theme.seekBarMarkerSize + theme.rowGap;
    const buttonSize = this.playPauseButton.size;
    const leftX = theme.padding - theme.buttonPadding;
    const rightX = APP_WIDTH - theme.padding + theme.buttonPadding;
    [this.playPauseButton, muteButton].forEach((button, index) => {
      button.root.x = leftX + index * buttonSize;
      button.root.y = buttonRowY;
    });
    // Margin of 0.5em on the left like the skin's inline volume slider
    this.volumeSliderHide = new Timeout(VOLUME_SLIDER_HIDE_DELAY_MS, () => this.volumeSlider.setRevealed(false));
    this.volumeSlider = new LVolumeSlider(context, this.node, actions, buttonSize, active => {
      this.volumeSliderActive = active;
      this.updateVolumeSliderReveal();
    });
    this.volumeSlider.root.x = leftX + 2 * buttonSize + theme.fontSize / 2;
    this.volumeSlider.root.y = buttonRowY + (buttonSize - theme.volumeSliderMarkerSize) / 2;
    [this.settingsButton, fullscreenButton].forEach((button, index, rightButtons) => {
      button.root.x = rightX - (rightButtons.length - index) * buttonSize;
      button.root.y = buttonRowY;
    });

    this.children = [this.currentTimeLabel, this.seekBar, this.totalTimeLabel, ...this.buttons, this.volumeSlider];
    this.layoutSeekRow();
  }

  /**
   * Focusable components in visual order, one array per row. The volume slider is left out: it only takes pointer
   * input.
   */
  get focusRows(): LFocusable[][] {
    return [[this.seekBar], this.buttons];
  }

  /**
   * Components that take mouse and touch input.
   */
  get pointerTargets(): LPointerTarget[] {
    return [this.seekBar, this.volumeSlider, ...this.buttons];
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
    this.volumeSliderHide.clear();
    this.children.forEach(child => child.release());
    super.release();
  }

  private updateVolumeSliderReveal(): void {
    if (this.muteHighlighted || this.volumeSliderActive) {
      this.volumeSliderHide.clear();
      this.volumeSlider.setRevealed(true);
    } else {
      this.volumeSliderHide.start();
    }
  }

  /**
   * Gives the seek bar the space between the two time labels, which depends on their rendered text width.
   */
  private layoutSeekRow(): void {
    const { padding, seekBarGap } = this.theme;
    const currentWidth = this.currentTimeLabel.width;
    const totalWidth = this.totalTimeLabel.width;

    const seekBarX = padding + (currentWidth > 0 ? currentWidth + seekBarGap : 0);
    const seekBarEnd = APP_WIDTH - padding - (totalWidth > 0 ? totalWidth + seekBarGap : 0);

    this.totalTimeLabel.root.x = APP_WIDTH - padding - totalWidth;
    this.seekBar.root.x = seekBarX;
    this.seekBar.setWidth(seekBarEnd - seekBarX);
  }
}
