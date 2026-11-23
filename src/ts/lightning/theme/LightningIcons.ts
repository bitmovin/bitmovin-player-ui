// Path data from assets/images. Those files rely on CSS for their fill, so the icons are drawn white here and tinted
// through the node color instead.
const PLAY_PATH =
  'M20.49 11.13L4.49 2.13C4.18 1.96 3.8 1.96 3.49 2.13C3.18 2.31 2.99 2.64 2.99 2.99V20.99C2.99 21.35 3.18 21.67 ' +
  '3.49 21.85C3.65 21.94 3.82 21.99 3.99 21.99C4.16 21.99 4.33 21.95 4.48 21.86L20.48 12.86C20.79 12.68 20.99 12.35 ' +
  '20.99 11.99C20.99 11.63 20.79 11.3 20.48 11.12L20.49 11.13Z';
const PAUSE_PATH =
  'M9 3H5C4.45 3 4 3.45 4 4V20C4 20.55 4.45 21 5 21H9C9.55 21 10 20.55 10 20V4C10 3.45 9.55 3 9 3ZM19 3H15C14.45 3 ' +
  '14 3.45 14 4V20C14 20.55 14.45 21 15 21H19C19.55 21 20 20.55 20 20V4C20 3.45 19.55 3 19 3Z';
// The HTML UI animates a filled circle with CSS; a quarter arc on a faint ring reads as a spinner when rotated
const LOADER_SHAPES =
  '<circle cx="12" cy="12" r="10" fill="none" stroke="#fff" stroke-opacity="0.25" stroke-width="2"/>' +
  '<path d="M12 2a10 10 0 0 1 10 10" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>';

function toSvgDataUri(shapes: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shapes}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function filledPath(path: string): string {
  return `<path fill="#fff" d="${path}"/>`;
}

export const LightningIcons = {
  play: toSvgDataUri(filledPath(PLAY_PATH)),
  pause: toSvgDataUri(filledPath(PAUSE_PATH)),
  loader: toSvgDataUri(LOADER_SHAPES),
};
