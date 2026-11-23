import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { ActiveCaptionCue } from '../state/CaptionStore';
import { APP_WIDTH } from '../LightningStage';

const CEA608_ROWS = 15;
const CEA608_COLUMNS = 32;
/** CEA-608 captions are laid out in the broadcast title-safe area, the inner 80% of the picture. */
const SAFE_AREA_INSET = 0.1;
/** Share of a grid row kept free around the caption box, as in the HTML overlay. */
const ROW_MARGIN_RATIO = 0.2;
/** Font size relative to the box height inside a row. */
const FONT_TO_BOX_RATIO = 0.75;
/** Average advance width of a monospace glyph relative to its font size. */
const MONOSPACE_CHAR_WIDTH_RATIO = 0.6;
const BOX_PADDING_X = 12;
const SUBTITLE_LINE_GAP = 8;

interface RenderedCue {
  cue: ActiveCaptionCue;
  root: INode;
  box: INode;
  text: ITextNode;
  textWidth: number;
  textHeight: number;
}

/**
 * Renders subtitle and caption cues. CEA-608 cues are placed on the 15 by 32 caption grid inside the title-safe area,
 * in monospace capitals with letter spacing that spreads each character over one grid column, like the HTML overlay's
 * CEA-608 formatting. Other cues are stacked centered at the bottom. All cues move up while the controls are shown.
 */
export class LCaptionOverlay extends LComponent {
  private readonly rendered = new Map<number, RenderedCue>();
  private width = APP_WIDTH;
  private height = 0;
  private controlsVisible = true;

  constructor(context: LComponentContext, parent: INode) {
    super(context, { parent });
  }

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.node.w = width;
    this.node.h = height;
    this.rendered.forEach(entry => this.applyTextStyle(entry));
    this.positionAll();
  }

  /**
   * Moves cues above the control bar while it is visible so they are not covered.
   */
  setControlsVisible(visible: boolean): void {
    if (visible === this.controlsVisible) {
      return;
    }
    this.controlsVisible = visible;
    this.node.animate({ y: this.getPushUp() }, { duration: this.theme.animationDurationMs, stopMethod: false }).start();
  }

  setCues(cues: readonly ActiveCaptionCue[]): void {
    const ids = new Set(cues.map(cue => cue.id));
    this.rendered.forEach((entry, id) => {
      if (!ids.has(id)) {
        entry.root.destroy();
        this.rendered.delete(id);
      }
    });

    cues.forEach(cue => {
      const entry = this.rendered.get(cue.id);
      if (!entry) {
        this.rendered.set(cue.id, this.createCue(cue));
      } else if (entry.cue.text !== cue.text) {
        entry.cue = cue;
        entry.text.text = this.displayText(cue);
      } else {
        entry.cue = cue;
      }
    });

    this.positionAll();
  }

  release(): void {
    this.rendered.forEach(entry => entry.root.destroy());
    this.rendered.clear();
    super.release();
  }

  private createCue(cue: ActiveCaptionCue): RenderedCue {
    const root = this.stage.createNode({ parent: this.node });
    const box = this.stage.createNode({ color: this.theme.colorCaptionBackground, parent: root });
    const text = this.stage.createTextNode({
      x: BOX_PADDING_X,
      text: this.displayText(cue),
      color: this.theme.colorPrimary,
      // The cue stays hidden until it is measured, and the renderer does not lay out hidden text without this
      forceLoad: true,
      parent: root,
    });
    const entry: RenderedCue = { cue, root, box, text, textWidth: 0, textHeight: 0 };

    // The box can only be sized once the text has been laid out
    text.on('loaded', (_target: unknown, payload: { dimensions: { w: number; h: number } }) => {
      entry.textWidth = payload.dimensions.w;
      entry.textHeight = payload.dimensions.h;
      this.positionAll();
    });
    this.applyTextStyle(entry);
    return entry;
  }

  private applyTextStyle(entry: RenderedCue): void {
    const isCea608 = entry.cue.position != null;
    const boxHeight = this.getBoxHeight(isCea608);
    const fontSize = Math.round(boxHeight * FONT_TO_BOX_RATIO);

    entry.text.fontSize = fontSize;
    entry.text.fontFamily = isCea608 ? this.theme.fontFamilyCaptions : this.theme.fontFamily;
    entry.text.letterSpacing = isCea608
      ? Math.max(0, this.getColumnWidth() - fontSize * MONOSPACE_CHAR_WIDTH_RATIO)
      : 0;
    if (!isCea608) {
      // Subtitles wrap and keep their line breaks; CEA-608 rows never wrap
      entry.text.maxWidth = this.width * (1 - 2 * SAFE_AREA_INSET) - 2 * BOX_PADDING_X;
      entry.text.textAlign = 'center';
    }
    entry.text.y = (boxHeight - fontSize) / 2;
    entry.box.h = boxHeight;
  }

  private positionAll(): void {
    const bottomCues: RenderedCue[] = [];

    this.rendered.forEach(entry => {
      entry.box.w = entry.textWidth + 2 * BOX_PADDING_X;
      // Hide boxes until their text is measured, so an empty box never flashes up
      entry.root.alpha = entry.textWidth > 0 ? 1 : 0;

      const position = entry.cue.position;
      if (position) {
        const rowHeight = this.getRowHeight();
        entry.root.x = this.width * SAFE_AREA_INSET + position.column * this.getColumnWidth();
        entry.root.y = this.height * SAFE_AREA_INSET + position.row * rowHeight + (rowHeight * ROW_MARGIN_RATIO) / 2;
      } else {
        bottomCues.push(entry);
      }
    });

    // Newest cue at the bottom, older ones stacked above it
    let bottom = this.height * (1 - SAFE_AREA_INSET);
    for (let i = bottomCues.length - 1; i >= 0; i--) {
      const entry = bottomCues[i];
      const singleLineHeight = this.getBoxHeight(false);
      entry.box.h = Math.max(singleLineHeight, entry.textHeight + (singleLineHeight - entry.text.fontSize));
      bottom -= entry.box.h;
      entry.root.x = (this.width - entry.box.w) / 2;
      entry.root.y = bottom;
      bottom -= SUBTITLE_LINE_GAP;
    }

    this.node.y = this.getPushUp();
  }

  private displayText(cue: ActiveCaptionCue): string {
    // CEA-608 formatting in the skin renders captions in capitals
    return cue.position ? cue.text.toUpperCase() : cue.text;
  }

  private getRowHeight(): number {
    return (this.height * (1 - 2 * SAFE_AREA_INSET)) / CEA608_ROWS;
  }

  private getColumnWidth(): number {
    return (this.width * (1 - 2 * SAFE_AREA_INSET)) / CEA608_COLUMNS;
  }

  private getBoxHeight(isCea608: boolean): number {
    return isCea608 ? this.getRowHeight() * (1 - ROW_MARGIN_RATIO) : this.theme.fontSize * 1.6;
  }

  private getPushUp(): number {
    if (!this.controlsVisible) {
      return 0;
    }
    // Only move as far as needed for the safe-area bottom edge to clear the control bar
    return -Math.max(0, this.theme.controlBarHeight - this.height * SAFE_AREA_INSET);
  }
}
