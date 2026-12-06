import { INode } from '@lightningjs/renderer';
import { LPointerTarget } from './LPointerTarget';

/**
 * The DOM element that receives pointer input over the stage, and the mapping from page to stage coordinates.
 */
export interface PointerSurface {
  readonly element: HTMLElement;
  toStagePoint(clientX: number, clientY: number): { x: number; y: number };
}

export interface PointerCallbacks {
  /**
   * Any pointer input over the stage. Return `true` to swallow a press, e.g. when a tap only revealed hidden controls.
   * @param press whether the input is the start of a press rather than a move
   */
  onActivity(press: boolean, pointerType: string): boolean;
  /**
   * A press started and ended outside every target.
   */
  onBackgroundClick(pointerType: string): void;
  /**
   * A mouse moved onto a target or off all targets.
   */
  onHoverChange(hovering: boolean): void;
}

interface Hit {
  target: LPointerTarget;
  x: number;
  y: number;
}

interface Press {
  target: LPointerTarget | null;
  dragging: boolean;
  pointerType: string;
  lastX: number;
  lastY: number;
}

// Pointer events need Chromium 55; the 2018 webOS browser (Chromium 53) only has mouse events, which is also what its
// Magic Remote pointer produces
const EVENTS =
  typeof window !== 'undefined' && typeof window.PointerEvent === 'function'
    ? { down: 'pointerdown', move: 'pointermove', up: 'pointerup', cancel: 'pointercancel', leave: 'pointerleave' }
    : { down: 'mousedown', move: 'mousemove', up: 'mouseup', cancel: null, leave: 'mouseleave' };

/**
 * Turns mouse and touch input over the stage into hover, click, drag and wheel calls on {@link LPointerTarget}s. The
 * Lightning canvas has no DOM per component, so targets are hit-tested against their root node bounds; targets
 * registered later are on top. Targets inside a node with zero alpha are not hit.
 */
export class PointerManager {
  private readonly surface: PointerSurface;
  private readonly callbacks: PointerCallbacks;
  private readonly targets: LPointerTarget[] = [];
  private hovered: LPointerTarget | null = null;
  private press: Press | null = null;
  private lastMoveX = NaN;
  private lastMoveY = NaN;

  constructor(surface: PointerSurface, callbacks: PointerCallbacks) {
    this.surface = surface;
    this.callbacks = callbacks;

    const element = surface.element;
    element.addEventListener(EVENTS.down, this.onDown);
    element.addEventListener(EVENTS.move, this.onMove);
    element.addEventListener(EVENTS.leave, this.onLeave);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('cursorStateChange', this.onCursorStateChange);
  }

  register(target: LPointerTarget): void {
    this.targets.push(target);
  }

  /**
   * Ends the hover, e.g. when the user switched to keys. A cursor that rests on a target would otherwise keep it
   * hovered: webOS hides the Magic Remote cursor on key presses without a leave event.
   */
  clearHover(): void {
    if (!this.press) {
      this.setHovered(null);
    }
  }

  release(): void {
    const element = this.surface.element;
    element.removeEventListener(EVENTS.down, this.onDown);
    element.removeEventListener(EVENTS.move, this.onMove);
    element.removeEventListener(EVENTS.leave, this.onLeave);
    element.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('cursorStateChange', this.onCursorStateChange);
    this.removeDocumentListeners();
    this.press = null;
    this.hovered = null;
    this.targets.length = 0;
  }

