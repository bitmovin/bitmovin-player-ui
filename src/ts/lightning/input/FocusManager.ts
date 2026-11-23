import { Action, Direction, KeyMap } from '../../spatialnavigation/types';
import { getKeyMapForPlatform } from '../../spatialnavigation/getKeyMapForPlatform';
import { LFocusable } from './LFocusable';

/**
 * Decides whether a key event reaches the focused component. Returns `true` when the event was consumed, e.g. because
 * it only woke up a hidden UI.
 */
export type KeyInterceptor = (input: Direction | Action) => boolean;

/**
 * Moves focus through rows of focusable components: Up/Down switch rows, Left/Right move within a row unless the
 * focused component consumes the direction itself (like a seek bar does).
 */
export class FocusManager {
  private readonly keyMap: KeyMap;
  private readonly rows: LFocusable[][];
  private readonly interceptors: KeyInterceptor[] = [];
  private row = 0;
  private column = 0;
  // Like the skin's FocusVisibilityTracker, focus is only shown once the user navigates with keys
  private focusVisible = false;

  constructor(rows: LFocusable[][], initial?: LFocusable) {
    this.keyMap = getKeyMapForPlatform();
    this.rows = rows.filter(row => row.length > 0);

    const initialRow = initial ? this.rows.findIndex(row => row.indexOf(initial) > -1) : -1;
    if (initialRow > -1) {
      this.row = initialRow;
      this.column = this.rows[initialRow].indexOf(initial);
    }

    document.addEventListener('keydown', this.onKeyDown, true);
  }

  get focused(): LFocusable | undefined {
    return this.rows[this.row]?.[this.column];
  }

  /**
   * Interceptors run before focus handling, in registration order, and can consume the input.
   */
  addInterceptor(interceptor: KeyInterceptor): void {
    this.interceptors.push(interceptor);
  }

  release(): void {
    document.removeEventListener('keydown', this.onKeyDown, true);
    this.interceptors.length = 0;
  }

  /**
   * Handles a mapped input. Exposed separately from the DOM listener so it can be driven directly in tests.
   * @returns whether the input was consumed
   */
  handleInput(input: Direction | Action, repeat = false): boolean {
    const revealsFocus = !this.focusVisible;
    if (revealsFocus) {
      this.focusVisible = true;
      this.focused?.onFocus();
    }

    if (this.interceptors.some(interceptor => interceptor(input))) {
      return true;
    }
    // The first arrow press only shows where focus is, so it does not unexpectedly move focus or seek
    if (revealsFocus && input !== Action.SELECT && input !== Action.BACK) {
      return true;
    }

    const focused = this.focused;
    if (!focused) {
      return false;
    }

    if (input === Action.SELECT) {
      return focused.handleSelect?.() ?? false;
    }
    if (input === Action.BACK) {
      return false;
    }
    if (focused.handleDirection?.(input, repeat)) {
      return true;
    }
    return this.moveFocus(input);
  }

  private moveFocus(direction: Direction): boolean {
    let row = this.row;
    let column = this.column;

    switch (direction) {
      case Direction.UP:
        row--;
        break;
      case Direction.DOWN:
        row++;
        break;
      case Direction.LEFT:
        column--;
        break;
      case Direction.RIGHT:
        column++;
        break;
    }

    if (row < 0 || row >= this.rows.length) {
      return false;
    }
    if (row !== this.row) {
      // Keep the column when possible so moving up and down again returns to the same component
      column = Math.min(column, this.rows[row].length - 1);
    }
    if (column < 0 || column >= this.rows[row].length) {
      return false;
    }

    this.focused?.onBlur();
    this.row = row;
    this.column = column;
    this.focused?.onFocus();
    return true;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const input = this.keyMap[event.keyCode];
    if (input == null) {
      return;
    }
    if (this.handleInput(input, event.repeat)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
}
