import { PlayerAPI } from 'bitmovin-player';
import { LightningStage } from './LightningStage';
import { PlayerStore } from './state/PlayerStore';
import { PlayerActions } from './state/PlayerActions';
import { defaultLightningTheme, LightningTheme } from './theme/LightningTheme';
import { LComponentContext } from './components/LComponent';
import { LControlBar } from './components/LControlBar';
import { LBufferingIndicator } from './components/LBufferingIndicator';
import { FocusManager } from './input/FocusManager';
import { VisibilityController } from './input/VisibilityController';

export interface LightningUIConfig {
  /**
   * Overrides for individual design tokens.
   */
  theme?: Partial<LightningTheme>;
  /**
   * Delay without input after which the controls hide during playback.
   *
   * Default: 5000
   */
  autoHideDelayMs?: number;
}

/**
 * Entry point of the experimental Lightning UI. Mounts the stage over the player and renders the layout from
 * {@link PlayerStore} state. Call {@link release} before destroying the player or switching to another UI.
 */
export class LightningUIManager {
  private readonly stage: LightningStage;
  private readonly store: PlayerStore;
  private readonly controlBar: LControlBar;
  private readonly bufferingIndicator: LBufferingIndicator;
  private readonly visibility: VisibilityController;
  private readonly focusManager: FocusManager;
  private readonly unsubscribe: () => void;

  constructor(player: PlayerAPI, config: LightningUIConfig = {}) {
    this.stage = new LightningStage(player);
    this.store = new PlayerStore(player);
    const actions = new PlayerActions(player, this.store);

    const context: LComponentContext = {
      stage: this.stage,
      theme: { ...defaultLightningTheme, ...config.theme },
    };
    this.bufferingIndicator = new LBufferingIndicator(context, this.stage.root);
    this.controlBar = new LControlBar(context, this.stage.root, actions);

    this.visibility = new VisibilityController(this.controlBar, config.autoHideDelayMs ?? 5000);
    this.focusManager = new FocusManager(this.controlBar.focusRows, this.controlBar.playPauseButton);
    this.focusManager.addInterceptor(this.visibility.handleInput);

    this.stage.onResize((width, height) => {
      this.controlBar.layout(width, height);
      this.bufferingIndicator.layout(width, height);
    });

    this.unsubscribe = this.store.subscribe(state => {
      this.controlBar.update(state);
      this.bufferingIndicator.update(state);
      this.visibility.update(state);
    });
  }

  release(): void {
    this.unsubscribe();
    this.focusManager.release();
    this.visibility.release();
    this.store.release();
    this.controlBar.release();
    this.bufferingIndicator.release();
    this.stage.release();
  }
}
