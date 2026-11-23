import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { getBufferFraction, getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';

const MARKER_SIZE = 24;

/**
 * Seek bar with track, buffer level, playback position and a position marker. Display only for now; keyboard seeking
 * comes with the focus manager.
 */
export class LSeekBar extends LComponent {
  private readonly width: number;
  private readonly buffer: INode;
  private readonly played: INode;
  private readonly marker: INode;

  constructor(context: LComponentContext, parent: INode, width: number) {
    const height = context.theme.seekBarHeight;
    super(context, { w: width, h: height, color: context.theme.colorTrack, parent });
    this.width = width;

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
  }

  update(state: Readonly<PlayerViewState>): void {
    const playedWidth = getPlaybackFraction(state) * this.width;
    this.buffer.w = Math.max(getBufferFraction(state) * this.width, playedWidth);
    this.played.w = playedWidth;
    this.marker.x = playedWidth;
    this.marker.alpha = state.playback === 'idle' ? 0 : 1;
  }
}
