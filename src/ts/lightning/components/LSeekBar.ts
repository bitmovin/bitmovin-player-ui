import { IAnimationController, INode, ITextNode } from '@lightningjs/renderer';
import { Thumbnail } from 'bitmovin-player';
import { LComponent, LComponentContext } from './LComponent';
import { getBufferFraction, getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LFocusable } from '../input/LFocusable';
import { SeekPreview } from '../input/SeekPreview';
import { LPointerTarget } from '../input/LPointerTarget';
import { Direction } from '../../spatialnavigation/types';
import { StringUtils } from '../../utils/StringUtils';
import { getTimeFormat } from './LTimeLabel';
import { Timeout } from '../../utils/Timeout';

const MARKER_FOCUS_SCALE = 1.3;
const PREVIEW_LABEL_GAP = 24;
/** Thumbnail width in the seek preview; the height follows the thumbnail's aspect ratio. */
const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_GAP = 12;
const THUMBNAIL_RADIUS = 8;
/** How long the preview time and thumbnail stay after the preview ends, so the user can still look at them. */
const PREVIEW_LINGER_MS = 1500;
const PREVIEW_FADE_MS = 300;

export type ThumbnailLookup = (fraction: number) => Thumbnail | null;

/**
 * Seek bar styled like the standard skin: a translucent backdrop with the buffer level on top, the played part in the
 * highlight color and a round marker. While focused, Left/Right move a preview position that is committed as one seek;
 * the preview shows the target time and, when the source has a thumbnail track, the thumbnail for it. With a mouse,
 * hovering shows the preview for the hovered position, and dragging the bar moves the preview and seeks on release.
 */
export class LSeekBar extends LComponent implements LFocusable, LPointerTarget {
  // The bar is thin; accept pointer input from half the gap to the button row above and below it
  readonly hitPadding: number;
  private width = 0;
  private readonly track: INode;
  private readonly buffer: INode;
  private readonly played: INode;
  private readonly marker: INode;
  /** Holds the preview time and thumbnail so they can linger and fade out together. */
  private readonly previewGroup: INode;
  private readonly previewLabel: ITextNode;
  private readonly thumbnail: INode;
  private readonly previewLinger: Timeout;
  private previewFade: IAnimationController | null = null;
  private previewVisible = false;
  private readonly getThumbnail: ThumbnailLookup;
  private thumbnailTileKey = '';
  private readonly seekPreview: SeekPreview;
  private state: Readonly<PlayerViewState> | null = null;
  /** Position under a hovering mouse, previewed without moving the marker. */
  private hoverFraction: number | null = null;
  private dragging = false;

