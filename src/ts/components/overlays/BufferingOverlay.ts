import { ContainerConfig, Container } from '../Container';
import { UIInstanceManager } from '../../UIManager';
import { Component, ComponentConfig } from '../Component';
import { Timeout } from '../../utils/Timeout';
import { PlayerAPI } from 'bitmovin-player';
import { i18n } from '../../localization/i18n';

/**
 * Configuration interface for the {@link BufferingOverlay} component.
 *
 * @category Configs
 */
export interface BufferingOverlayConfig extends ContainerConfig {
  /**
   * Delay in milliseconds after which the buffering overlay will be displayed. Useful to bypass short stalls without
   * displaying the overlay. Set to 0 to display the overlay instantly.
   * Default: 1000ms (1 second)
   */
  showDelayMs?: number;
}

/**
 * Overlays the player and displays a buffering indicator.
 *
 * When the indicator appears, it is also announced to screen readers through {@link UIInstanceManager.announce}.
 * Stalls shorter than {@link BufferingOverlayConfig.showDelayMs} are neither shown nor announced.
 *
 * @category Components
 */
export class BufferingOverlay extends Container<BufferingOverlayConfig> {
  /**
   * One stall is announced once, also when a UI variant that is set up during the stall shows its own overlay.
   * The episode ends when the overlay hides, which every UI variant observes.
   */
  private static readonly ANNOUNCEMENT_TOPIC = 'buffering';

  private indicators: Component<ComponentConfig>[];
  private overlayShowTimeout?: Timeout;
  private initialStallAnnounceTimeout?: Timeout;

  constructor(config: BufferingOverlayConfig = {}) {
    super(config);

    this.indicators = [
      new Component<ComponentConfig>({ tag: 'div', cssClass: 'ui-buffering-overlay-indicator', role: 'img' }),
      new Component<ComponentConfig>({ tag: 'div', cssClass: 'ui-buffering-overlay-indicator', role: 'img' }),
      new Component<ComponentConfig>({ tag: 'div', cssClass: 'ui-buffering-overlay-indicator', role: 'img' }),
    ];

    this.config = this.mergeConfig(
      config,
      <BufferingOverlayConfig>{
        cssClass: 'ui-buffering-overlay',
        hidden: true,
        components: this.indicators,
        showDelayMs: 1000,
      },
      this.config,
    );
  }

  configure(player: PlayerAPI, uimanager: UIInstanceManager): void {
    super.configure(player, uimanager);

    const config = this.getConfig();

    const announceBuffering = () => {
      uimanager.announce(i18n.performLocalization(i18n.getLocalizer('announcements.buffering')), {
        oncePer: { topic: BufferingOverlay.ANNOUNCEMENT_TOPIC, subject: 'ongoing' },
      });
    };

    const overlayShowTimeout = new Timeout(config.showDelayMs, () => {
      uimanager.onBufferingShow.dispatch(this);
      this.show();
      announceBuffering();
    });
    this.overlayShowTimeout = overlayShowTimeout;
    const initialStallAnnounceTimeout = new Timeout(config.showDelayMs, announceBuffering);
    this.initialStallAnnounceTimeout = initialStallAnnounceTimeout;

    const showOverlay = () => {
      // A stall the player reports after init takes over the announcement of the stall that was ongoing at init
      initialStallAnnounceTimeout.clear();
      overlayShowTimeout.start();
    };

    // Only show overlay if player is playing, otherwise e.g. when doing paused seeks, the overlay should stay hidden
    const showOverlayIfPlaying = () => {
      if (player.isPlaying()) {
        showOverlay();
      }
    };

    const hideOverlay = () => {
      overlayShowTimeout.clear();
      initialStallAnnounceTimeout.clear();
      uimanager.forgetAnnounced(BufferingOverlay.ANNOUNCEMENT_TOPIC);
      uimanager.onBufferingHide.dispatch(this);
      this.hide();
    };

    player.on(player.exports.PlayerEvent.StallStarted, showOverlay);
    player.on(player.exports.PlayerEvent.StallEnded, hideOverlay);
    player.on(player.exports.PlayerEvent.Play, showOverlay);
    player.on(player.exports.PlayerEvent.Playing, hideOverlay);
    player.on(player.exports.PlayerEvent.Paused, hideOverlay);
    player.on(player.exports.PlayerEvent.Seek, showOverlayIfPlaying);
    player.on(player.exports.PlayerEvent.Seeked, hideOverlay);
    player.on(player.exports.PlayerEvent.TimeShift, showOverlayIfPlaying);
    player.on(player.exports.PlayerEvent.TimeShifted, hideOverlay);
    player.on(player.exports.PlayerEvent.SourceUnloaded, hideOverlay);

    // Show the overlay at once if the player is already stalled at init, e.g. when the ads UI is first selected
    // during a stall. Announce it only after the show delay like any other stall, so a stall that ends sooner stays
    // silent. A stall that another UI variant already announced is not announced again, see ANNOUNCEMENT_TOPIC.
    if (player.isStalled()) {
      this.show();
      initialStallAnnounceTimeout.start();
    }
  }

  release(): void {
    this.overlayShowTimeout?.clear();
    this.initialStallAnnounceTimeout?.clear();
    super.release();
  }
}
