import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState } from '../state/PlayerViewState';
import { StringUtils } from '../../utils/StringUtils';
import { i18n } from '../../localization/i18n';

/**
 * Shows `current / total` for VOD, and the live label or the offset to the live edge for live streams.
 */
export class LTimeLabel extends LComponent {
  private readonly text: ITextNode;

  constructor(context: LComponentContext, parent: INode) {
    super(context, { h: context.theme.fontSize, parent });

    this.text = this.stage.createTextNode({
      text: '',
      fontFamily: this.theme.fontFamily,
      fontSize: this.theme.fontSize,
      color: this.theme.colorPrimary,
      parent: this.node,
    });
  }

  update(state: Readonly<PlayerViewState>): void {
    const text = LTimeLabel.format(state);
    // Text nodes re-rasterize on every change, so skip identical strings (TimeChanged fires several times a second)
    if (text !== this.text.text) {
      this.text.text = text;
    }
  }

  static format(state: Readonly<PlayerViewState>): string {
    if (state.playback === 'idle') {
      return '';
    }
    if (state.isLive) {
      const behindLiveEdge = Math.round(-state.timeShift);
      return behindLiveEdge > 0
        ? `-${StringUtils.secondsToTime(behindLiveEdge)}`
        : (i18n.performLocalization(i18n.getLocalizer('live')) as string);
    }

    const current = StringUtils.secondsToTime(state.currentTime);
    return state.duration > 0 ? `${current} / ${StringUtils.secondsToTime(state.duration)}` : current;
  }
}
