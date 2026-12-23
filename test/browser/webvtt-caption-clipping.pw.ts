import type { Page } from '@playwright/test';
import type { VTTProperties, VTTRegionProperties } from 'bitmovin-player/types/subtitles/vtt/API';
import { SubtitleSettings, expect, mountUi, test } from './harness';
import { computedStyles } from './helpers/styles';

const VTT_CUE: VTTProperties = {
  vertical: '',
  line: 'auto',
  lineAlign: 'start',
  snapToLines: true,
  size: 100,
  align: 'center',
  position: 'auto',
  positionAlign: 'auto',
};

const VTT_REGION: VTTRegionProperties = {
  id: 'region',
  width: 80,
  lines: 3,
  regionAnchorX: 0,
  regionAnchorY: 100,
  viewportAnchorX: 10,
  viewportAnchorY: 90,
  scroll: '',
};

const CUE_LABEL = '.bmpui-ui-subtitle-label';

/**
 * How far the glyph area of the cue's `#glyphs` element sticks out of the box that paints the cue background, along
 * the axis the lines stack on. An inline element's rects span the ascent and descent of its font regardless of the
 * line height, so a line box that is too short shows up as a positive value.
 */
async function glyphOverhang(page: Page, vertical: boolean): Promise<number> {
  return page.evaluate(isVertical => {
    const glyphs = document.querySelector('#glyphs');
    const background = glyphs?.closest('.bmpui-ui-label-text');
    if (!glyphs || !background) {
      throw new Error('the cue has to be rendered to be measured');
    }

    const inner = glyphs.getBoundingClientRect();
    const outer = background.getBoundingClientRect();
    if (inner.width === 0 || inner.height === 0) {
      throw new Error('the cue text has to occupy space to be measured');
    }
    return isVertical
      ? Math.max(outer.left - inner.left, inner.right - outer.right)
      : Math.max(outer.top - inner.top, inner.bottom - outer.bottom);
  }, vertical);
}

const APPEARANCES: { name: string; settings: SubtitleSettings }[] = [
  { name: 'default settings', settings: {} },
  { name: 'the smallest font size', settings: { fontSize: '50' } },
  { name: 'the largest font size', settings: { fontSize: '400' } },
  { name: 'the proportional serif font', settings: { fontFamily: 'proportionalserif' } },
  { name: 'the proportional sans-serif font', settings: { fontFamily: 'proportionalsansserif' } },
  { name: 'the casual font', settings: { fontFamily: 'casual' } },
  { name: 'the cursive font', settings: { fontFamily: 'cursive' } },
];

for (const hostReset of [false, true]) {
  test.describe(`with${hostReset ? '' : 'out'} a global border-box reset`, () => {
    for (const { name, settings } of APPEARANCES) {
      for (const vertical of ['', 'rl'] as const) {
        test(`a ${vertical ? 'vertical' : 'horizontal'} WebVTT cue encloses its glyphs with ${name}`, async ({
          page,
        }) => {
          const ui = await mountUi(page, { hostReset });
          await ui.applySubtitleSettings(settings);

          await ui.player.enterCue({
            html: '<span id="glyphs">gypsy<br />quay</span>',
            vtt: { ...VTT_CUE, vertical },
          });

          // Half a pixel absorbs the rounding of font metrics.
          expect(await glyphOverhang(page, vertical !== '')).toBeLessThanOrEqual(0.5);
        });
      }
    }
  });
}

// Stacked diacritics, e.g. in Thai, and character edges reach beyond the metrics of the font.
test('a WebVTT cue does not clip what reaches beyond its box', async ({ page }) => {
  const ui = await mountUi(page);

  await ui.player.enterCue({ html: 'ผู้ใหญ่', vtt: VTT_CUE });

  expect(await computedStyles(page, CUE_LABEL, ['overflow-x', 'overflow-y'])).toEqual(['visible', 'visible']);
});

// A region clips at its own box, whose height is fixed. Taller lines would push text out of it.
test('all lines of a WebVTT region stay inside the region at an increased font size', async ({ page }) => {
  const ui = await mountUi(page);
  await ui.applySubtitleSettings({ fontSize: '150' });

  await ui.player.enterCue({ html: 'gypsy<br />quay<br />jump', vtt: { ...VTT_CUE, region: VTT_REGION } });

  const region = await page.locator('.bmpui-subtitle-vtt-region-container').boundingBox();
  const label = await page.locator(CUE_LABEL).boundingBox();
  if (!region || !label) {
    throw new Error('the region and its cue have to be rendered to be measured');
  }
  expect(label.height).toBeGreaterThan(0);
  expect(label.y + label.height).toBeLessThanOrEqual(region.y + region.height);
});
