import { INode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';
import { LFocusable } from '../input/LFocusable';
import { LPointerTarget } from '../input/LPointerTarget';

/**
 * Icon button like the skin's control bar buttons: an icon with padding around it, and focus shown as a translucent
 * rounded background, which also shows while the mouse hovers it. Subclasses switch the icon from player state.
 */
export class LIconButton extends LComponent implements LFocusable, LPointerTarget {
  private readonly onSelect: () => void;
  private readonly onHighlightChange: ((highlighted: boolean) => void) | undefined;
  private readonly focusHighlight: INode;
  private readonly icon: INode;
  private iconSrc: string;
  private available = true;
  private focused = false;
  private hovered = false;
  private highlighted = false;

  /**
   * @param onHighlightChange called when the button starts or stops showing its highlight, from focus or hover
   */
  constructor(
    context: LComponentContext,
    parent: INode,
    icon: string,
    onSelect: () => void,
    onHighlightChange?: (highlighted: boolean) => void,
  ) {
    const { theme } = context;
    const size = theme.iconSize + 2 * theme.buttonPadding;
    super(context, { w: size, h: size, parent });
    this.onSelect = onSelect;
    this.onHighlightChange = onHighlightChange;

    this.focusHighlight = this.stage.createNode({
      w: size,
      h: size,
      color: theme.colorFocus,
      shader: this.stage.createRoundedShader(theme.focusRadius),
      alpha: 0,
      parent: this.node,
    });
    this.icon = this.stage.createNode({
      x: theme.buttonPadding,
      y: theme.buttonPadding,
      w: theme.iconSize,
      h: theme.iconSize,
      src: icon,
      imageType: 'svg',
      color: theme.colorPrimary,
      parent: this.node,
    });
    this.iconSrc = icon;
  }

  get size(): number {
    return this.node.w;
  }

  setIcon(icon: string): void {
    if (icon !== this.iconSrc) {
      this.iconSrc = icon;
      this.icon.src = icon;
    }
  }

  /**
   * Hides the button and takes it out of focus navigation, e.g. when the player does not support its feature.
   */
  setAvailable(available: boolean): void {
    this.available = available;
    this.node.alpha = available ? 1 : 0;
  }

  isFocusable(): boolean {
    return this.available;
  }

  onFocus(): void {
    this.focused = true;
    this.updateHighlight();
  }

  onBlur(): void {
    this.focused = false;
    this.updateHighlight();
  }

  handleSelect(): boolean {
    this.onSelect();
    return true;
  }

  onPointerHover(hovered: boolean): void {
    this.hovered = hovered;
    this.updateHighlight();
  }

  onClick(): void {
    this.onSelect();
  }

  private updateHighlight(): void {
    const highlighted = this.focused || this.hovered;
    this.focusHighlight.alpha = highlighted ? 1 : 0;
    if (highlighted !== this.highlighted) {
      this.highlighted = highlighted;
      this.onHighlightChange?.(highlighted);
    }
  }
}
