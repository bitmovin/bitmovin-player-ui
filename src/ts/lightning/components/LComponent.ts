import { IAnimationController, INode, INodeProps } from '@lightningjs/renderer';
import { LightningStage } from '../LightningStage';
import { LightningTheme } from '../theme/LightningTheme';
import { PlayerViewState } from '../state/PlayerViewState';

export interface LComponentContext {
  stage: LightningStage;
  theme: LightningTheme;
}

const FADE_DURATION_MS = 200;

/**
 * Base for Lightning UI components. Each component owns one root node and its children, and renders from
 * {@link PlayerViewState} snapshots passed to {@link update}.
 */
export abstract class LComponent {
  protected readonly context: LComponentContext;
  protected readonly node: INode;
  private fade: IAnimationController | null = null;

  protected constructor(context: LComponentContext, props: Partial<INodeProps>) {
    this.context = context;
    this.node = context.stage.createNode({ color: 0x00000000, ...props });
  }

  get root(): INode {
    return this.node;
  }

  /**
   * Renders the given state. Called with every state change, so implementations should only touch node properties
   * whose value changed.
   */
  update(_state: Readonly<PlayerViewState>): void {}

  show(): void {
    this.fadeTo(1);
  }

  hide(): void {
    this.fadeTo(0);
  }

  release(): void {
    this.fade?.stop();
    this.node.destroy();
  }

  private fadeTo(alpha: number): void {
    // A fade still running in the opposite direction would otherwise keep writing alpha and win
    this.fade?.stop();
    this.fade = this.node.animate({ alpha }, { duration: FADE_DURATION_MS, stopMethod: false }).start();
  }

  protected get theme(): LightningTheme {
    return this.context.theme;
  }

  protected get stage(): LightningStage {
    return this.context.stage;
  }
}
