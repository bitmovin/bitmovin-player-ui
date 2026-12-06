/**
 * Design tokens for the Lightning UI, derived from the defaults in `_variables.scss` and the standard skin.
 *
 * Lightning lays out in a 1920 wide logical space while the standard skin uses fixed CSS pixels, so sizes are the
 * skin's values doubled. The two UIs therefore look alike on a player around 960 CSS pixels wide.
 * Colors are `0xRRGGBBAA`.
 */
export interface LightningTheme {
  colorPrimary: number;
  colorSecondary: number;
  /** Played part of the seek bar (`$color-highlight`). */
  colorAccent: number;
  /** Seek bar backdrop, `rgba(255, 255, 255, 0.2)`. */
  colorTrack: number;
  /** Buffer level, drawn on top of the backdrop like in the skin. */
  colorBuffer: number;
  /** Focus highlight background (`$color-focus`). */
  colorFocus: number;
  colorGradientStart: number;
  colorGradientEnd: number;
  fontFamily: string;
  /** Monospace stack of the skin's CEA-608 caption formatting. */
  fontFamilyCaptions: string;
  /** Background behind subtitle and caption text (`$color-background-text`). */
  colorCaptionBackground: number;
  /** Settings panel background (`$color-background-menu` at 85% opacity). */
  colorPanelBackground: number;
  /** Section title rows in the settings panel (`$color-background-menu-title-overlay`). */
  colorPanelTitleBackground: number;
  /** `$font-size` (18px). */
  fontSize: number;
  /** Control bar padding (1em). */
  padding: number;
  controlBarHeight: number;
  /** `$icon-size` (24px). */
  iconSize: number;
  /** Space around an icon inside a button (0.25em). */
  buttonPadding: number;
  /** Focus highlight corner radius (0.3em). */
  focusRadius: number;
  /** Seek bar backdrop height (0.3em). */
  seekBarHeight: number;
  /** Seek bar marker diameter (1em). */
  seekBarMarkerSize: number;
  /** Space between the time labels and the seek bar. */
  seekBarGap: number;
  /** Volume slider width next to the mute button (8rem). */
  volumeSliderWidth: number;
  /** Volume slider marker diameter, three bar heights less 0.25rem like the skin. */
  volumeSliderMarkerSize: number;
  /** Space between the seek bar row and the button row (0.5em). */
  rowGap: number;
  /** Huge playback toggle box (8em) and its icon (`$icon-size-large`). */
  hugePlayButtonSize: number;
  hugePlayIconSize: number;
  /** `$animation-duration` (0.3s). */
  animationDurationMs: number;
}

export const defaultLightningTheme: LightningTheme = {
  colorPrimary: 0xffffffff,
  colorSecondary: 0x999999ff,
  colorAccent: 0xffffffff,
  colorTrack: 0xffffff33,
  colorBuffer: 0xffffff33,
  colorFocus: 0xffffff33,
  colorGradientStart: 0x00000000,
  colorGradientEnd: 0x000000b3,
  fontFamily: 'sans-serif',
  fontFamilyCaptions: "'Courier New', Courier, 'Nimbus Mono L', 'Cutive Mono', monospace",
  colorCaptionBackground: 0x141414cc,
  colorPanelBackground: 0x2e2e2ed9,
  colorPanelTitleBackground: 0x00000040,
  fontSize: 36,
  padding: 36,
  controlBarHeight: 198,
  iconSize: 48,
  buttonPadding: 12,
  focusRadius: 11,
  seekBarHeight: 12,
  seekBarMarkerSize: 36,
  seekBarGap: 36,
  volumeSliderWidth: 256,
  volumeSliderMarkerSize: 28,
  rowGap: 18,
  hugePlayButtonSize: 288,
  hugePlayIconSize: 144,
  animationDurationMs: 300,
};
