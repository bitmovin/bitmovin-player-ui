import { Direction } from '../../spatialnavigation/types';

/**
 * A component that can hold focus in the Lightning UI. Handlers return `true` when they consumed the input, so the
 * {@link FocusManager} does not also move focus.
 */
export interface LFocusable {
  onFocus(): void;
  onBlur(): void;
  handleDirection?(direction: Direction, repeat: boolean): boolean;
  handleSelect?(): boolean;
}
