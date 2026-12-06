import { Action, Direction, KeyMap } from '../../spatialnavigation/types';
import { getKeyMapForPlatform } from '../../spatialnavigation/getKeyMapForPlatform';
import { LFocusable } from './LFocusable';

/**
 * Decides whether a key event reaches the focused component. Returns `true` when the event was consumed, e.g. because
 * it only woke up a hidden UI.
 */
export type KeyInterceptor = (input: Direction | Action) => boolean;

interface FocusScope {
  rows: LFocusable[][];
  row: number;
  column: number;
}

/**
 * Moves focus through rows of focusable components: Up/Down switch rows, Left/Right move within a row unless the
 * focused component consumes the direction itself (like a seek bar does). Panels push their own scope so focus stays
 * inside them until they pop it again, which restores the previous focus.
 */
export class FocusManager {
  private readonly keyMap: KeyMap;
  private readonly scopes: FocusScope[] = [];
  private readonly interceptors: KeyInterceptor[] = [];
  // Like the skin's FocusVisibilityTracker, focus is only shown once the user navigates with keys
  private focusVisible = false;
  // Key codes currently held, for platforms that do not set `KeyboardEvent.repeat` on auto-repeated presses
  private readonly pressedKeys = new Set<number>();

  constructor(rows: LFocusable[][], initial?: LFocusable) {
    this.keyMap = getKeyMapForPlatform();
    this.scopes.push(createScope(rows, initial));

    document.addEventListener('keydown', this.onKeyDown, true);
    document.addEventListener('keyup', this.onKeyUp, true);
    // Key releases are not delivered while the page has no focus, so forget held keys when it loses focus
    window.addEventListener('blur', this.onWindowBlur);
  }

  get focused(): LFocusable | undefined {
    const scope = this.scope;
    return scope.rows[scope.row]?.[scope.column];
  }

  /**
   * Moves focus into a nested scope such as a panel. Focus stays shown when the panel was opened with keys and stays
   * hidden when it was opened with the mouse.
   */
  pushScope(rows: LFocusable[][], initial?: LFocusable): void {
    this.blurFocused();
    this.scopes.push(createScope(rows, initial));
    if (this.focusVisible) {
      this.focused?.onFocus();
    }
  }

  /**
   * Hides the focus while the user works with a pointer. The next key press shows it again where it was.
   */
  hideFocus(): void {
    this.blurFocused();
    this.focusVisible = false;
  }

  /**
   * Leaves the innermost nested scope and returns focus to where it was before. The root scope is never popped.
   */
  popScope(): void {
    if (this.scopes.length < 2) {
      return;
    }
    this.blurFocused();
    this.scopes.pop();
    if (this.focusVisible) {
      this.focused?.onFocus();
    }
  }

  /**
   * Swaps the innermost nested scope for new rows, e.g. after a panel rebuilt its entries. The previous rows are not
   * blurred, since they may already be released.
   */
  replaceScope(rows: LFocusable[][], initial?: LFocusable): void {
    if (this.scopes.length < 2) {
      return;
    }
    this.scopes[this.scopes.length - 1] = createScope(rows, initial);
    if (this.focusVisible) {
      this.focused?.onFocus();
    }
  }

  /**
   * Moves focus off a component that stopped being focusable, e.g. a button that was hidden, to the nearest
   * focusable one.
   */
  revalidateFocus(): void {
    const focused = this.focused;
    if (!focused || isFocusable(focused)) {
      return;
    }
    const scope = this.scope;
    const target =
      this.findInRow(scope, scope.row, scope.column, -1) ??
      this.findInRow(scope, scope.row, scope.column, 1) ??
      this.findInRows(scope, -1) ??
      this.findInRows(scope, 1);
    this.blurFocused();
    if (target) {
      scope.row = target.row;
      scope.column = target.column;
      if (this.focusVisible) {
        this.focused?.onFocus();
      }
    }
  }

