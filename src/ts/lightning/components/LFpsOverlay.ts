import { INode, ITextNode } from '@lightningjs/renderer';
import { LComponent, LComponentContext } from './LComponent';

/** Number of one-second samples the minimum and average cover. */
const WINDOW_SECONDS = 10;
const PADDING = 12;

/**
 * Debug overlay in the top-left corner with the renderer's frame rate: the last second, and the minimum and average
 * over the last ten seconds.
 */
export class LFpsOverlay extends LComponent {
  private readonly box: INode;
  private readonly text: ITextNode;
  private readonly samples: number[] = [];

  constructor(context: LComponentContext, parent: INode) {
    const { theme } = context;
    super(context, { x: theme.padding, y: theme.padding, parent });

    this.box = this.stage.createNode({
      h: theme.fontSize + 2 * PADDING,
      color: theme.colorCaptionBackground,
      shader: this.stage.createRoundedShader(theme.focusRadius),
      parent: this.node,
    });
    this.text = this.stage.createTextNode({
      x: PADDING,
      y: PADDING,
      text: 'FPS –',
      fontFamily: theme.fontFamilyCaptions,
      fontSize: theme.fontSize,
      color: theme.colorPrimary,
      parent: this.node,
    });
    this.text.on('loaded', (_target: unknown, payload: { dimensions: { w: number } }) => {
      this.box.w = payload.dimensions.w + 2 * PADDING;
    });

    context.stage.onFps(fps => this.addSample(fps));
  }

  /**
   * The collected one-second samples, oldest first.
   */
  get recentSamples(): readonly number[] {
    return this.samples.slice();
  }

  private addSample(fps: number): void {
    this.samples.push(fps);
    if (this.samples.length > WINDOW_SECONDS) {
      this.samples.shift();
    }
    const min = Math.min(...this.samples);
    const average = this.samples.reduce((sum, sample) => sum + sample, 0) / this.samples.length;
    this.text.text = `FPS ${fps}  min ${min}  avg ${Math.round(average)}`;
  }
}
