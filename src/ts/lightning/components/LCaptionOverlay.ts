import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { ActiveCaptionCue } from '../state/CaptionStore';
import { APP_WIDTH } from '../LightningStage';
import { Timeout } from '../../utils/Timeout';

const CEA608_ROWS = 15;
const CEA608_COLUMNS = 32;
/** CEA-608 captions are laid out in the broadcast title-safe area, the inner 80% of the picture. */
const SAFE_AREA_INSET = 0.1;
/** Share of a grid row kept free around the caption box, as in the HTML overlay. */
const ROW_MARGIN_RATIO = 0.2;
/** Font size relative to the box height inside a row. */
const FONT_TO_BOX_RATIO = 0.75;
const BOX_PADDING_X = 12;
const SUBTITLE_LINE_GAP = 8;
const PAINT_ON_FADE_MS = 120;

interface RenderedCue {
  cue: ActiveCaptionCue;
  root: INode;
  box: INode;
  /** Subtitles: one text node for the whole cue. */
  text: ITextNode | null;
  /** CEA-608: one text node per grid cell, `null` for spaces. */
  cells: (ITextNode | null)[];
  /** CEA-608: number of leading cells already painted on; the rest wait for the reveal ticker. */
  revealed: number;
  textWidth: number;
  textHeight: number;
}

/**
 * Renders subtitle and caption cues. CEA-608 cues are placed on the 15 by 32 caption grid inside the title-safe area,
 * in capitals like the HTML overlay's CEA-608 formatting, with every character centered in its own grid cell. That
 * keeps rows aligned to the grid with any font, also on TVs without a monospace font, and lets an update that adds
 * characters to a row draw only the new ones. Other cues are stacked centered at the bottom. All cues move up while
 * the controls are shown.
 *
 * With paint-on enabled, the characters of a CEA-608 row appear one after another at a fixed rate and the caption box
 * grows with them. The player delivers CEA-608 rows complete, without per-character timing, so this reveals rows the
 * way a paint-on caption would look rather than at the times the characters were sent.
 */
export class LCaptionOverlay extends LComponent {
  private readonly rendered = new Map<number, RenderedCue>();
  private width = APP_WIDTH;
  private height = 0;
  private controlsVisible = true;
  private readonly paintOnTicker: Timeout | null;