  constructor(context: LComponentContext, parent: INode, actions: PlayerActions, getThumbnail: ThumbnailLookup) {
    const { theme } = context;
    // The node spans the marker height so the bar can be centered in a row like the skin's flex layout does
    super(context, { h: theme.seekBarMarkerSize, parent });
    this.hitPadding = theme.rowGap / 2;
    this.getThumbnail = getThumbnail;
    this.seekPreview = new SeekPreview(
      fraction => {
        actions.seekToFraction(fraction);
        this.render();
      },
      undefined,
      () => this.render(),
    );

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
    this.previewGroup = this.stage.createNode({ color: 0x00000000, alpha: 0, parent: this.node });
    this.previewLinger = new Timeout(PREVIEW_LINGER_MS, () => this.setPreviewVisible(false));
    this.previewLabel = this.stage.createTextNode({
      y: -PREVIEW_LABEL_GAP,
      mountX: 0.5,
      mountY: 1,
      text: '',
      fontFamily: theme.fontFamily,
      fontSize: theme.fontSize,
      color: theme.colorPrimary,
      parent: this.previewGroup,
    });
    this.thumbnail = this.stage.createNode({
      w: THUMBNAIL_WIDTH,
      shader: this.stage.createRoundedShader(THUMBNAIL_RADIUS),
      alpha: 0,
      parent: this.previewGroup,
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

  handleDirection(direction: Direction, repeat: boolean): boolean {
    if ((direction !== Direction.LEFT && direction !== Direction.RIGHT) || !this.state) {
      return false;
    }
    // A tap steps once it is released; holding the key scrubs until it is released
    const sign = direction === Direction.LEFT ? -1 : 1;
    const handled = repeat ? this.seekPreview.hold(sign, this.state) : this.seekPreview.press(sign, this.state);
    if (!handled) {
      return false;
    }
    this.render();
    return true;
  }

  handleDirectionEnd(direction: Direction): void {
    if ((direction === Direction.LEFT || direction === Direction.RIGHT) && this.state) {
      this.seekPreview.endPress(this.state);
    }
  }

  handleSelect(): boolean {
    return this.seekPreview.commit();
  }

  onPointerHover(hovered: boolean): void {
    if (hovered) {
      return;
    }
    this.hoverFraction = null;
    if (this.seekPreview.fraction === null) {
      this.previewLinger.clear();
      this.setPreviewVisible(false);
    }
  }

  onPointerMove(x: number): void {
    if (this.dragging) {
      this.seekPreview.drag(this.toFraction(x), this.state);
    } else {
      this.hoverFraction = this.toFraction(x);
    }
    this.render();
  }

  onPointerDown(x: number): boolean {
    if (!this.state || !this.seekPreview.drag(this.toFraction(x), this.state)) {
      return false;
    }
    this.dragging = true;
    this.render();
    return true;
  }

  onPointerUp(x: number): void {
    this.dragging = false;
    this.seekPreview.drag(this.toFraction(x), this.state);
    this.seekPreview.commit();
    this.render();
  }

  release(): void {
    this.seekPreview.release();
    this.previewLinger.clear();
    this.previewFade?.stop();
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

    const shown = preview ?? this.hoverFraction;
    if (shown !== null) {
      const shownX = shown * this.width;
      this.previewLinger.clear();
      this.previewLabel.x = shownX;
      this.previewLabel.text = formatPreviewTime(shown, state);
      this.renderThumbnail(shown, shownX);
      this.setPreviewVisible(true);
    } else if (this.previewVisible && !this.previewLinger.isActive()) {
      // Keep the last preview where it was for a moment instead of dropping it as soon as the seek lands
      this.previewLinger.start();
    }
  }

  private toFraction(x: number): number {
    return this.width > 0 ? Math.min(1, Math.max(0, x / this.width)) : 0;
  }

  private setPreviewVisible(visible: boolean): void {
    if (visible === this.previewVisible) {
      return;
    }
    this.previewVisible = visible;
    this.previewFade?.stop();
    if (visible) {
      this.previewGroup.alpha = 1;
      return;
    }
    this.previewFade = this.previewGroup
      .animate({ alpha: 0 }, { duration: PREVIEW_FADE_MS, stopMethod: false })
      .start();
  }

  private renderThumbnail(preview: number, markerX: number): void {
    const thumbnail = this.getThumbnail(preview);
    if (!thumbnail || thumbnail.width <= 0 || thumbnail.height <= 0) {
      this.thumbnail.alpha = 0;
      return;
    }

    // Draw only this thumbnail's tile from the sprite image. Tiles are regions of the shared sprite texture, so moving
    // to the next tile while scrubbing shows it right away instead of reloading and cropping the image.
    const tileKey = `${thumbnail.url}#${thumbnail.x},${thumbnail.y},${thumbnail.width},${thumbnail.height}`;
    if (tileKey !== this.thumbnailTileKey) {
      this.thumbnailTileKey = tileKey;
      this.thumbnail.texture = this.stage.createImageRegion(
        thumbnail.url,
        thumbnail.x,
        thumbnail.y,
        thumbnail.width,
        thumbnail.height,
      );
    }
    const height = Math.round((THUMBNAIL_WIDTH * thumbnail.height) / thumbnail.width);
    this.thumbnail.h = height;
    // Centered on the marker, but kept within the bar's width
    this.thumbnail.x = Math.min(Math.max(markerX - THUMBNAIL_WIDTH / 2, 0), Math.max(this.width - THUMBNAIL_WIDTH, 0));
    this.thumbnail.y = -PREVIEW_LABEL_GAP - this.theme.fontSize - THUMBNAIL_GAP - height;
    this.thumbnail.alpha = 1;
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
