import { PlayerAPI, PlayerEventBase } from 'bitmovin-player';
import { INode, ITextNode } from '@lightningjs/renderer';
import { APP_WIDTH, LightningStage } from './LightningStage';
import { StringUtils } from '../utils/StringUtils';

const BAR_HEIGHT = 160;
const SIDE_PADDING = 80;
const TRACK_HEIGHT = 8;

/**
 * Spike: renders a minimal control bar (state label, progress track, time) with Lightning on top of the video.
 * It only observes the player; input handling and the component layer come later.
 */
export class LightningUIManager {
  private readonly player: PlayerAPI;
  private readonly stage: LightningStage;
  private readonly listeners: [string, (event: PlayerEventBase) => void][] = [];

  private bar: INode;
  private stateLabel: ITextNode;
  private timeLabel: ITextNode;
  private progress: INode;

  constructor(player: PlayerAPI) {
    this.player = player;
    this.stage = new LightningStage(player);
    this.buildScene();

    const PlayerEvent = player.exports.PlayerEvent;
    const update = () => this.update();
    [
      PlayerEvent.Ready,
      PlayerEvent.SourceLoaded,
      PlayerEvent.SourceUnloaded,
      PlayerEvent.Play,
      PlayerEvent.Paused,
      PlayerEvent.PlaybackFinished,
      PlayerEvent.TimeChanged,
      PlayerEvent.Seeked,
      PlayerEvent.TimeShifted,
      PlayerEvent.StallStarted,
      PlayerEvent.StallEnded,
    ].forEach(event => this.on(event, update));

    this.update();
  }

  release(): void {
    this.listeners.forEach(([event, callback]) => this.player.off(event as any, callback));
    this.listeners.length = 0;
    this.stage.release();
  }

  private on(event: string, callback: (event: PlayerEventBase) => void): void {
    this.player.on(event as any, callback);
    this.listeners.push([event, callback]);
  }

  private buildScene(): void {
    this.bar = this.stage.createNode({
      x: 0,
      y: this.stage.appHeight - BAR_HEIGHT,
      w: APP_WIDTH,
      h: BAR_HEIGHT,
      colorTop: 0x00000000,
      colorBottom: 0x000000cc,
      parent: this.stage.root,
    });

    const trackWidth = APP_WIDTH - 2 * SIDE_PADDING;
    const track = this.stage.createNode({
      x: SIDE_PADDING,
      y: 40,
      w: trackWidth,
      h: TRACK_HEIGHT,
      color: 0xffffff44,
      parent: this.bar,
    });
    this.progress = this.stage.createNode({
      x: 0,
      y: 0,
      w: 0,
      h: TRACK_HEIGHT,
      color: 0x1fabe2ff,
      parent: track,
    });

    this.stateLabel = this.stage.createTextNode({
      x: SIDE_PADDING,
      y: 72,
      text: '',
      fontFamily: 'sans-serif',
      fontSize: 40,
      color: 0xffffffff,
      parent: this.bar,
    });
    this.timeLabel = this.stage.createTextNode({
      x: APP_WIDTH - SIDE_PADDING,
      y: 72,
      mountX: 1,
      text: '',
      fontFamily: 'sans-serif',
      fontSize: 40,
      color: 0xffffffff,
      parent: this.bar,
    });
  }

  private update(): void {
    const player = this.player;
    const currentTime = player.getCurrentTime();
    const duration = player.getDuration();
    const trackWidth = APP_WIDTH - 2 * SIDE_PADDING;

    // Keep the bar pinned to the bottom when the player's aspect ratio changes
    this.bar.y = this.stage.appHeight - BAR_HEIGHT;
    this.progress.w = duration > 0 ? Math.min(1, currentTime / duration) * trackWidth : 0;
    this.stateLabel.text = this.getStateText();
    this.timeLabel.text =
      duration > 0
        ? `${StringUtils.secondsToTime(currentTime)} / ${StringUtils.secondsToTime(duration)}`
        : StringUtils.secondsToTime(currentTime);
  }

  private getStateText(): string {
    const player = this.player;
    if (!player.getSource()) {
      return 'No source';
    }
    if (player.isStalled()) {
      return 'Buffering';
    }
    return player.isPlaying() ? 'Playing' : 'Paused';
  }
}
