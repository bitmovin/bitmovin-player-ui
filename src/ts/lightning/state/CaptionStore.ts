import { PlayerAPI, PlayerEventBase, SubtitleCueEvent } from 'bitmovin-player';

/**
 * A subtitle or caption cue that is currently on screen.
 */
export interface ActiveCaptionCue {
  /** Stable id for the lifetime of the cue, also across text changes from CueUpdate. */
  readonly id: number;
  readonly subtitleId: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
  /** Set for CEA-608 captions: the cell on the 15 rows by 32 columns caption grid. */
  readonly position?: { readonly row: number; readonly column: number };
}

export type CaptionCuesListener = (cues: readonly ActiveCaptionCue[]) => void;

/**
 * Tracks the cues between CueEnter and CueExit, so the overlay can render from a list instead of handling events.
 */
export class CaptionStore {
  private readonly player: PlayerAPI;
  private readonly playerListeners: [string, (event: PlayerEventBase) => void][] = [];
  private readonly listeners: CaptionCuesListener[] = [];
  private cues: ActiveCaptionCue[] = [];
  private nextId = 1;

  constructor(player: PlayerAPI) {
    this.player = player;

    const PlayerEvent = player.exports.PlayerEvent;
    this.on(PlayerEvent.CueEnter, (event: SubtitleCueEvent) => this.cueEnter(event));
    this.on(PlayerEvent.CueUpdate, (event: SubtitleCueEvent) => this.cueUpdate(event));
    this.on(PlayerEvent.CueExit, (event: SubtitleCueEvent) => this.cueExit(event));

    // Same clearing rules as the HTML SubtitleOverlay
    const clearAll = () => this.setCues([]);
    [PlayerEvent.SubtitleDisabled, PlayerEvent.AudioChanged, PlayerEvent.PlaybackFinished, PlayerEvent.SourceUnloaded]
      .filter(event => event != null)
      .forEach(event => this.on(event, clearAll));

    const clearInactive = () => {
      const time = player.getCurrentTime();
      this.setCues(this.cues.filter(cue => cue.start <= time && time <= cue.end));
    };
    this.on(PlayerEvent.Seeked, clearInactive);
    this.on(PlayerEvent.TimeShifted, clearInactive);
  }

  getCues(): readonly ActiveCaptionCue[] {
    return this.cues;
  }

  /**
   * Registers a listener that is called immediately with the current cues and on every change.
   * @returns a function that unsubscribes the listener
   */
  subscribe(listener: CaptionCuesListener): () => void {
    this.listeners.push(listener);
    listener(this.cues);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index > -1) {
        this.listeners.splice(index, 1);
      }
    };
  }

  release(): void {
    this.playerListeners.forEach(([event, callback]) => this.player.off(event as any, callback));
    this.playerListeners.length = 0;
    this.listeners.length = 0;
    this.cues = [];
  }

  private cueEnter(event: SubtitleCueEvent): void {
    this.setCues([...this.cues, this.toCue(event, this.nextId++)]);
  }

  private cueUpdate(event: SubtitleCueEvent): void {
    const index = this.findIndex(event);
    if (index < 0) {
      return;
    }

    const cues = this.cues.slice();
    cues[index] = this.toCue(event, cues[index].id);
    this.setCues(cues);
  }

  private cueExit(event: SubtitleCueEvent): void {
    const index = this.findIndex(event);
    if (index < 0) {
      return;
    }

    const cues = this.cues.slice();
    cues.splice(index, 1);
    this.setCues(cues);
  }

  /**
   * Finds the oldest active cue matching the event. CEA-608 cues are matched by start time and grid cell rather than
   * text, so an update that changes the text (as rows being painted on would) still replaces the right cue. Other
   * cues are matched by start time and text like in the HTML SubtitleOverlay; the end time is not stable enough.
   */
  private findIndex(event: SubtitleCueEvent): number {
    const position = normalizePosition(event);
    return this.cues.findIndex(
      cue =>
        cue.subtitleId === event.subtitleId &&
        cue.start === event.start &&
        (position
          ? cue.position?.row === position.row && cue.position?.column === position.column
          : cue.text === event.text),
    );
  }

  private toCue(event: SubtitleCueEvent, id: number): ActiveCaptionCue {
    return {
      id,
      subtitleId: event.subtitleId,
      text: event.text ?? '',
      start: event.start,
      end: event.end,
      position: normalizePosition(event),
    };
  }

  private setCues(cues: ActiveCaptionCue[]): void {
    if (cues.length === 0 && this.cues.length === 0) {
      return;
    }

    this.cues = cues;
    this.listeners.slice().forEach(listener => listener(cues));
  }

  private on(event: string, callback: (event: any) => void): void {
    this.player.on(event as any, callback);
    this.playerListeners.push([event, callback]);
  }
}

/**
 * The player sometimes leaves row or column undefined on CEA-608 cues; like the HTML overlay, treat them as 0.
 */
function normalizePosition(event: SubtitleCueEvent): ActiveCaptionCue['position'] {
  if (event.position == null) {
    return undefined;
  }
  return { row: event.position.row || 0, column: event.position.column || 0 };
}
