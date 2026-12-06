import { Timeout } from '../../utils/Timeout';
import { getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';

const BASE_STEP_SECONDS = 10;
/** Every this many consecutive steps the step size grows by {@link BASE_STEP_SECONDS}. */
const STEPS_PER_ACCELERATION = 5;
const MAX_STEP_FRACTION = 0.05;
/** How close the player has to get to the target before the preview hands back to the real position. */
const SETTLE_TOLERANCE = 0.01;
const SETTLE_TIMEOUT_MS = 3000;
const SCRUB_TICK_MS = 40;
/** Scrub speed in stream seconds per second when a key is first held. */
const SCRUB_START_SPEED = 30;
/** The scrub speed doubles every this many milliseconds the key stays held. */
const SCRUB_DOUBLING_MS = 1000;
/** Upper bound for the scrub speed, as a share of the seekable range per second. */
const SCRUB_MAX_SPEED_FRACTION = 0.1;
/**
 * Ends a scrub when neither a key release nor another auto-repeated press arrives for this long, for platforms that
 * do not deliver key releases reliably. Long enough that a busy main thread on a low-end TV does not end a scrub early.
 */
const SCRUB_RELEASE_TIMEOUT_MS = 1000;
/**
 * A press that is neither released nor auto-repeated within this time counts as a tap, for platforms that do not
 * deliver key releases. Longer than the usual delay before a held key starts repeating.
 */
const TAP_FALLBACK_MS = 700;

/**
 * Keyboard seeking for the seek bar. A tapped key steps a preview position once it is released; a single seek is
 * committed after the user stops stepping for {@link commitDelayMs} or confirms with Select. Holding a key scrubs
 * instead, without stepping first: the preview moves continuously and speeds up the longer the key is held, and the
 * seek is committed when the key is released. Dragging with a pointer moves the preview the same way until the drag
 * ends. Either way the player gets one seek rather than one per key press or pointer move.
 */
export class SeekPreview {
  private readonly onCommit: (fraction: number) => void;
  private readonly commitTimeout: Timeout;
  private readonly settleTimeout: Timeout;
  private readonly onChange: () => void;
  private readonly scrubTicker: Timeout;
  private readonly scrubReleaseTimeout: Timeout;
  private scrubDirection: -1 | 1 | null = null;
  private scrubStartedAt = 0;
  private scrubLastTickAt = 0;
  private scrubSeekableSeconds = 0;
  private readonly tapTimeout: Timeout;
  private pendingTap: { direction: -1 | 1; state: Readonly<PlayerViewState> } | null = null;
  private previewFraction: number | null = null;
  private committed = false;
  private stepCount = 0;

  /**
   * @param onCommit called with the position to seek to
   * @param commitDelayMs how long stepping has to pause before the preview is committed
   * @param onChange called when a scrub moves the preview without any input
   */
  constructor(onCommit: (fraction: number) => void, commitDelayMs = 600, onChange: () => void = () => {}) {
    this.onCommit = onCommit;
    this.onChange = onChange;
    this.commitTimeout = new Timeout(commitDelayMs, () => this.commit());
    this.settleTimeout = new Timeout(SETTLE_TIMEOUT_MS, () => this.clear());
    this.scrubTicker = new Timeout(SCRUB_TICK_MS, () => this.advanceScrub(), true);
    this.scrubReleaseTimeout = new Timeout(SCRUB_RELEASE_TIMEOUT_MS, () => this.endScrub());
    this.tapTimeout = new Timeout(TAP_FALLBACK_MS, () => this.applyTap(this.pendingTap?.state));
  }

  /**
   * Whether a held key is currently scrubbing.
   */
  get isScrubbing(): boolean {
    return this.scrubDirection !== null;
  }

  /**
   * The position to display instead of the playback position, or `null` when there is no preview.
   */
  get fraction(): number | null {
    return this.previewFraction;
  }

  /**
   * A key was pressed. Whether it is a tap that steps or a hold that scrubs is only known once it is released or starts
   * repeating, see {@link endPress} and {@link hold}. Does nothing when the stream is not seekable.
   * @returns whether the stream can be seeked
   */
  press(direction: -1 | 1, state: Readonly<PlayerViewState>): boolean {
    if (getSeekableSeconds(state) <= 0) {
      return false;
    }
    this.pendingTap = { direction, state };
    this.tapTimeout.start();
    // Do not commit earlier taps while the key is down; it may turn into a scrub that continues from them
    this.commitTimeout.clear();
    return true;
  }

  /**
   * The pressed key was released: a tap steps the preview, a hold commits the position its scrub reached.
   */
  endPress(state: Readonly<PlayerViewState>): void {
    if (!this.endScrub()) {
      this.applyTap(state);
    }
  }

  /**
   * Moves the preview one step. Does nothing when the stream is not seekable.
   * @returns whether the step was applied
   */
  step(direction: -1 | 1, state: Readonly<PlayerViewState>): boolean {
    const total = getSeekableSeconds(state);
    if (total <= 0) {
      return false;
    }

    this.stopScrub();
    this.startPreview(state);
    const seconds = BASE_STEP_SECONDS * (1 + Math.floor(this.stepCount / STEPS_PER_ACCELERATION));
    const stepFraction = Math.min(seconds / total, MAX_STEP_FRACTION);
    this.previewFraction = Math.min(1, Math.max(0, this.previewFraction + direction * stepFraction));
    this.stepCount++;
    this.commitTimeout.start();
    return true;
  }

  /**
   * Scrubs in a direction while its key is held. Call it for every auto-repeated press: the first call starts the
   * scrub, later calls keep it going. Does nothing when the stream is not seekable.
   * @returns whether the stream can be scrubbed
   */
  hold(direction: -1 | 1, state: Readonly<PlayerViewState>): boolean {
    const total = getSeekableSeconds(state);
    if (total <= 0) {
      return false;
    }

    this.clearTap();
    if (this.scrubDirection !== direction) {
      this.startPreview(state);
      this.commitTimeout.clear();
      this.scrubDirection = direction;
      this.scrubStartedAt = Date.now();
      this.scrubLastTickAt = this.scrubStartedAt;
      this.scrubTicker.start();
    }
    this.scrubSeekableSeconds = total;
    this.scrubReleaseTimeout.start();
    return true;
  }

  /**
   * Moves the preview to a pointer position while the seek bar is dragged. The caller commits the position with
   * {@link commit} when the drag ends. Does nothing when the stream is not seekable.
   * @param fraction position in `[0, 1]`; for live streams `1` is the live edge
   * @returns whether the stream can be seeked
   */
  drag(fraction: number, state: Readonly<PlayerViewState>): boolean {
    if (getSeekableSeconds(state) <= 0) {
      return false;
    }

    this.stopScrub();
    this.clearTap();
    this.commitTimeout.clear();
    this.startPreview(state);
    this.previewFraction = Math.min(1, Math.max(0, fraction));
    return true;
  }

  /**
   * Ends a scrub when its key is released and commits the position it reached.
   * @returns whether a scrub was ended
   */
  endScrub(): boolean {
    if (!this.isScrubbing) {
      return false;
    }
    this.stopScrub();
    this.commit();
    return true;
  }

  /**
   * Commits a pending preview immediately.
   * @returns whether there was a preview to commit
   */
  commit(): boolean {
    this.stopScrub();
    this.clearTap();
    this.commitTimeout.clear();
    if (this.previewFraction === null || this.committed) {
      return false;
    }

    this.committed = true;
    this.stepCount = 0;
    this.onCommit(this.previewFraction);
    this.settleTimeout.start();
    return true;
  }

  /**
   * Drops the preview once the player has reached the committed position.
   */
  reconcile(state: Readonly<PlayerViewState>): void {
    if (this.committed && Math.abs(getPlaybackFraction(state) - this.previewFraction) < SETTLE_TOLERANCE) {
      this.clear();
    }
  }

  release(): void {
    this.stopScrub();
    this.clearTap();
    this.commitTimeout.clear();
    this.settleTimeout.clear();
  }

  /**
   * Starts a new preview from the playback position unless one is already in progress.
   */
  private startPreview(state: Readonly<PlayerViewState>): void {
    if (this.previewFraction === null || this.committed) {
      this.previewFraction = getPlaybackFraction(state);
      this.committed = false;
      this.stepCount = 0;
      this.settleTimeout.clear();
    }
  }

  private applyTap(state: Readonly<PlayerViewState> | undefined): void {
    const tap = this.pendingTap;
    this.clearTap();
    if (tap && state) {
      this.step(tap.direction, state);
      this.onChange();
    }
  }

  private clearTap(): void {
    this.pendingTap = null;
    this.tapTimeout.clear();
  }

  private advanceScrub(): void {
    const now = Date.now();
    const elapsedSeconds = (now - this.scrubLastTickAt) / 1000;
    this.scrubLastTickAt = now;

    const total = this.scrubSeekableSeconds;
    const speed = Math.min(
      SCRUB_START_SPEED * Math.pow(2, (now - this.scrubStartedAt) / SCRUB_DOUBLING_MS),
      SCRUB_MAX_SPEED_FRACTION * total,
    );
    const fraction = this.previewFraction + (this.scrubDirection * speed * elapsedSeconds) / total;
    this.previewFraction = Math.min(1, Math.max(0, fraction));
    this.onChange();
  }

  private stopScrub(): void {
    this.scrubDirection = null;
    this.scrubTicker.clear();
    this.scrubReleaseTimeout.clear();
  }

  private clear(): void {
    this.previewFraction = null;
    this.committed = false;
    this.settleTimeout.clear();
  }
}

function getSeekableSeconds(state: Readonly<PlayerViewState>): number {
  if (state.isLive) {
    return state.timeShiftAvailable ? -state.maxTimeShift : 0;
  }
  return state.duration;
}
