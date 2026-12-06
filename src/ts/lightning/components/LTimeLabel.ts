import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { StringUtils } from '../../utils/StringUtils';
import { i18n } from '../../localization/i18n';

/**
 * Like the standard skin's PlaybackTimeLabel: `current` shows the playback position (or the live label / offset to
 * the live edge), `total` shows the duration and stays empty for live streams.
 */
export type LTimeLabelMode = 'current' | 'total';

export class LTimeLabel extends LComponent {
  private readonly mode: LTimeLabelMode;
  private readonly text: ITextNode;
  private readonly onWidthChanged: (width: number) => void;

  /**
   * @param onWidthChanged called once the rendered text width changes, so the parent can lay out around the label
   */
  constructor(
    context: LComponentContext,
    parent: INode,
    mode: LTimeLabelMode,
    onWidthChanged: (width: number) => void = () => {},
  ) {
    super(context, { h: context.theme.fontSize, parent });
    this.mode = mode;
    this.onWidthChanged = onWidthChanged;

    this.text = this.stage.createTextNode({
      text: '',
      fontFamily: this.theme.fontFamily,
      fontSize: this.theme.fontSize,
      color: this.theme.colorPrimary,
      parent: this.node,
    });
    this.text.on('loaded', (_target: unknown, payload: { dimensions: { w: number; h: number } }) => {
      this.node.w = payload.dimensions.w;
      this.onWidthChanged(payload.dimensions.w);
    });
  }

  get width(): number {
    return this.text.text ? this.node.w : 0;
  }

  update(state: Readonly<PlayerViewState>): void {
    const text = LTimeLabel.format(state, this.mode);
    // Text nodes re-rasterize on every change, so skip identical strings (TimeChanged fires several times a second)
    if (text !== this.text.text) {
      this.text.text = text;
      if (!text) {
        this.node.w = 0;
        this.onWidthChanged(0);
      }
    }
  }

  static format(state: Readonly<PlayerViewState>, mode: LTimeLabelMode): string {
    if (state.playback === 'idle') {
      return '';
    }
    if (state.isLive) {
      if (mode === 'total') {
        return '';
      }
      const behindLiveEdge = Math.round(-state.timeShift);
      return behindLiveEdge > 0
        ? `-${StringUtils.secondsToTime(behindLiveEdge, getTimeFormat(-state.maxTimeShift))}`
        : (i18n.performLocalization(i18n.getLocalizer('live')) as string);
    }

    const format = getTimeFormat(state.duration);
    return StringUtils.secondsToTime(mode === 'current' ? state.currentTime : state.duration, format);
  }
}

/**
 * Same rule as PlaybackTimeLabel: hours are only shown for content of an hour or longer.
 */
export function getTimeFormat(totalSeconds: number): string {
  return Math.abs(totalSeconds) >= 3600 ? StringUtils.FORMAT_HHMMSS : StringUtils.FORMAT_MMSS;
}