  /**
   * @param paintOnCharactersPerSecond reveal rate for CEA-608 characters, or `null` to show rows at once
   */
  constructor(context: LComponentContext, parent: INode, paintOnCharactersPerSecond: number | null = null) {
    super(context, { parent });
    this.paintOnTicker =
      paintOnCharactersPerSecond > 0
        ? new Timeout(1000 / paintOnCharactersPerSecond, () => this.revealNextCharacters(), true)
        : null;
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
        if (entry.text) {
          entry.text.text = this.displayText(cue);
        } else {
          this.updateCells(entry);
        }
      } else {
        entry.cue = cue;
      }
    });

    this.positionAll();
  }

  release(): void {
    this.paintOnTicker?.clear();
    this.rendered.forEach(entry => entry.root.destroy());
    this.rendered.clear();
    super.release();
  }

  private createCue(cue: ActiveCaptionCue): RenderedCue {
    const root = this.stage.createNode({ parent: this.node });
    const box = this.stage.createNode({ color: this.theme.colorCaptionBackground, parent: root });

    if (cue.position) {
      const entry: RenderedCue = { cue, root, box, text: null, cells: [], revealed: 0, textWidth: 0, textHeight: 0 };
      this.updateCells(entry);
      this.applyTextStyle(entry);
      return entry;
    }

    const text = this.stage.createTextNode({
      x: BOX_PADDING_X,
      text: this.displayText(cue),
      color: this.theme.colorPrimary,
      // The cue stays hidden until it is measured, and the renderer does not lay out hidden text without this
      forceLoad: true,
      parent: root,
    });
    const entry: RenderedCue = { cue, root, box, text, cells: [], revealed: 0, textWidth: 0, textHeight: 0 };

    // The box can only be sized once the text has been laid out
    text.on('loaded', (_target: unknown, payload: { dimensions: { w: number; h: number } }) => {
      entry.textWidth = payload.dimensions.w;
      entry.textHeight = payload.dimensions.h;
      this.positionAll();
    });
    this.applyTextStyle(entry);
    return entry;
  }

  /**
   * Syncs the per-cell text nodes of a CEA-608 row with its text. Cells whose character did not change are kept, so a
   * row that grows only gets nodes for the new characters.
   */
  private updateCells(entry: RenderedCue): void {
    const chars = Array.from(this.displayText(entry.cue));
    const cells = entry.cells;

    for (let i = 0; i < Math.max(chars.length, cells.length); i++) {
      const char = chars[i];
      const cell = cells[i];
      const wanted = char != null && char.trim() !== '' ? char : null;

      if (cell && wanted !== null && cell.text === wanted) {
        continue;
      }
      cell?.destroy();
      cells[i] = wanted === null ? null : this.createCell(entry, i, wanted);
      // Changed characters inside the painted part are shown right away; only new characters are painted on
      if (cells[i] && i >= entry.revealed && this.paintOnTicker) {
        cells[i].alpha = 0;
      }
    }
    cells.length = chars.length;

    if (!this.paintOnTicker) {
      entry.revealed = chars.length;
    } else {
      entry.revealed = Math.min(entry.revealed, chars.length);
      if (entry.revealed < chars.length && !this.paintOnTicker.isActive()) {
        this.paintOnTicker.start();
      }
    }
    entry.textWidth = entry.revealed * this.getColumnWidth();
  }

  /**
   * Paints on the next character of every CEA-608 row that still has hidden ones. Spaces are passed over without a
   * tick of their own, like a decoder that only shows a space once the next character arrives.
   */
  private revealNextCharacters(): void {
    let pending = false;

    this.rendered.forEach(entry => {
      if (entry.text || entry.revealed >= entry.cells.length) {
        return;
      }
      while (entry.revealed < entry.cells.length && !entry.cells[entry.revealed]) {
        entry.revealed++;
      }
      const cell = entry.cells[entry.revealed];
      if (cell) {
        cell.animate({ alpha: 1 }, { duration: PAINT_ON_FADE_MS, stopMethod: false }).start();
        entry.revealed++;
      }
      entry.textWidth = entry.revealed * this.getColumnWidth();
      pending = pending || entry.revealed < entry.cells.length;
    });

    if (!pending) {
      this.paintOnTicker.clear();
    }
    this.positionAll();
  }

  private createCell(entry: RenderedCue, index: number, char: string): ITextNode {
    const cell = this.stage.createTextNode({
      text: char,
      color: this.theme.colorPrimary,
      fontFamily: this.theme.fontFamilyCaptions,
      // Centered in its grid cell; the center can only be applied once the glyph is measured
      mountX: 0.5,
      forceLoad: true,
      parent: entry.root,
    });
    this.applyCellStyle(cell, index);
    return cell;
  }

  private applyCellStyle(cell: ITextNode, index: number): void {
    const boxHeight = this.getBoxHeight(true);
    const fontSize = Math.round(boxHeight * FONT_TO_BOX_RATIO);
    const columnWidth = this.getColumnWidth();
    cell.fontSize = fontSize;
    cell.x = index * columnWidth + columnWidth / 2;
    cell.y = (boxHeight - fontSize) / 2;
  }

  private applyTextStyle(entry: RenderedCue): void {
    const isCea608 = entry.cue.position != null;
    const boxHeight = this.getBoxHeight(isCea608);
    entry.box.h = boxHeight;

    if (!entry.text) {
      entry.cells.forEach((cell, index) => cell && this.applyCellStyle(cell, index));
      entry.textWidth = entry.revealed * this.getColumnWidth();
      return;
    }

    const fontSize = Math.round(boxHeight * FONT_TO_BOX_RATIO);
    entry.text.fontSize = fontSize;
    entry.text.fontFamily = this.theme.fontFamily;
    // Subtitles wrap and keep their line breaks
    entry.text.maxWidth = this.width * (1 - 2 * SAFE_AREA_INSET) - 2 * BOX_PADDING_X;
    entry.text.textAlign = 'center';
    entry.text.y = (boxHeight - fontSize) / 2;
  }

  private positionAll(): void {
    const bottomCues: RenderedCue[] = [];

    this.rendered.forEach(entry => {
      const position = entry.cue.position;
      // CEA-608 boxes cover exactly the row's grid cells; subtitle boxes wrap their measured text
      entry.box.w = position ? entry.textWidth : entry.textWidth + 2 * BOX_PADDING_X;
      // Hide boxes until their text is measured, so an empty box never flashes up
      entry.root.alpha = entry.textWidth > 0 ? 1 : 0;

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
