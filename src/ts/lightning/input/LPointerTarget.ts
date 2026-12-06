import { INode } from '@lightningjs/renderer';

/**
 * A component that reacts to mouse and touch input in the Lightning UI. The {@link PointerManager} hit-tests the
 * component's root node and passes positions relative to its top-left corner, in stage coordinates.
 */
export interface LPointerTarget {
  readonly root: INode;
  /**
   * Extra stage pixels around the root node that still count as a hit, for targets thinner than a pointer.
   */
  readonly hitPadding?: number;
  /**
   * A mouse moved onto or off the target. Touch input does not hover.
   */
  onPointerHover?(hovered: boolean): void;
  /**
   * The pointer moved while hovering the target or while dragging it.
   */
  onPointerMove?(x: number, y: number): void;
  /**
   * A press started on the target. Return `true` to drag: the target then receives every move until the press ends
   * in {@link onPointerUp}, even outside its bounds, and no click.
   */
  onPointerDown?(x: number, y: number): boolean;
  /**
   * A drag ended, also when the browser cancelled it.
   */
  onPointerUp?(x: number, y: number): void;
  /**
   * A press started and ended on the target without dragging.
   */
  onClick?(x: number, y: number): void;
  /**
   * The wheel turned over the target. Return `true` when it was used, so the page does not scroll.
   */
  onWheel?(deltaY: number): boolean;
}
