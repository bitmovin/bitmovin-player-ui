/**
 * Design tokens for the Lightning UI. Lightning has no CSS, so values mirror the defaults in `_variables.scss`.
 * Colors are `0xRRGGBBAA`; sizes are in logical pixels of the 1920 wide app.
 */
export interface LightningTheme {
  colorPrimary: number;
  colorSecondary: number;
  colorAccent: number;
  colorTrack: number;
  colorBuffer: number;
  colorFocus: number;
  colorGradientStart: number;
  colorGradientEnd: number;
  fontFamily: string;
  fontSize: number;
  sidePadding: number;
  controlBarHeight: number;
  iconSize: number;
  seekBarHeight: number;
}

export const defaultLightningTheme: LightningTheme = {
  colorPrimary: 0xffffffff,
  colorSecondary: 0x999999ff,
  colorAccent: 0x1fabe2ff,
  colorTrack: 0xffffff33,
  colorBuffer: 0xffffff66,
  colorFocus: 0xffffff33,
  colorGradientStart: 0x00000000,
  colorGradientEnd: 0x000000b3,
  fontFamily: 'sans-serif',
  fontSize: 36,
  sidePadding: 80,
  controlBarHeight: 200,
  iconSize: 56,
  seekBarHeight: 8,
};
