import { PlayerAPI } from 'bitmovin-player';
import {
  CoreShaderNode,
  FpsUpdatePayload,
  INode,
  ITextNode,
  INodeProps,
  ITextNodeProps,
  RendererMain,
  Texture,
} from '@lightningjs/renderer';
import { WebGlRenderer } from '@lightningjs/renderer/webgl';
import { Rounded } from '@lightningjs/renderer/webgl/shaders';
import { CanvasTextRenderer } from '@lightningjs/renderer/canvas';

/**
 * Logical resolution all Lightning components are laid out in. The stage scales it to the player container.
 */
export const APP_WIDTH = 1920;
export const APP_HEIGHT = 1080;

/**
 * Mounts a transparent Lightning canvas on top of the player's video element and keeps it sized to the player
 * container.
 */
export class LightningStage {
  private readonly renderer: RendererMain;
  private readonly wrapper: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly resizeListeners: ((width: number, height: number) => void)[] = [];

  /**
   * @param maxPixelRatio upper bound for the canvas pixel ratio. TVs often report a ratio of 2 for a 4K panel while
   *   their GPU cannot fill a 4K canvas every frame: a 2022 low-end webOS TV dropped to ~38 fps at ratio 2 and held
   *   its 50 Hz refresh at ratio 1.
   */
  constructor(player: PlayerAPI, maxPixelRatio = 1) {
    const container = player.getContainer();

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'bmpui-lightning-stage';
    // Pointer input lands on the wrapper and is hit-tested against the stage, see PointerManager. Touch only scrolls
    // the page vertically, so the browser does not take over horizontal seek drags and cancel them.
    this.wrapper.style.cssText =
      'position:absolute;top:0;right:0;bottom:0;left:0;overflow:hidden;z-index:1;touch-action:pan-y;';
    container.appendChild(this.wrapper);

    const { width, height } = container.getBoundingClientRect();
    const ratio = Math.max(width, 1) / APP_WIDTH;

    this.renderer = new RendererMain(
      {
        appWidth: APP_WIDTH,
        appHeight: Math.round(Math.max(height, 1) / ratio),
        deviceLogicalPixelRatio: ratio,
        devicePhysicalPixelRatio: Math.min(window.devicePixelRatio || 1, maxPixelRatio),
        // Fully transparent so the video shows through wherever no node is drawn
        clearColor: 0x00000000,
        renderEngine: WebGlRenderer,
        fontEngines: [CanvasTextRenderer],
        // Load images on the main thread: with image workers, cross-origin thumbnail sprites failed to load in desktop
        // Chrome. Either way the renderer fetches images itself and WebGL can only use cross-origin images served with
        // CORS headers, unlike the HTML UI's CSS background thumbnails.
        numImageWorkers: 0,
      },
      this.wrapper,
    );
    this.renderer.stage.shManager.registerShaderType('Rounded', Rounded);

    // ResizeObserver needs Chromium 64; older TV browsers only learn about window size changes, which also covers
    // fullscreen there because the player fills the window
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    } else {
      this.resizeObserver = null;
      window.addEventListener('resize', this.handleResize);
    }
  }

  get root(): INode {
    return this.renderer.root;
  }

  /**
   * The DOM element covering the stage, which receives pointer input.
   */
  get element(): HTMLElement {
    return this.wrapper;
  }

  /**
   * Converts a page position, like a mouse event's `clientX` and `clientY`, to logical stage coordinates.
   */
  toStagePoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.wrapper.getBoundingClientRect();
    const ratio = rect.width / APP_WIDTH || 1;
    return { x: (clientX - rect.left) / ratio, y: (clientY - rect.top) / ratio };
  }

  /**
   * Height of the logical app, which follows the player's aspect ratio while the width stays at {@link APP_WIDTH}.
   */
  get appHeight(): number {
    return this.renderer.stage.options.appHeight;
  }

  /**
   * Registers a listener for logical app size changes and calls it immediately with the current size.
   */
  onResize(listener: (width: number, height: number) => void): void {
    this.resizeListeners.push(listener);
    listener(APP_WIDTH, this.appHeight);
  }

  /**
   * Reports the renderer's measured frame rate once per second.
   */
  onFps(listener: (fps: number) => void): void {
    this.renderer.setOptions({ fpsUpdateInterval: 1000 });
    this.renderer.on('fpsUpdate', (_target: unknown, payload: FpsUpdatePayload) => listener(payload.fps));
  }

  createNode(props: Partial<INodeProps>): INode {
    return this.renderer.createNode(props);
  }

  createTextNode(props: Partial<ITextNodeProps>): ITextNode {
    return this.renderer.createTextNode(props);
  }

  /**
   * A region of an image, such as one tile of a thumbnail sprite. The image is loaded once and shared by all its
   * regions, so switching between them needs no reload.
   */
  createImageRegion(src: string, x: number, y: number, w: number, h: number): Texture {
    const image = this.renderer.createTexture('ImageTexture', { src });
    return this.renderer.createTexture('SubTexture', { texture: image, x, y, w, h });
  }

  /**
   * Shader that rounds a node's corners, the Lightning counterpart of `border-radius`.
   */
  createRoundedShader(radius: number): CoreShaderNode {
    return this.renderer.createShader('Rounded', { radius });
  }

  release(): void {
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleResize);
    this.resizeListeners.length = 0;
    this.renderer.close();
    this.wrapper.remove();
  }

  private readonly handleResize = (): void => {
    const { width, height } = this.wrapper.parentElement.getBoundingClientRect();
    if (width === 0 || height === 0) {
      return;
    }

    const ratio = width / APP_WIDTH;
    const appHeight = Math.round(height / ratio);
    this.renderer.setOptions({ deviceLogicalPixelRatio: ratio, appHeight });
    this.resizeListeners.forEach(listener => listener(APP_WIDTH, appHeight));
  };
}