  /**
   * Interceptors run before focus handling, in registration order, and can consume the input.
   */
  addInterceptor(interceptor: KeyInterceptor): void {
    this.interceptors.push(interceptor);
  }

  release(): void {
    document.removeEventListener('keydown', this.onKeyDown, true);
    document.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.onWindowBlur);
    this.interceptors.length = 0;
    this.pressedKeys.clear();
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

    // Back closes an open panel before it reaches interceptors, which would otherwise hide the controls
    if (input === Action.BACK && this.focused?.handleBack?.()) {
      return true;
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

  /**
   * Handles the release of a mapped input. Only directions are forwarded, to let a component end a held-key action.
   */
  handleInputEnd(input: Direction | Action): void {
    if (input !== Action.SELECT && input !== Action.BACK) {
      this.focused?.handleDirectionEnd?.(input);
    }
  }

  private get scope(): FocusScope {
    return this.scopes[this.scopes.length - 1];
  }

  private moveFocus(direction: Direction): boolean {
    const scope = this.scope;
    const target =
      direction === Direction.UP || direction === Direction.DOWN
        ? this.findInRows(scope, direction === Direction.UP ? -1 : 1)
        : this.findInRow(scope, scope.row, scope.column, direction === Direction.LEFT ? -1 : 1);
    if (!target) {
      return false;
    }

    this.blurFocused();
    scope.row = target.row;
    scope.column = target.column;
    this.focused?.onFocus();
    return true;
  }

  /**
   * Next focusable component in the row, skipping hidden ones.
   */
  private findInRow(scope: FocusScope, row: number, from: number, step: -1 | 1): { row: number; column: number } {
    for (let column = from + step; column >= 0 && column < scope.rows[row].length; column += step) {
      if (isFocusable(scope.rows[row][column])) {
        return { row, column };
      }
    }
    return undefined;
  }

  /**
   * Focusable component in the next row with one, closest to the current column so moving up and down again returns
   * to the same component.
   */
  private findInRows(scope: FocusScope, step: -1 | 1): { row: number; column: number } {
    for (let row = scope.row + step; row >= 0 && row < scope.rows.length; row += step) {
      const items = scope.rows[row];
      const preferred = Math.min(scope.column, items.length - 1);
      if (isFocusable(items[preferred])) {
        return { row, column: preferred };
      }
      const nearest = this.findInRow(scope, row, preferred, -1) ?? this.findInRow(scope, row, preferred, 1);
      if (nearest) {
        return nearest;
      }
    }
    return undefined;
  }

  private blurFocused(): void {
    if (this.focusVisible) {
      this.focused?.onBlur();
    }
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const input = this.keyMap[event.keyCode];
    if (input == null) {
      return;
    }
    const repeat = event.repeat || this.pressedKeys.has(event.keyCode);
    this.pressedKeys.add(event.keyCode);
    if (this.handleInput(input, repeat)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.keyCode);
    const input = this.keyMap[event.keyCode];
    if (input != null) {
      this.handleInputEnd(input);
    }
  };

  private readonly onWindowBlur = (): void => {
    this.pressedKeys.forEach(keyCode => {
      const input = this.keyMap[keyCode];
      if (input != null) {
        this.handleInputEnd(input);
      }
    });
    this.pressedKeys.clear();
  };
}

function createScope(rows: LFocusable[][], initial?: LFocusable): FocusScope {
  const nonEmptyRows = rows.filter(row => row.length > 0);
  const row = initial ? nonEmptyRows.findIndex(items => items.indexOf(initial) > -1) : -1;
  return row > -1
    ? { rows: nonEmptyRows, row, column: nonEmptyRows[row].indexOf(initial) }
    : { rows: nonEmptyRows, row: 0, column: 0 };
}

function isFocusable(item: LFocusable | undefined): boolean {
  return item != null && (item.isFocusable?.() ?? true);
}
