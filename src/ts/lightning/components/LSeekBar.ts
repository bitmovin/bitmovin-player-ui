import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { getBufferFraction, getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LFocusable } from '../input/LFocusable';
import { SeekPreview } from '../input/SeekPreview';
import { Direction } from '../../spatialnavigation/types';
import { StringUtils } from '../../utils/StringUtils';
import { getTimeFormat } from './LTimeLabel';

const MARKER_FOCUS_SCALE = 1.3;
const PREVIEW_LABEL_GAP = 24;

/**
 * Seek bar styled like the standard skin: a translucent backdrop with the buffer level on top, the played part in the
 * highlight color and a round marker. While focused, Left/Right move a preview position that is committed as one seek.
 */
export class LSeekBar extends LComponent implements LFocusable {
  private width = 0;
  private readonly track: INode;
  private readonly buffer: INode;
  private readonly played: INode;
  private readonly marker: INode;
  private readonly previewLabel: ITextNode;
  private readonly seekPreview: SeekPreview;
  private state: Readonly<PlayerViewState> | null = null;

  constructor(context: LComponentContext, parent: INode, actions: PlayerActions) {
    const { theme } = context;
    // The node spans the marker height so the bar can be centered in a row like the skin's flex layout does
    super(context, { h: theme.seekBarMarkerSize, parent });
    this.seekPreview = new SeekPreview(fraction => {
      actions.seekToFraction(fraction);
      this.render();
    });

    const trackY = (theme.seekBarMarkerSize - theme.seekBarHeight) / 2;
    const track = this.stage.createNode({
      y: trackY,
      h: theme.seekBarHeight,
      color: theme.colorTrack,
      parent: this.node,
    });
    this.buffer = this.stage.createNode({ w: 0, h: theme.seekBarHeight, color: theme.colorBuffer, parent: track });
    this.played = this.stage.createNode({ w: 0, h: theme.seekBarHeight, color: theme.colorAccent, parent: track });
    this.marker = this.stage.createNode({
      y: theme.seekBarMarkerSize / 2,
      w: theme.seekBarMarkerSize,
      h: theme.seekBarMarkerSize,
      mount: 0.5,
      color: theme.colorPrimary,
      shader: this.stage.createRoundedShader(theme.seekBarMarkerSize / 2),
      parent: this.node,
    });
    this.previewLabel = this.stage.createTextNode({
      y: -PREVIEW_LABEL_GAP,
      mountX: 0.5,
      mountY: 1,
      text: '',
      fontFamily: theme.fontFamily,
      fontSize: theme.fontSize,
      color: theme.colorPrimary,
      alpha: 0,
      parent: this.node,
    });
    this.track = track;
  }

  /**
   * Sets the bar width; the control bar sizes it to the space between the time labels.
   */
  setWidth(width: number): void {
    this.width = Math.max(0, width);
    this.node.w = this.width;
    this.track.w = this.width;
    this.render();
  }

  update(state: Readonly<PlayerViewState>): void {
    this.state = state;
    this.seekPreview.reconcile(state);
    this.render();
  }

  onFocus(): void {
    this.marker.scale = MARKER_FOCUS_SCALE;
  }

  onBlur(): void {
    this.marker.scale = 1;
    this.seekPreview.commit();
  }

  handleDirection(direction: Direction): boolean {
    if ((direction !== Direction.LEFT && direction !== Direction.RIGHT) || !this.state) {
      return false;
    }
    if (!this.seekPreview.step(direction === Direction.LEFT ? -1 : 1, this.state)) {
      return false;
    }
    this.render();
    return true;
  }

  handleSelect(): boolean {
    return this.seekPreview.commit();
  }

  release(): void {
    this.seekPreview.release();
    super.release();
  }

  private render(): void {
    const state = this.state;
    if (!state) {
      return;
    }

    const preview = this.seekPreview.fraction;
    const playedWidth = (preview ?? getPlaybackFraction(state)) * this.width;
    this.buffer.w = Math.max(getBufferFraction(state) * this.width, playedWidth);
    this.played.w = playedWidth;
    this.marker.x = playedWidth;
    this.marker.alpha = state.playback === 'idle' ? 0 : 1;

    this.previewLabel.alpha = preview === null ? 0 : 1;
    if (preview !== null) {
      this.previewLabel.x = playedWidth;
      this.previewLabel.text = formatPreviewTime(preview, state);
    }
  }
}

function formatPreviewTime(fraction: number, state: Readonly<PlayerViewState>): string {
  if (state.isLive) {
    const behindLiveEdge = Math.round(-state.maxTimeShift * (1 - fraction));
    const format = getTimeFormat(-state.maxTimeShift);
    return behindLiveEdge > 0 ? `-${StringUtils.secondsToTime(behindLiveEdge, format)}` : '';
  }
  return StringUtils.secondsToTime(fraction * state.duration, getTimeFormat(state.duration));
}
