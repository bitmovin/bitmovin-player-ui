import { PlayerAPI } from 'bitmovin-player';
import { LightningStage } from './LightningStage';
import { PlayerStore } from './state/PlayerStore';
import { PlayerActions } from './state/PlayerActions';
import { CaptionStore } from './state/CaptionStore';
import { defaultLightningTheme, LightningTheme } from './theme/LightningTheme';
import { LComponentContext } from './components/LComponent';
import { LControlBar } from './components/LControlBar';
import { LBufferingIndicator } from './components/LBufferingIndicator';
import { LHugePlayButton } from './components/LHugePlayButton';
import { LCaptionOverlay } from './components/LCaptionOverlay';
import { LSettingsPanel } from './components/LSettingsPanel';
import { LFpsOverlay } from './components/LFpsOverlay';
import { FocusManager } from './input/FocusManager';
import { VisibilityController } from './input/VisibilityController';
import { PointerManager } from './input/PointerManager';
import { i18n } from '../localization/i18n';
import type { LocalizationConfig } from '../UIManager';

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
  /**
   * Upper bound for the canvas pixel ratio. Raise it for sharper rendering on high-DPI desktop screens; keep it low
   * on TVs, where filling a 4K canvas costs frame rate.
   *
   * Default: 1
   */
  maxPixelRatio?: number;
  /**
   * Shows the renderer's frame rate in the top-left corner, for performance checks on devices.
   *
   * Default: false
   */
  showFps?: boolean;
  /**
   * Paints CEA-608 caption rows on character by character instead of showing them at once. The player delivers rows
   * complete, so the reveal follows this rate rather than the broadcast's own timing. `true` uses 30 characters per
   * second, half the CEA-608 maximum data rate, so the effect stays visible.
   *
   * Default: false
   */
  captionPaintOn?: boolean | { charactersPerSecond: number };
  /**
   * Language and vocabularies of the UI texts. The Lightning bundle has its own copy of the localization, so
   * `UIManager.setLocalizationConfig` from the HTML UI bundle does not apply here.
   */
  localization?: LocalizationConfig;
}

/**
 * Entry point of the experimental Lightning UI. Mounts the stage over the player and renders the layout from
 * {@link PlayerStore} state. Call {@link release} before switching to another UI; destroying the player releases it.
 *
 * Known limitations: it is meant for one player per page, because every instance handles key presses on the whole
 * page and the last `localization` config applies to all instances. Linear ads are not handled yet, so the controls
 * stay active during an ad break.
 */
export class LightningUIManager {
  private readonly stage: LightningStage;
  private readonly store: PlayerStore;
  private readonly captionStore: CaptionStore;
  private readonly controlBar: LControlBar;
  private readonly hugePlayButton: LHugePlayButton;
  private readonly bufferingIndicator: LBufferingIndicator;
  private readonly captionOverlay: LCaptionOverlay;
  private readonly settingsPanel: LSettingsPanel;
  private readonly fpsOverlay: LFpsOverlay | null;
  private readonly visibility: VisibilityController;
  private readonly focusManager: FocusManager;
  private readonly pointerManager: PointerManager;
  private readonly actions: PlayerActions;
  private readonly unsubscribers: (() => void)[];
  private readonly player: PlayerAPI;
  private released = false;