  /**
   * The topmost visible target under a page position.
   */
  hitTest(clientX: number, clientY: number): Hit | null {
    const point = this.surface.toStagePoint(clientX, clientY);
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const target = this.targets[i];
      const node = target.root;
      const padding = target.hitPadding ?? 0;
      const x = point.x - node.absX;
      const y = point.y - node.absY;
      if (x >= -padding && x < node.w + padding && y >= -padding && y < node.h + padding && isVisible(node)) {
        return { target, x, y };
      }
    }
    return null;
  }

  private readonly onDown = (event: MouseEvent): void => {
    // Only the primary button, and only one press at a time
    if (event.button !== 0 || this.press) {
      return;
    }
    const pointerType = getPointerType(event);
    const hit = this.hitTest(event.clientX, event.clientY);
    if (this.callbacks.onActivity(true, pointerType)) {
      return;
    }

    const dragging = hit?.target.onPointerDown?.(hit.x, hit.y) ?? false;
    this.press = {
      target: hit?.target ?? null,
      dragging,
      pointerType,
      lastX: hit?.x ?? 0,
      lastY: hit?.y ?? 0,
    };
    if (dragging) {
      // Keeps the browser from selecting text or dragging the canvas as an image
      event.preventDefault();
    }
    // Follow the press on the document so a drag continues, and a release is seen, outside the stage
    document.addEventListener(EVENTS.move, this.onPressMove);
    document.addEventListener(EVENTS.up, this.onPressEnd);
    if (EVENTS.cancel) {
      document.addEventListener(EVENTS.cancel, this.onPressCancel);
    }
  };

  private readonly onMove = (event: MouseEvent): void => {
    // Moves during a press are handled by the document listener. Some browsers also report a move without one when
    // content changes under a resting cursor, which must not count as activity.
    if (this.press || (event.clientX === this.lastMoveX && event.clientY === this.lastMoveY)) {
      return;
    }
    this.lastMoveX = event.clientX;
    this.lastMoveY = event.clientY;

    const pointerType = getPointerType(event);
    this.callbacks.onActivity(false, pointerType);
    if (pointerType === 'touch') {
      return;
    }
    const hit = this.hitTest(event.clientX, event.clientY);
    this.setHovered(hit?.target ?? null);
    hit?.target.onPointerMove?.(hit.x, hit.y);
  };

  private readonly onLeave = (): void => {
    if (!this.press) {
      this.setHovered(null);
    }
  };

  // webOS reports the Magic Remote cursor appearing and disappearing with this document event
  private readonly onCursorStateChange = (event: Event): void => {
    if (!(event as CustomEvent<{ visibility?: boolean }>).detail?.visibility) {
      this.clearHover();
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    this.callbacks.onActivity(false, 'mouse');
    const hit = this.hitTest(event.clientX, event.clientY);
    if (hit?.target.onWheel?.(event.deltaY)) {
      event.preventDefault();
    }
  };

  private readonly onPressMove = (event: MouseEvent): void => {
    const press = this.press;
    this.callbacks.onActivity(false, press.pointerType);
    if (!press.dragging) {
      return;
    }
    const point = this.toTargetPoint(press.target, event);
    press.lastX = point.x;
    press.lastY = point.y;
    press.target.onPointerMove?.(point.x, point.y);
  };

  private readonly onPressEnd = (event: MouseEvent): void => {
    const press = this.press;
    this.press = null;
    this.removeDocumentListeners();

    if (press.dragging) {
      const point = this.toTargetPoint(press.target, event);
      press.target.onPointerUp?.(point.x, point.y);
    } else {
      const hit = this.hitTest(event.clientX, event.clientY);
      if (!press.target && !hit) {
        this.callbacks.onBackgroundClick(press.pointerType);
      } else if (press.target && hit?.target === press.target) {
        press.target.onClick?.(hit.x, hit.y);
      }
    }

    if (press.pointerType !== 'touch') {
      this.setHovered(this.hitTest(event.clientX, event.clientY)?.target ?? null);
    }
  };

  private readonly onPressCancel = (): void => {
    const press = this.press;
    this.press = null;
    this.removeDocumentListeners();
    if (press.dragging) {
      press.target.onPointerUp?.(press.lastX, press.lastY);
    }
  };

  private removeDocumentListeners(): void {
    document.removeEventListener(EVENTS.move, this.onPressMove);
    document.removeEventListener(EVENTS.up, this.onPressEnd);
    if (EVENTS.cancel) {
      document.removeEventListener(EVENTS.cancel, this.onPressCancel);
    }
  }

  private setHovered(target: LPointerTarget | null): void {
    if (target === this.hovered) {
      return;
    }
    const previous = this.hovered;
    this.hovered = target;
    previous?.onPointerHover?.(false);
    target?.onPointerHover?.(true);
    this.callbacks.onHoverChange(target !== null);
  }

  private toTargetPoint(target: LPointerTarget, event: MouseEvent): { x: number; y: number } {
    const point = this.surface.toStagePoint(event.clientX, event.clientY);
    return { x: point.x - target.root.absX, y: point.y - target.root.absY };
  }
}

function getPointerType(event: MouseEvent): string {
  return (event as PointerEvent).pointerType || 'mouse';
}

function isVisible(node: INode | null): boolean {
  for (let current = node; current; current = current.parent) {
    if (current.alpha <= 0) {
      return false;
    }
  }
  return true;
}
