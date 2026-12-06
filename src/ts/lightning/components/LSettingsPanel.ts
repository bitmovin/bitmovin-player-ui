import { IAnimationController, INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { PlayerViewState, TrackOption } from '../state/PlayerViewState';
import { PlayerActions } from '../state/PlayerActions';
import { LFocusable } from '../input/LFocusable';
import { LPointerTarget } from '../input/LPointerTarget';
import { LightningIcons } from '../theme/LightningIcons';
import { APP_WIDTH } from '../LightningStage';
import { i18n } from '../../localization/i18n';
import { Direction } from '../../spatialnavigation/types';

/** Panel sizes follow the skin's settings panel: at least 40% of the player wide, at most 60% high. */
const MIN_WIDTH_RATIO = 0.4;
const MAX_HEIGHT_RATIO = 0.6;
/** Space between the panel and the top of the control bar. */
const CONTROL_BAR_GAP = 12;
const RADIUS = 16;
const ITEM_PADDING = 16;
const CHECK_GAP = 16;
const SCROLL_DURATION_MS = 150;

interface PanelEntry {
  readonly kind: 'subtitle' | 'audio';
  /** `null` is the "off" entry of the subtitle section. */
  readonly id: string | null;
  readonly label: string;
}

/**
 * Settings panel with subtitle and audio track lists, styled like the skin's settings panel. Up/Down move through
 * the entries, Select applies one and keeps the panel open, Back closes it. Lists longer than the panel scroll with
 * the focus. With a mouse, hovering highlights an entry, clicking applies it, and the wheel scrolls the list.
 */
export class LSettingsPanel extends LComponent implements LPointerTarget {
  private readonly actions: PlayerActions;
  private readonly onClose: () => void;
  private readonly onItemsChanged: () => void;
  private readonly viewport: INode;
  private readonly content: INode;
  private items: LPanelItem[] = [];
  private headers: INode[] = [];
  private structureKey = '';
  private stageHeight = 0;
  private open = false;
  private hoveredItem: LPanelItem | null = null;
  private scroll: IAnimationController | null = null;

  /**
   * @param onClose asks the owner to close the panel, e.g. on Back
   * @param onItemsChanged called when entries were rebuilt while the panel is open, so focus can move to the new ones
   */
  constructor(
    context: LComponentContext,
    parent: INode,
    actions: PlayerActions,
    onClose: () => void,
    onItemsChanged: () => void,
  ) {
    super(context, {
      w: APP_WIDTH * MIN_WIDTH_RATIO,
      color: context.theme.colorPanelBackground,
      shader: context.stage.createRoundedShader(RADIUS),
      alpha: 0,
      parent,
    });
    this.actions = actions;
    this.onClose = onClose;
    this.onItemsChanged = onItemsChanged;
    // Clipping is rectangular and ignores the rounded shader, so rows drawn into the corners would square them off.
    // The list is inset by the corner radius instead. Nodes default to opaque white; these must only hold the rows.
    this.viewport = this.stage.createNode({
      y: RADIUS,
      w: this.node.w,
      color: 0x00000000,
      clipping: true,
      parent: this.node,
    });
    this.content = this.stage.createNode({ w: this.node.w, color: 0x00000000, parent: this.viewport });
  }

  get isOpen(): boolean {
    return this.open;
  }

  /**
   * Whether there is anything to choose from. Players can report no subtitle and no audio tracks for a stream.
   */
  get hasEntries(): boolean {
    return this.items.length > 0;
  }

  /**
   * Focusable entries, one per row.
   */
  get focusRows(): LFocusable[][] {
    return this.items.map(item => [item]);
  }

  /**
   * The selected subtitle entry, so opening the panel starts where the user most likely wants to change something.
   */
  get initialFocus(): LFocusable | undefined {
    return this.items.find(item => item.entry.kind === 'subtitle' && item.selected) ?? this.items[0];
  }

  setOpen(open: boolean): void {
    this.open = open;
    if (open) {
      this.show();
    } else {
      this.hide();
    }
  }

  layout(_width: number, height: number): void {
    this.stageHeight = height;
    this.applyHeight();
  }

  update(state: Readonly<PlayerViewState>): void {
    const entries = getEntries(state);
    const structureKey = JSON.stringify(entries);
    if (structureKey !== this.structureKey) {
      this.structureKey = structureKey;
      this.rebuild(state);
      if (this.open) {
        this.onItemsChanged();
      }
    }
    this.items.forEach(item => item.setSelected(isSelected(item.entry, state)));
  }

  release(): void {
    this.scroll?.stop();
    this.items.forEach(item => item.release());
    super.release();
  }

  /**
   * Scrolls the list so the focused entry is fully visible.
   */
  scrollTo(item: LPanelItem): void {
    const visibleHeight = this.viewport.h;
    const itemTop = item.root.y;
    const itemBottom = itemTop + item.root.h;
    let offset = -this.content.y;
    if (itemTop < offset) {
      offset = itemTop;
    } else if (itemBottom > offset + visibleHeight) {
      offset = itemBottom - visibleHeight;
    }
    this.scroll?.stop();
    this.scroll = this.content.animate({ y: -offset }, { duration: SCROLL_DURATION_MS, stopMethod: false }).start();
  }

  onPointerHover(hovered: boolean): void {
    if (!hovered) {
      this.setHoveredItem(null);
    }
  }

  onPointerMove(_x: number, y: number): void {
    this.setHoveredItem(this.itemAt(y));
  }

  onClick(_x: number, y: number): void {
    const item = this.itemAt(y);
    if (item) {
      this.select(item.entry);
    }
  }

  onWheel(deltaY: number): boolean {
    const maxOffset = Math.max(this.content.h - this.viewport.h, 0);
    if (!this.open || maxOffset === 0) {
      return false;
    }
    this.scroll?.stop();
    this.content.y = -Math.min(Math.max(-this.content.y + deltaY, 0), maxOffset);
    this.setHoveredItem(null);
    return true;
  }

  /**
   * The entry at a height inside the panel, taking the scroll position into account.
   */
  private itemAt(y: number): LPanelItem | null {
    if (!this.open) {
      return null;
    }
    const viewportY = y - this.viewport.y;
    if (viewportY < 0 || viewportY >= this.viewport.h) {
      return null;
    }
    const contentY = viewportY - this.content.y;
    return this.items.find(item => contentY >= item.root.y && contentY < item.root.y + item.root.h) ?? null;
  }

  private setHoveredItem(item: LPanelItem | null): void {
    if (item !== this.hoveredItem) {
      this.hoveredItem?.setHovered(false);
      this.hoveredItem = item;
      item?.setHovered(true);
    }
  }

  private rebuild(state: Readonly<PlayerViewState>): void {
    this.hoveredItem = null;
    this.items.forEach(item => item.release());
    this.headers.forEach(header => header.destroy());
    this.items = [];
    this.headers = [];

    const { theme } = this.context;
    const itemHeight = theme.iconSize + 2 * ITEM_PADDING;
    let y = 0;
    const addSection = (title: string, entries: PanelEntry[]) => {
      if (entries.length === 0) {
        return;
      }
      const header = this.stage.createNode({
        y,
        w: this.node.w,
        h: itemHeight,
        color: theme.colorPanelTitleBackground,
        parent: this.content,
      });
      this.stage.createTextNode({
        x: theme.padding,
        y: (itemHeight - theme.fontSize) / 2,
        text: title,
        fontFamily: theme.fontFamily,
        fontSize: theme.fontSize,
        color: theme.colorPrimary,
        parent: header,
      });
      this.headers.push(header);
      y += itemHeight;

      entries.forEach(entry => {
        const item = new LPanelItem(this.context, this.content, entry, this.node.w, itemHeight, this);
        item.root.y = y;
        item.setSelected(isSelected(entry, state));
        this.items.push(item);
        y += itemHeight;
      });
    };

    const allEntries = getEntries(state);
    addSection(
      localize('settings.subtitles'),
      allEntries.filter(entry => entry.kind === 'subtitle'),
    );
    addSection(
      localize('settings.audio.track'),
      allEntries.filter(entry => entry.kind === 'audio'),
    );

    this.content.h = y;
    this.content.y = 0;
    this.applyHeight();
  }

  private applyHeight(): void {
    // Sits above the whole control bar so the seek bar stays visible while the panel is open
    const bottom = this.stageHeight - this.theme.controlBarHeight - CONTROL_BAR_GAP;
    const maxHeight = Math.min(this.stageHeight * MAX_HEIGHT_RATIO, bottom - this.theme.padding);
    // Very short players leave no room for the list
    this.viewport.h = Math.max(Math.min(this.content.h, maxHeight - 2 * RADIUS), 0);
    this.node.h = this.viewport.h + 2 * RADIUS;
    this.node.x = APP_WIDTH - this.theme.padding - this.node.w;
    this.node.y = bottom - this.node.h;
  }

  /**
   * Applies an entry; called by its row.
   */
  select(entry: PanelEntry): void {
    if (entry.kind === 'audio') {
      this.actions.selectAudio(entry.id);
    } else {
      this.actions.selectSubtitle(entry.id);
    }
  }

  /**
   * Asks the owner to close the panel; called by rows on Back or Left.
   */
  close(): void {
    this.onClose();
  }
}

/**
 * One selectable row of the settings panel: a check mark for the active entry and its label.
 */
class LPanelItem extends LComponent implements LFocusable {
  readonly entry: PanelEntry;
  private readonly panel: LSettingsPanel;
  private readonly highlight: INode;
  private readonly check: INode;
  private readonly label: ITextNode;
  private isSelectedEntry = false;
  private focused = false;
  private hovered = false;

  constructor(
    context: LComponentContext,
    parent: INode,
    entry: PanelEntry,
    width: number,
    height: number,
    panel: LSettingsPanel,
  ) {
    super(context, { w: width, h: height, parent });
    this.entry = entry;
    this.panel = panel;
    const { theme } = context;

    this.highlight = this.stage.createNode({
      w: width,
      h: height,
      color: theme.colorFocus,
      alpha: 0,
      parent: this.node,
    });
    this.check = this.stage.createNode({
      x: theme.padding,
      y: ITEM_PADDING,
      w: theme.iconSize,
      h: theme.iconSize,
      src: LightningIcons.check,
      imageType: 'svg',
      color: theme.colorPrimary,
      alpha: 0,
      parent: this.node,
    });
    this.label = this.stage.createTextNode({
      x: theme.padding + theme.iconSize + CHECK_GAP,
      y: (height - theme.fontSize) / 2,
      text: entry.label,
      fontFamily: theme.fontFamily,
      fontSize: theme.fontSize,
      color: theme.colorPrimary,
      maxWidth: width - (theme.padding + theme.iconSize + CHECK_GAP) - theme.padding,
      maxLines: 1,
      overflowSuffix: '…',
      parent: this.node,
    });
  }

  get selected(): boolean {
    return this.isSelectedEntry;
  }

  setSelected(selected: boolean): void {
    this.isSelectedEntry = selected;
    this.check.alpha = selected ? 1 : 0;
  }

  setHovered(hovered: boolean): void {
    this.hovered = hovered;
    this.updateHighlight();
  }

  onFocus(): void {
    this.focused = true;
    this.updateHighlight();
    this.panel.scrollTo(this);
  }

  onBlur(): void {
    this.focused = false;
    this.updateHighlight();
  }

  handleSelect(): boolean {
    this.panel.select(this.entry);
    return true;
  }

  handleBack(): boolean {
    this.panel.close();
    return true;
  }

  handleDirection(direction: Direction): boolean {
    // Left closes the panel like the skin's back navigation; Right has nothing to open
    if (direction === Direction.LEFT) {
      this.panel.close();
      return true;
    }
    return direction === Direction.RIGHT;
  }

  private updateHighlight(): void {
    this.highlight.alpha = this.focused || this.hovered ? 1 : 0;
  }
}

function getEntries(state: Readonly<PlayerViewState>): PanelEntry[] {
  const subtitles: PanelEntry[] =
    state.subtitles.length > 0
      ? [
          { kind: 'subtitle', id: null, label: localize('off') },
          ...state.subtitles.map(track => toEntry('subtitle', track)),
        ]
      : [];
  return [...subtitles, ...state.audioTracks.map(track => toEntry('audio', track))];
}

function toEntry(kind: PanelEntry['kind'], track: TrackOption): PanelEntry {
  return { kind, id: track.id, label: track.label };
}

function isSelected(entry: PanelEntry, state: Readonly<PlayerViewState>): boolean {
  if (entry.kind === 'audio') {
    return state.audioTracks.some(track => track.id === entry.id && track.selected);
  }
  if (entry.id === null) {
    return !state.subtitles.some(track => track.selected);
  }
  return state.subtitles.some(track => track.id === entry.id && track.selected);
}

function localize(key: string): string {
  const text = i18n.performLocalization(i18n.getLocalizer(key)) as string;
  // The skin's vocabulary has "off" in lower case for use inside sentences
  return text.charAt(0).toUpperCase() + text.slice(1);
}
