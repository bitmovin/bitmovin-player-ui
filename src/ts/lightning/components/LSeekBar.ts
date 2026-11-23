import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { getBufferFraction, getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LFocusable } from '../input/LFocusable';
import { SeekPreview } from '../input/SeekPreview';
import { Direction } from '../../spatialnavigation/types';
import { StringUtils } from '../../utils/StringUtils';

const MARKER_SIZE = 24;
const MARKER_FOCUS_SCALE = 1.5;
const PREVIEW_LABEL_OFFSET = 56;

/**
 * Seek bar with track, buffer level, playback position and a position marker. While focused, Left/Right move a
 * preview position that is committed as one seek.
 */
export class LSeekBar extends LComponent implements LFocusable {
  private readonly width: number;
  private readonly buffer: INode;
  private readonly played: INode;
  private readonly marker: INode;
  private readonly previewLabel: ITextNode;
  private readonly seekPreview: SeekPreview;
  private state: Readonly<PlayerViewState> | null = null;

  constructor(context: LComponentContext, parent: INode, width: number, actions: PlayerActions) {
    const height = context.theme.seekBarHeight;
    super(context, { w: width, h: height, color: context.theme.colorTrack, parent });
    this.width = width;
    this.seekPreview = new SeekPreview(fraction => {
      actions.seekToFraction(fraction);
      this.render();
    });

    this.buffer = this.stage.createNode({ w: 0, h: height, color: this.theme.colorBuffer, parent: this.node });
    this.played = this.stage.createNode({ w: 0, h: height, color: this.theme.colorAccent, parent: this.node });
    this.marker = this.stage.createNode({
      x: 0,
      y: height / 2,
      w: MARKER_SIZE,
      h: MARKER_SIZE,
      mount: 0.5,
      color: this.theme.colorPrimary,
      parent: this.node,
    });
    this.previewLabel = this.stage.createTextNode({
      y: -PREVIEW_LABEL_OFFSET,
      mountX: 0.5,
      text: '',
      fontFamily: this.theme.fontFamily,
      fontSize: this.theme.fontSize,
      color: this.theme.colorPrimary,
      alpha: 0,
      parent: this.node,
    });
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
    return behindLiveEdge > 0 ? `-${StringUtils.secondsToTime(behindLiveEdge)}` : StringUtils.secondsToTime(0);
  }
  return StringUtils.secondsToTime(fraction * state.duration);
}
