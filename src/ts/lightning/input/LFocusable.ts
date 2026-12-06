import { Direction } from '../../spatialnavigation/types';

/**
 * A component that can hold focus in the Lightning UI. Handlers return `true` when they consumed the input, so the
 * {@link FocusManager} does not also move focus.
 */
export interface LFocusable {
  onFocus(): void;
  onBlur(): void;
  /**
   * @param repeat whether the key is being held down and this is an auto-repeated press
   */
  handleDirection?(direction: Direction, repeat: boolean): boolean;
  /**
   * A direction key was released.
   */
  handleDirectionEnd?(direction: Direction): void;
  handleSelect?(): boolean;
  /**
   * Back pressed while focused. Return `true` to consume it, e.g. to close a panel.
   */
  handleBack?(): boolean;
  /**
   * Components that are temporarily hidden return `false` and are skipped by focus navigation.
   */
  isFocusable?(): boolean;
}
