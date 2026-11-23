import { PlayerEvent } from 'bitmovin-player';
import { MockHelper, TestingPlayerAPI } from '../helper/MockHelper';
import { PlayerStore } from '../../src/ts/lightning/state/PlayerStore';
import { PlayerActions } from '../../src/ts/lightning/state/PlayerActions';
import { getPlaybackFraction, PlayerViewState } from '../../src/ts/lightning/state/PlayerViewState';

describe('PlayerStore', () => {
  let player: TestingPlayerAPI;
  let store: PlayerStore;

  beforeEach(() => {
    player = MockHelper.getPlayerMock();
  });

  afterEach(() => {
    store?.release();
  });

  function loadVod({ currentTime = 0, duration = 100, bufferLength = 0 } = {}) {
    (player.getSource as jest.Mock).mockReturnValue({ dash: 'test.mpd' });
    (player.isLive as jest.Mock).mockReturnValue(false);
    (player.getCurrentTime as jest.Mock).mockReturnValue(currentTime);
    (player.getDuration as jest.Mock).mockReturnValue(duration);
    (player.getVideoBufferLength as jest.Mock).mockReturnValue(bufferLength);
  }

  function loadLive({ timeShift = 0, maxTimeShift = -60 } = {}) {
    (player.getSource as jest.Mock).mockReturnValue({ hls: 'live.m3u8' });
    (player.isLive as jest.Mock).mockReturnValue(true);
    (player.getDuration as jest.Mock).mockReturnValue(Infinity);
    (player.getTimeShift as jest.Mock).mockReturnValue(timeShift);
    (player.getMaxTimeShift as jest.Mock).mockReturnValue(maxTimeShift);
  }

  function fire(type: PlayerEvent) {
    player.eventEmitter.fireEvent({ type, timestamp: Date.now() });
  }

  it('reports idle without a source', () => {
    store = new PlayerStore(player);

    expect(store.getState().playback).toBe('idle');
    expect(store.getState().duration).toBe(0);
  });

  it('follows playback state changes from player events', () => {
    loadVod();
    store = new PlayerStore(player);
    const states: PlayerViewState['playback'][] = [];
    store.subscribe(state => states.push(state.playback));

    (player.isPlaying as jest.Mock).mockReturnValue(true);
    fire(PlayerEvent.Play);
    (player.isPlaying as jest.Mock).mockReturnValue(false);
    (player.isPaused as jest.Mock).mockReturnValue(true);
    fire(PlayerEvent.Paused);
    (player.hasEnded as jest.Mock).mockReturnValue(true);
    fire(PlayerEvent.PlaybackFinished);

    expect(states).toEqual(['prepared', 'playing', 'paused', 'finished']);
  });

  it('does not notify listeners when nothing changed', () => {
    loadVod({ currentTime: 10 });
    store = new PlayerStore(player);
    const listener = jest.fn();
    store.subscribe(listener);

    fire(PlayerEvent.TimeChanged);
    fire(PlayerEvent.TimeChanged);

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('computes VOD time and buffer progress', () => {
    loadVod({ currentTime: 25, duration: 100, bufferLength: 15 });
    store = new PlayerStore(player);

    const state = store.getState();
    expect(state.currentTime).toBe(25);
    expect(state.bufferedUntil).toBe(40);
    expect(getPlaybackFraction(state)).toBe(0.25);
  });

  it('treats live streams with timeshift relative to the live edge', () => {
    loadLive({ timeShift: -15, maxTimeShift: -60 });
    store = new PlayerStore(player);

    const state = store.getState();
    expect(state.isLive).toBe(true);
    expect(state.duration).toBe(0);
    expect(state.timeShiftAvailable).toBe(true);
    expect(getPlaybackFraction(state)).toBe(0.75);
  });

  it('picks up a live stream turning into VOD on DurationChanged', () => {
    loadLive();
    store = new PlayerStore(player);

    loadVod({ duration: 300 });
    fire(PlayerEvent.DurationChanged);

    expect(store.getState().isLive).toBe(false);
    expect(store.getState().duration).toBe(300);
  });

  it('stops notifying after release', () => {
    loadVod();
    store = new PlayerStore(player);
    const listener = jest.fn();
    store.subscribe(listener);
    store.release();

    expect(player.off).toHaveBeenCalled();
    (player.getCurrentTime as jest.Mock).mockReturnValue(50);
    store.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('PlayerActions', () => {
  let player: TestingPlayerAPI;
  let store: PlayerStore;
  let actions: PlayerActions;

  beforeEach(() => {
    player = MockHelper.getPlayerMock();
    store = new PlayerStore(player);
    actions = new PlayerActions(player, store);
  });

  afterEach(() => store.release());

  it('seeks within the seekable range for VOD', () => {
    (player.getSource as jest.Mock).mockReturnValue({ dash: 'test.mpd' });
    (player.isLive as jest.Mock).mockReturnValue(false);
    (player.getDuration as jest.Mock).mockReturnValue(200);
    (player.getSeekableRange as jest.Mock).mockReturnValue({ start: 10, end: 210 });
    store.refresh();

    actions.seekToFraction(0.5);

    expect(player.seek).toHaveBeenCalledWith(110, 'ui');
  });

  it('time-shifts for live streams, with 1 meaning the live edge', () => {
    (player.getSource as jest.Mock).mockReturnValue({ hls: 'live.m3u8' });
    (player.isLive as jest.Mock).mockReturnValue(true);
    (player.getMaxTimeShift as jest.Mock).mockReturnValue(-60);
    (player.getTimeShift as jest.Mock).mockReturnValue(0);
    store.refresh();

    actions.seekToFraction(0.25);
    actions.seekToFraction(1);

    expect(player.timeShift).toHaveBeenNthCalledWith(1, -45, 'ui');
    expect(player.timeShift).toHaveBeenNthCalledWith(2, -0, 'ui');
  });

  it('toggles between play and pause', () => {
    (player.isPlaying as jest.Mock).mockReturnValue(false);
    actions.togglePlay();
    (player.isPlaying as jest.Mock).mockReturnValue(true);
    actions.togglePlay();

    expect(player.play).toHaveBeenCalledWith('ui');
    expect(player.pause).toHaveBeenCalledWith('ui');
  });
});