  constructor(player: PlayerAPI, config: LightningUIConfig = {}) {
    this.player = player;
    // Before any component looks up its texts
    if (config.localization) {
      i18n.setConfig(config.localization);
    }
    this.stage = new LightningStage(player, config.maxPixelRatio);
    this.store = new PlayerStore(player);
    this.captionStore = new CaptionStore(player);
    const actions = new PlayerActions(player, this.store);
    this.actions = actions;

    const context: LComponentContext = {
      stage: this.stage,
      theme: { ...defaultLightningTheme, ...config.theme },
    };
    // Creation order is paint order: captions above the center indicators, the control bar on top
    this.hugePlayButton = new LHugePlayButton(context, this.stage.root);
    this.bufferingIndicator = new LBufferingIndicator(context, this.stage.root);
    this.captionOverlay = new LCaptionOverlay(context, this.stage.root, getPaintOnRate(config.captionPaintOn));
    this.controlBar = new LControlBar(
      context,
      this.stage.root,
      actions,
      fraction => this.store.getThumbnailAt(fraction),
      () => this.setSettingsOpen(!this.settingsPanel.isOpen),
    );
    this.settingsPanel = new LSettingsPanel(
      context,
      this.stage.root,
      actions,
      () => this.setSettingsOpen(false),
      // Entries were rebuilt, e.g. a CEA track appeared: move focus to the new entries
      () => this.focusManager.replaceScope(this.settingsPanel.focusRows, this.settingsPanel.initialFocus),
    );

    // Created last so it is drawn above everything else
    this.fpsOverlay = config.showFps ? new LFpsOverlay(context, this.stage.root) : null;

    const controlBar = this.controlBar;
    const captionOverlay = this.captionOverlay;
    this.visibility = new VisibilityController(
      {
        show: () => {
          controlBar.show();
          captionOverlay.setControlsVisible(true);
        },
        hide: () => {
          controlBar.hide();
          captionOverlay.setControlsVisible(false);
          this.setSettingsOpen(false);
        },
      },
      config.autoHideDelayMs ?? 5000,
    );
    this.focusManager = new FocusManager(this.controlBar.focusRows, this.controlBar.playPauseButton);

    this.pointerManager = new PointerManager(this.stage, {
      onActivity: (press, pointerType) => {
        this.focusManager.hideFocus();
        const wasHidden = this.visibility.reveal();
        // Like the first key press, the first tap on hidden controls only reveals them. A mouse reveals them by moving.
        return wasHidden && press && pointerType === 'touch';
      },
      onBackgroundClick: pointerType => this.handleBackgroundClick(pointerType),
      onHoverChange: hovering => this.visibility.setHeld('pointer', hovering),
    });
    // Later targets are hit first: the settings panel can cover the control bar on short players
    this.controlBar.pointerTargets.forEach(target => this.pointerManager.register(target));
    this.pointerManager.register(this.settingsPanel);

    // Keys take over from the pointer: a control the cursor rests on must not keep the controls from auto-hiding
    this.focusManager.addInterceptor(() => {
      this.pointerManager.clearHover();
      return false;
    });
    this.focusManager.addInterceptor(this.visibility.handleInput);

    this.stage.onResize((width, height) => {
      this.controlBar.layout(width, height);
      this.hugePlayButton.layout(width, height);
      this.bufferingIndicator.layout(width, height);
      this.captionOverlay.layout(width, height);
      this.settingsPanel.layout(width, height);
    });

    this.unsubscribers = [
      this.store.subscribe(state => {
        this.controlBar.update(state);
        this.hugePlayButton.update(state);
        this.bufferingIndicator.update(state);
        this.visibility.update(state);
        this.settingsPanel.update(state);
        this.updateSettingsAvailability();
        this.focusManager.revalidateFocus();
      }),
      this.captionStore.subscribe(cues => this.captionOverlay.setCues(cues)),
    ];
    // Stops the render loop and frees the WebGL context also when the player is destroyed before release()
    player.on(player.exports.PlayerEvent.Destroy, this.onPlayerDestroy);
  }

  /**
   * Removes the UI and its listeners. Called automatically when the player is destroyed; further calls do nothing.
   */
  release(): void {
    this.teardown(true);
  }

  // The player rejects `off` calls once it fires Destroy, and drops its listeners itself
  private readonly onPlayerDestroy = (): void => this.teardown(false);

  private teardown(detachFromPlayer: boolean): void {
    if (this.released) {
      return;
    }
    this.released = true;
    if (detachFromPlayer) {
      this.player.off(this.player.exports.PlayerEvent.Destroy, this.onPlayerDestroy);
      this.actions.release();
      this.store.release();
      this.captionStore.release();
    }
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.pointerManager.release();
    this.focusManager.release();
    this.visibility.release();
    this.controlBar.release();
    this.hugePlayButton.release();
    this.bufferingIndicator.release();
    this.captionOverlay.release();
    this.settingsPanel.release();
    this.fpsOverlay?.release();
    this.stage.release();
  }

  /**
   * Hides the settings button while the panel has no entries, because an empty panel would take the focus without
   * showing anything to move it to.
   */
  private updateSettingsAvailability(): void {
    const hasEntries = this.settingsPanel.hasEntries;
    this.controlBar.settingsButton.setAvailable(hasEntries);
    if (!hasEntries) {
      this.setSettingsOpen(false);
    }
  }

  /**
   * A click or tap on the video outside every control. Like the skin's PlaybackToggleOverlay, a mouse click toggles
   * playback. During playback a tap hides the controls instead, since touch users have no other way to hide them;
   * otherwise it starts playback, like the skin's player-sized HugePlaybackToggleButton. Either closes an open
   * settings panel first.
   */
  private handleBackgroundClick(pointerType: string): void {
    const playback = this.store.getState().playback;
    if (this.settingsPanel.isOpen) {
      this.setSettingsOpen(false);
    } else if (pointerType !== 'touch') {
      this.actions.togglePlay();
    } else if (playback === 'playing') {
      this.visibility.hideIfPlaying();
    } else if (playback !== 'idle') {
      this.actions.togglePlay();
    }
  }

  private setSettingsOpen(open: boolean): void {
    if (open === this.settingsPanel.isOpen || (open && !this.settingsPanel.hasEntries)) {
      return;
    }
    this.settingsPanel.setOpen(open);
    this.visibility.setHeld('panel', open);
    if (open) {
      this.focusManager.pushScope(this.settingsPanel.focusRows, this.settingsPanel.initialFocus);
    } else {
      this.focusManager.popScope();
    }
  }
}

function getPaintOnRate(option: LightningUIConfig['captionPaintOn']): number | null {
  if (!option) {
    return null;
  }
  return option === true ? 30 : option.charactersPerSecond;
}
