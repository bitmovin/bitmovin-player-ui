import { Timeout } from '../../utils/Timeout';
import { getPlaybackFraction, PlayerViewState } from '../state/PlayerViewState';

const BASE_STEP_SECONDS = 10;
/** Every this many consecutive steps the step size grows by {@link BASE_STEP_SECONDS}. */
const STEPS_PER_ACCELERATION = 5;
const MAX_STEP_FRACTION = 0.05;
/** How close the player has to get to the target before the preview hands back to the real position. */
const SETTLE_TOLERANCE = 0.01;
const SETTLE_TIMEOUT_MS = 3000;

/**
 * Keyboard seeking for the seek bar. Steps only move a preview position; a single seek is committed after the user
 * stops stepping for {@link commitDelayMs} or confirms with Select. This avoids flooding the player with seeks while a
 * key is held down.
 */
export class SeekPreview {
  private readonly onCommit: (fraction: number) => void;
  private readonly commitTimeout: Timeout;
  private readonly settleTimeout: Timeout;
  private previewFraction: number | null = null;
  private committed = false;
  private stepCount = 0;

  constructor(onCommit: (fraction: number) => void, commitDelayMs = 600) {
    this.onCommit = onCommit;
    this.commitTimeout = new Timeout(commitDelayMs, () => this.commit());
    this.settleTimeout = new Timeout(SETTLE_TIMEOUT_MS, () => this.clear());
  }

  /**
   * The position to display instead of the playback position, or `null` when there is no preview.
   */
  get fraction(): number | null {
    return this.previewFraction;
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

    if (this.previewFraction === null || this.committed) {
      this.previewFraction = getPlaybackFraction(state);
      this.committed = false;
      this.stepCount = 0;
      this.settleTimeout.clear();
    }

    const seconds = BASE_STEP_SECONDS * (1 + Math.floor(this.stepCount / STEPS_PER_ACCELERATION));
    const stepFraction = Math.min(seconds / total, MAX_STEP_FRACTION);
    this.previewFraction = Math.min(1, Math.max(0, this.previewFraction + direction * stepFraction));
    this.stepCount++;
    this.commitTimeout.start();
    return true;
  }

  /**
   * Commits a pending preview immediately.
   * @returns whether there was a preview to commit
   */
  commit(): boolean {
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
    this.commitTimeout.clear();
    this.settleTimeout.clear();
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
