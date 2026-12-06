import { PlayerEvent } from 'bitmovin-player';
import { MockHelper, TestingPlayerAPI } from '../helper/MockHelper';
import { PlayerStore } from '../../src/ts/lightning/state/PlayerStore';
import { PlayerActions } from '../../src/ts/lightning/state/PlayerActions';
import { getPlaybackFraction, PlayerViewState } from '../../src/ts/lightning/state/PlayerViewState';

/**
 * The shared player mock has no subtitle API or ViewMode.Inline; the Lightning store reads both on every refresh.
 */
function getLightningPlayerMock(): TestingPlayerAPI {
  const player = MockHelper.getPlayerMock();
  (player as any).subtitles = { list: jest.fn((): unknown[] => []), enable: jest.fn(), disable: jest.fn() };
  (player as any).exports.ViewMode.Inline = 'inline';
  (player as any).setViewMode = jest.fn();
  return player;
}

describe('PlayerStore', () => {
  let player: TestingPlayerAPI;
  let store: PlayerStore;

  beforeEach(() => {
    player = getLightningPlayerMock();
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

  it('lists subtitle and audio tracks with the active ones selected', () => {
    loadVod();
    (player.subtitles.list as jest.Mock).mockReturnValue([
      { id: 'en', label: 'English', lang: 'en', enabled: false },
      { id: 'CC1', label: '', lang: 'en', enabled: true },
    ]);
    (player.getAvailableAudio as jest.Mock).mockReturnValue([
      { id: 'a1', label: 'English', lang: 'en' },
      { id: 'a2', label: 'Deutsch', lang: 'de' },
    ]);
    (player.getAudio as jest.Mock).mockReturnValue({ id: 'a2' });
    store = new PlayerStore(player);

    expect(store.getState().subtitles).toEqual([
      { id: 'en', label: 'English', selected: false },
      { id: 'CC1', label: 'en', selected: true },
    ]);
    expect(store.getState().audioTracks.map(track => track.selected)).toEqual([false, true]);
  });

  it('notifies when the track selection changes but not for an identical rebuilt list', () => {
    loadVod();
    (player.subtitles.list as jest.Mock).mockReturnValue([{ id: 'en', label: 'English', enabled: false }]);
    store = new PlayerStore(player);
    const listener = jest.fn();
    store.subscribe(listener);

    fire(PlayerEvent.TimeChanged);
    expect(listener).toHaveBeenCalledTimes(1);

    (player.subtitles.list as jest.Mock).mockReturnValue([{ id: 'en', label: 'English', enabled: true }]);
    fire(PlayerEvent.SubtitleEnabled);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('tracks mute and fullscreen even without a source', () => {
    (player.isMuted as jest.Mock).mockReturnValue(true);
    (player.getViewMode as jest.Mock).mockReturnValue('fullscreen');
    (player.isViewModeAvailable as jest.Mock).mockReturnValue(true);
    store = new PlayerStore(player);

    expect(store.getState()).toMatchObject({
      playback: 'idle',
      muted: true,
      fullscreen: true,
      fullscreenAvailable: true,
    });
  });

  describe('buffering', () => {
    function fire(type: PlayerEvent) {
      player.eventEmitter.fireEvent({ type, timestamp: Date.now() } as any);
    }

    beforeEach(() => {
      loadVod();
      (player.isStalled as jest.Mock).mockReturnValue(false);
      store = new PlayerStore(player);
    });

    it('waits from play until the first frame', () => {
      fire(PlayerEvent.Play);
      expect(store.getState().buffering).toBe(true);

      fire(PlayerEvent.Playing);
      expect(store.getState().buffering).toBe(false);
    });

    it('waits for seeks while playing, but not for paused seeks', () => {
      (player.isPlaying as jest.Mock).mockReturnValue(false);
      fire(PlayerEvent.Seek);
      expect(store.getState().buffering).toBe(false);

      (player.isPlaying as jest.Mock).mockReturnValue(true);
      fire(PlayerEvent.Seek);
      expect(store.getState().buffering).toBe(true);

      fire(PlayerEvent.Seeked);
      expect(store.getState().buffering).toBe(false);
    });

    it('waits while stalled', () => {
      fire(PlayerEvent.StallStarted);
      expect(store.getState().buffering).toBe(true);

      fire(PlayerEvent.StallEnded);
      expect(store.getState().buffering).toBe(false);
    });
  });

  it('starts buffering when the player is already stalled', () => {
    loadVod();
    (player.isStalled as jest.Mock).mockReturnValue(true);
    store = new PlayerStore(player);

    expect(store.getState().buffering).toBe(true);
  });

  it('reports the volume, with muted and volume 0 both shown as muted at volume 0', () => {
    (player.getVolume as jest.Mock).mockReturnValue(40);
    store = new PlayerStore(player);
    expect(store.getState()).toMatchObject({ muted: false, volume: 40 });

    (player.isMuted as jest.Mock).mockReturnValue(true);
    store.refresh();
    expect(store.getState()).toMatchObject({ muted: true, volume: 0 });

    (player.isMuted as jest.Mock).mockReturnValue(false);
    (player.getVolume as jest.Mock).mockReturnValue(0);
    store.refresh();
    expect(store.getState()).toMatchObject({ muted: true, volume: 0 });
  });

  it('follows volume changes', () => {
    (player.getVolume as jest.Mock).mockReturnValue(40);
    store = new PlayerStore(player);

    (player.getVolume as jest.Mock).mockReturnValue(70);
    player.eventEmitter.fireEvent({ type: PlayerEvent.VolumeChanged, timestamp: Date.now() } as any);

    expect(store.getState().volume).toBe(70);
  });

  it('looks up VOD thumbnails at the seekable-range time of a seek bar position', () => {
    loadVod({ duration: 200 });
    (player.getSeekableRange as jest.Mock).mockReturnValue({ start: 10, end: 210 });
    (player.getThumbnail as jest.Mock).mockReturnValue({ url: 'sprite.jpg' });
    store = new PlayerStore(player);

    expect(store.getThumbnailAt(0.25)).toEqual({ url: 'sprite.jpg' });
    expect(player.getThumbnail).toHaveBeenCalledWith(60);
  });

  it('looks up live thumbnails by wall-clock time', () => {
    loadLive({ timeShift: -10, maxTimeShift: -60 });
    (player.getCurrentTime as jest.Mock).mockReturnValue(1000);
    store = new PlayerStore(player);

    store.getThumbnailAt(0.5);

    // Live edge at 1010, half way back through a 60 s window
    expect(player.getThumbnail).toHaveBeenCalledWith(980);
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
    player = getLightningPlayerMock();
    store = new PlayerStore(player);
    actions = new PlayerActions(player, store);
  });

  it('selects one subtitle track exclusively, or turns all off', () => {
    (player.getSource as jest.Mock).mockReturnValue({ dash: 'test.mpd' });
    (player.subtitles.list as jest.Mock).mockReturnValue([
      { id: 'en', label: 'English', enabled: true },
      { id: 'de', label: 'Deutsch', enabled: false },
    ]);
    store.refresh();

    actions.selectSubtitle('de');
    actions.selectSubtitle(null);

    expect(player.subtitles.enable).toHaveBeenCalledWith('de', true);
    expect(player.subtitles.disable).toHaveBeenCalledWith('en');
    expect(player.subtitles.disable).toHaveBeenCalledTimes(1);
  });

  it('toggles mute and fullscreen from the current state', () => {
    (player.isMuted as jest.Mock).mockReturnValue(true);
    actions.toggleMute();
    expect(player.unmute).toHaveBeenCalled();

    (player.getViewMode as jest.Mock).mockReturnValue('fullscreen');
    store.refresh();
    actions.toggleFullscreen();
    expect(player.setViewMode).toHaveBeenCalledWith('inline');
  });

  afterEach(() => {
    actions.release();
    store.release();
  });

  it('unmutes to the volume from before a volume slider change that ended at 0', () => {
    (player.getVolume as jest.Mock).mockReturnValue(60);
    const change = actions.startVolumeChange();
    change.update(30);
    change.finish(0);

    expect(player.setVolume).toHaveBeenLastCalledWith(60, expect.anything());
    expect(player.mute).toHaveBeenCalled();

    (player.isMuted as jest.Mock).mockReturnValue(true);
    (player.setVolume as jest.Mock).mockClear();
    actions.toggleMute();

    expect(player.unmute).toHaveBeenCalled();
    expect(player.setVolume).toHaveBeenCalledWith(60, expect.anything());
  });

  it('stops following the player on release', () => {
    actions.release();

    expect(player.off).toHaveBeenCalledWith(PlayerEvent.VolumeChanged, expect.any(Function));
  });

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
