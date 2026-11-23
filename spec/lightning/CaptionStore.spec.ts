import { PlayerEvent, SubtitleCueEvent } from 'bitmovin-player';
import { MockHelper, TestingPlayerAPI } from '../helper/MockHelper';
import { ActiveCaptionCue, CaptionStore } from '../../src/ts/lightning/state/CaptionStore';

describe('CaptionStore', () => {
  let player: TestingPlayerAPI;
  let store: CaptionStore;
  let latest: readonly ActiveCaptionCue[];

  beforeEach(() => {
    player = MockHelper.getPlayerMock();
    store = new CaptionStore(player);
    store.subscribe(cues => (latest = cues));
  });

  afterEach(() => store.release());

  function cue(type: PlayerEvent, overrides: Partial<SubtitleCueEvent> = {}) {
    player.eventEmitter.fireEvent<SubtitleCueEvent>({
      type,
      timestamp: Date.now(),
      subtitleId: 'CC1',
      start: 10,
      end: 12,
      text: 'BIP!',
      ...overrides,
    });
  }

  function fire(type: PlayerEvent) {
    player.eventEmitter.fireEvent({ type, timestamp: Date.now() });
  }

  it('adds cues on CueEnter and removes them on CueExit', () => {
    cue(PlayerEvent.CueEnter, { position: { row: 14, column: 14 } });
    cue(PlayerEvent.CueEnter, { start: 11, text: 'BOP!', position: { row: 13, column: 4 } });
    expect(latest.map(c => c.text)).toEqual(['BIP!', 'BOP!']);

    cue(PlayerEvent.CueExit, { position: { row: 14, column: 14 } });
    expect(latest.map(c => c.text)).toEqual(['BOP!']);
  });

  it('replaces a CEA-608 row in place when CueUpdate changes its text', () => {
    cue(PlayerEvent.CueEnter, { text: 'HEL', position: { row: 14, column: 0 } });
    const id = latest[0].id;

    cue(PlayerEvent.CueUpdate, { text: 'HELLO', end: 15, position: { row: 14, column: 0 } });

    expect(latest).toHaveLength(1);
    expect(latest[0]).toMatchObject({ id, text: 'HELLO', end: 15 });
  });

  it('matches cues without a position by text, like the HTML overlay', () => {
    cue(PlayerEvent.CueEnter, { text: 'First line' });
    cue(PlayerEvent.CueEnter, { text: 'Second line' });

    cue(PlayerEvent.CueExit, { text: 'Second line' });

    expect(latest.map(c => c.text)).toEqual(['First line']);
  });

  it('treats a missing row or column on CEA-608 cues as 0', () => {
    cue(PlayerEvent.CueEnter, { position: { row: undefined, column: 3 } });

    expect(latest[0].position).toEqual({ row: 0, column: 3 });
  });

  it('clears all cues when subtitles are disabled or the source is unloaded', () => {
    cue(PlayerEvent.CueEnter, { position: { row: 14, column: 14 } });
    fire(PlayerEvent.SubtitleDisabled);
    expect(latest).toEqual([]);

    cue(PlayerEvent.CueEnter, { position: { row: 14, column: 14 } });
    fire(PlayerEvent.SourceUnloaded);
    expect(latest).toEqual([]);
  });

  it('drops cues that no longer cover the playback time after a seek', () => {
    cue(PlayerEvent.CueEnter, { start: 10, end: 12, text: 'OLD' });
    cue(PlayerEvent.CueEnter, { start: 30, end: 33, text: 'CURRENT' });
    (player.getCurrentTime as jest.Mock).mockReturnValue(31);

    fire(PlayerEvent.Seeked);

    expect(latest.map(c => c.text)).toEqual(['CURRENT']);
  });
});
