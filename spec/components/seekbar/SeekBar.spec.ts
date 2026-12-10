import { AdLinearityChangedEvent, PlayerEvent } from 'bitmovin-player';
import { MockHelper, TestingPlayerAPI } from '../../helper/MockHelper';
import { SeekBar } from '../../../src/ts/components/seekbar/SeekBar';
import { SeekBarLabel } from '../../../src/ts/components/seekbar/SeekBarLabel';
import { UIInstanceManager } from '../../../src/ts/UIManager';
import { Timeout } from '../../../src/ts/utils/Timeout';
import { DOM } from '../../../src/ts/DOM';
import { UIUtils } from '../../../src/ts/utils/UIUtils';

let playerMock: TestingPlayerAPI;
let uiInstanceManagerMock: UIInstanceManager;

let seekbar: SeekBar;

describe('SeekBar', () => {
  beforeEach(() => {
    playerMock = MockHelper.getPlayerMock();
    uiInstanceManagerMock = MockHelper.getUiInstanceManagerMock();

    seekbar = new SeekBar({ smoothPlaybackPositionUpdateIntervalMs: 1 });
    seekbar.getDomElement();
  });

  describe('becomes visible when switching from live to vod', () => {
    it('when live had no time shift', () => {
      jest.spyOn(playerMock, 'getMaxTimeShift').mockReturnValue(0);
      jest.spyOn(playerMock, 'isLive').mockReturnValue(true);
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(Infinity);

      seekbar.configure(playerMock, uiInstanceManagerMock);

      jest.spyOn(playerMock, 'isLive').mockReturnValue(false);
      const showSpy = jest.spyOn(seekbar, 'show');

      playerMock.eventEmitter.fireDurationChangedEvent();

      expect(showSpy).toHaveBeenCalled();
    });
  });

  describe('disables smoothPlaybackPositionUpdater on Live Streams', () => {
    it('clears smoothPlaybackPositionUpdater when AD is finished', () => {
      jest.spyOn(playerMock, 'isLive').mockReturnValue(true);
      jest.spyOn(playerMock, 'getMaxTimeShift').mockReturnValue(-60);
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(Infinity);
      seekbar.configure(playerMock, uiInstanceManagerMock);

      jest.spyOn(playerMock, 'isLive').mockReturnValue(false);
      playerMock.eventEmitter.fireAdBreakStartedEvent();

      const playbackUpdater: Timeout = (seekbar as any).smoothPlaybackPositionUpdater;
      const clearSpy = jest.spyOn(playbackUpdater, 'clear');

      jest.spyOn(playerMock, 'isLive').mockReturnValue(true);
      playerMock.eventEmitter.fireAdBreakFinishedEvent();

      expect(clearSpy).toHaveBeenCalled();
    });
  });

  describe('disabled state during ads', () => {
    let attributes: Map<string, string>;

    beforeEach(() => {
      // Track attributes on the DOM mock so the resulting accessible state can be asserted
      attributes = new Map<string, string>([['role', 'slider']]);
      const mockDomElement = MockHelper.generateDOMMock();
      mockDomElement.attr.mockImplementation((name: string, value: string) => {
        attributes.set(name, value);
        return mockDomElement;
      });
      mockDomElement.removeAttr.mockImplementation((name: string) => attributes.delete(name));
      jest.spyOn(seekbar, 'getDomElement').mockReturnValue(mockDomElement);
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(100);

      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    it.each([
      { adType: 'linear', isLinear: true, expectedAriaDisabled: 'true' },
      { adType: 'non-linear', isLinear: false, expectedAriaDisabled: undefined },
    ])(
      'should set aria-disabled to $expectedAriaDisabled while a $adType ad is playing',
      ({ isLinear, expectedAriaDisabled }) => {
        playerMock.eventEmitter.fireAdStartedEvent({ isLinear });

        expect(attributes.get('aria-disabled')).toBe(expectedAriaDisabled);
        expect(attributes.get('role')).toBe('slider');
      },
    );

    it.each([
      { endEvent: 'AdBreakFinished', fireEndEvent: () => playerMock.eventEmitter.fireAdBreakFinishedEvent() },
      { endEvent: 'SourceUnloaded', fireEndEvent: () => playerMock.eventEmitter.fireSourceUnloadedEvent() },
    ])('should enable the seek bar again on $endEvent after a linear ad', ({ fireEndEvent }) => {
      playerMock.eventEmitter.fireAdStartedEvent({ isLinear: true });

      fireEndEvent();

      expect(seekbar.isEnabled()).toBe(true);
      expect(attributes.has('aria-disabled')).toBe(false);
    });

    it.each([
      { moment: 'before', disableBeforeAd: true },
      { moment: 'during', disableBeforeAd: false },
    ])('should keep a seek bar that was disabled $moment the linear ad disabled afterwards', ({ disableBeforeAd }) => {
      if (disableBeforeAd) {
        seekbar.disable();
      }
      playerMock.eventEmitter.fireAdStartedEvent({ isLinear: true });
      if (!disableBeforeAd) {
        seekbar.disable();
      }

      playerMock.eventEmitter.fireAdBreakFinishedEvent();

      expect(seekbar.isDisabled()).toBe(true);
      expect(attributes.get('aria-disabled')).toBe('true');
    });

    it('should keep the seek bar disabled until the ad break finishes when it is enabled during a linear ad', () => {
      playerMock.eventEmitter.fireAdStartedEvent({ isLinear: true });

      seekbar.enable();
      expect(seekbar.isDisabled()).toBe(true);

      playerMock.eventEmitter.fireAdBreakFinishedEvent();
      expect(seekbar.isEnabled()).toBe(true);
    });

    it.each([
      { from: 'linear', to: 'non-linear', startsLinear: true, isLinear: false, expectedAriaDisabled: undefined },
      { from: 'non-linear', to: 'linear', startsLinear: false, isLinear: true, expectedAriaDisabled: 'true' },
    ])(
      'should update aria-disabled when an ad switches from $from to $to',
      ({ startsLinear, isLinear, expectedAriaDisabled }) => {
        playerMock.eventEmitter.fireAdStartedEvent({ isLinear: startsLinear });

        playerMock.eventEmitter.fireEvent<AdLinearityChangedEvent>({
          type: PlayerEvent.AdLinearityChanged,
          timestamp: Date.now(),
          isLinear,
        });

        expect(attributes.get('aria-disabled')).toBe(expectedAriaDisabled);
      },
    );

    it.each([
      { state: 'during a linear ad', isLinear: true, expectedSeeks: 0 },
      { state: 'during a non-linear ad', isLinear: false, expectedSeeks: 1 },
    ])('should start $expectedSeeks seeks on pointer down $state', ({ isLinear, expectedSeeks }) => {
      const onSeekSpy = jest.fn();
      seekbar.onSeek.subscribe(onSeekSpy);
      const pointerDownHandler = (seekbar['seekBar'].on as jest.Mock).mock.calls.find(
        ([eventNames]) => eventNames === 'touchstart mousedown',
      )?.[1] as (event: Partial<MouseEvent>) => void;
      playerMock.eventEmitter.fireAdStartedEvent({ isLinear });

      pointerDownHandler({ preventDefault: jest.fn() });

      expect(onSeekSpy).toHaveBeenCalledTimes(expectedSeeks);
    });
  });

  describe('a drag in progress when the seek bar is disabled', () => {
    // The drag is tracked through handlers on the seek bar and on a DOM wrapper around the document
    const domHandlers = (method: 'on' | 'off') =>
      (DOM as jest.MockedClass<typeof DOM>).mock.instances.reduce(
        (calls, instance) => calls.concat((instance[method] as jest.Mock).mock.calls),
        [] as unknown[][],
      );
    const findHandler = (eventNames: string) =>
      domHandlers('on').find(([names]) => names === eventNames)?.[1] as (event: Event) => void;

    beforeEach(() => {
      jest.useFakeTimers();
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(100);
      jest.spyOn(playerMock, 'isPlaying').mockReturnValue(true);
      playerMock.play = jest.fn();
      playerMock.pause = jest.fn();
      seekbar['seekBar'].offset = jest.fn().mockReturnValue({ left: 0, top: 0 });
      seekbar['seekBar'].width = jest.fn().mockReturnValue(100);
      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should end the drag exactly once when an onSeek listener disables the seek bar', () => {
      seekbar.onSeek.subscribe(() => seekbar.disable());

      findHandler('touchstart mousedown')(new MouseEvent('mousedown'));
      findHandler('mouseup')(new MouseEvent('mouseup'));

      expect(uiInstanceManagerMock.onSeeked.dispatch).toHaveBeenCalledTimes(1);
      expect(playerMock.play).toHaveBeenCalledTimes(1);
    });

    it('should only run queued scrubbing seeks while the drag is still active', () => {
      const isUserSeekingAtSeek: boolean[] = [];
      playerMock.seek = jest.fn(() => {
        isUserSeekingAtSeek.push(seekbar['isUserSeeking']);
        return true;
      });
      findHandler('touchstart mousedown')(new MouseEvent('mousedown'));
      const scrub = findHandler('mousemove');
      scrub(new MouseEvent('mousemove'));
      scrub(new MouseEvent('mousemove'));

      seekbar.disable();
      seekbar.enable();
      jest.runOnlyPendingTimers();

      expect(isUserSeekingAtSeek).toEqual([true, true]);
    });
  });

  describe('keyboard seeking', () => {
    let mockDomElement: ReturnType<typeof MockHelper.generateDOMMock>;
    let timeShiftSpy: jest.SpyInstance;
    let seekSpy: jest.SpyInstance;

    const pressKey = (keyCode: UIUtils.KeyCode) => {
      const keydownHandler = mockDomElement.on.mock.calls.find(([eventName]) => eventName === 'keydown')?.[1] as (
        event: KeyboardEvent,
      ) => void;
      expect(keydownHandler).toEqual(expect.any(Function));
      keydownHandler({ keyCode, preventDefault: jest.fn() } as unknown as KeyboardEvent);
    };

    // The UI manager dispatches onUpdated when a source is loaded or a UI variant is added for a loaded source.
    const dispatchUiUpdated = () => {
      const onUpdated = uiInstanceManagerMock.getConfig().events.onUpdated as unknown as {
        subscribe: jest.Mock<void, [() => void]>;
      };
      onUpdated.subscribe.mock.calls.forEach(([listener]) => listener());
    };

    const mockLiveSource = () => {
      jest.spyOn(playerMock, 'isLive').mockReturnValue(true);
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(Infinity);
      jest.spyOn(playerMock, 'getMaxTimeShift').mockReturnValue(-60);
      jest.spyOn(playerMock, 'getTimeShift').mockReturnValue(-10);
    };

    const mockVodSource = () => {
      jest.spyOn(playerMock, 'isLive').mockReturnValue(false);
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(100);
      jest.spyOn(playerMock, 'getCurrentTime').mockReturnValue(30);
    };

    beforeEach(() => {
      mockDomElement = MockHelper.generateDOMMock();
      jest.spyOn(seekbar, 'getDomElement').mockReturnValue(mockDomElement);
      timeShiftSpy = jest.spyOn(playerMock, 'timeShift');
      seekSpy = jest.spyOn(playerMock, 'seek');
    });

    it.each`
      smoothPlaybackPositionUpdateIntervalMs
      ${1}
      ${SeekBar.SMOOTH_PLAYBACK_POSITION_UPDATE_DISABLED}
    `(
      'should time-shift when configured while a live source is loaded (smoothPlaybackPositionUpdateIntervalMs=$smoothPlaybackPositionUpdateIntervalMs)',
      ({ smoothPlaybackPositionUpdateIntervalMs }) => {
        seekbar = new SeekBar({ smoothPlaybackPositionUpdateIntervalMs });
        // Build the child elements before replacing the root element with the mock
        seekbar.getDomElement();
        jest.spyOn(seekbar, 'getDomElement').mockReturnValue(mockDomElement);
        mockLiveSource();

        seekbar.configure(playerMock, uiInstanceManagerMock);
        // A UI variant added for an already loaded source receives onUpdated, without a change of the live state
        dispatchUiUpdated();

        pressKey(UIUtils.KeyCode.LeftArrow);
        expect(timeShiftSpy).toHaveBeenLastCalledWith(-11);

        pressKey(UIUtils.KeyCode.End);
        expect(timeShiftSpy).toHaveBeenLastCalledWith(0);
        expect(seekSpy).not.toHaveBeenCalled();
      },
    );

    it.each`
      smoothPlaybackPositionUpdateIntervalMs
      ${1}
      ${SeekBar.SMOOTH_PLAYBACK_POSITION_UPDATE_DISABLED}
    `(
      'should time-shift after a live source is loaded into a VOD-configured seek bar (smoothPlaybackPositionUpdateIntervalMs=$smoothPlaybackPositionUpdateIntervalMs)',
      ({ smoothPlaybackPositionUpdateIntervalMs }) => {
        seekbar = new SeekBar({ smoothPlaybackPositionUpdateIntervalMs });
        // Build the child elements before replacing the root element with the mock
        seekbar.getDomElement();
        jest.spyOn(seekbar, 'getDomElement').mockReturnValue(mockDomElement);
        mockVodSource();
        seekbar.configure(playerMock, uiInstanceManagerMock);

        mockLiveSource();
        dispatchUiUpdated();
        pressKey(UIUtils.KeyCode.LeftArrow);

        expect(timeShiftSpy).toHaveBeenCalledWith(-11);
        expect(seekSpy).not.toHaveBeenCalled();
      },
    );

    it('should seek again after switching from a live to a VOD source', () => {
      mockLiveSource();
      seekbar.configure(playerMock, uiInstanceManagerMock);

      mockVodSource();
      dispatchUiUpdated();
      pressKey(UIUtils.KeyCode.LeftArrow);

      expect(seekSpy).toHaveBeenCalledWith(29);
      expect(timeShiftSpy).not.toHaveBeenCalled();
    });
  });

  describe('playback position', () => {
    let setPlaybackPositionSpy: jest.SpyInstance;

    beforeEach(() => {
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(20);
      seekbar.configure(playerMock, uiInstanceManagerMock);

      setPlaybackPositionSpy = jest.spyOn(seekbar, 'setPlaybackPosition');
    });

    test.each`
      isLive   | isSeeking | timesCalled
      ${false} | ${true}   | ${0}
      ${true}  | ${true}   | ${0}
      ${false} | ${false}  | ${1}
      ${true}  | ${false}  | ${1}
    `(
      'will not be set when isLive=$isLive, isSeeking=$isSeeking and a stall ended event is fired',
      ({ isLive, isSeeking, timesCalled }) => {
        if (isLive) {
          jest.spyOn(playerMock, 'getMaxTimeShift').mockReturnValue(-60);
        }
        jest.spyOn(seekbar, 'isSeeking').mockReturnValue(isSeeking);
        jest.spyOn(playerMock, 'isLive').mockReturnValue(isLive);

        playerMock.eventEmitter.fireStallEndedEvent();

        expect(setPlaybackPositionSpy).toHaveBeenCalledTimes(timesCalled);
      },
    );

    it('will be moved after a successful seeked event', () => {
      playerMock.eventEmitter.fireSeekedEvent();
      expect(setPlaybackPositionSpy).toHaveBeenCalledTimes(1);
    });

    it('will move after a successful segment request download', () => {
      playerMock.eventEmitter.fireSegmentRequestFinished();
      expect(setPlaybackPositionSpy).toHaveBeenCalledTimes(1);
    });

    describe('vod event tracking', () => {
      let setBufferPositionSpy: jest.SpyInstance;

      beforeEach(() => {
        setBufferPositionSpy = jest.spyOn(seekbar, 'setBufferPosition');

        jest.spyOn(playerMock, 'getDuration').mockReturnValue(50);

        jest.spyOn(playerMock, 'getSeekableRange').mockImplementation(() => ({ start: 30, end: 40 }));

        const currentTime = 35;
        jest.spyOn(playerMock, 'getCurrentTime').mockReturnValue(currentTime);

        playerMock.eventEmitter.fireSeekEvent(currentTime);
        playerMock.eventEmitter.fireSeekedEvent();
      });

      it('will use the last known playback position location after a successful segment request download and the user is scrubbing', () => {
        const firstPlaybackPercentage = seekbar['playbackPositionPercentage'];

        jest.spyOn(playerMock, 'getSeekableRange').mockImplementation(() => ({ start: 26, end: 30 }));

        seekbar['onSeekPreviewEvent'](40, 100, true);

        playerMock.eventEmitter.fireSegmentRequestFinished();

        expect(setPlaybackPositionSpy).toHaveBeenLastCalledWith(firstPlaybackPercentage);

        const expectedPlaybackPercentage = 18;
        expect(setBufferPositionSpy).toHaveBeenLastCalledWith(expectedPlaybackPercentage);
      });

      it('will update the scrubber location after a successful segment request download and the user is not scrubbing', () => {
        jest.spyOn(playerMock, 'getSeekableRange').mockImplementation(() => ({ start: 26, end: 30 }));

        seekbar['onSeekPreviewEvent'](18, 100, false);

        playerMock.eventEmitter.fireSegmentRequestFinished();

        expect(setPlaybackPositionSpy).toHaveBeenLastCalledWith(18);
        expect(setBufferPositionSpy).toHaveBeenLastCalledWith(18);
      });
    });
  });

  describe('pending seek when the source is unloaded', () => {
    // The DOM is mocked, so the seeking state cannot be read back from the CSS class and is tracked here instead.
    let isSeekingState: boolean;

    beforeEach(() => {
      isSeekingState = false;
      jest.spyOn(seekbar, 'setSeeking').mockImplementation(seeking => {
        isSeekingState = seeking;
      });
      jest.spyOn(seekbar, 'isSeeking').mockImplementation(() => isSeekingState);

      jest.spyOn(playerMock, 'getDuration').mockReturnValue(20);
      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    it('leaves the seeking state so playback positions of the next source are applied again', () => {
      playerMock.eventEmitter.fireSeekEvent();
      expect(isSeekingState).toBe(true);

      // The seek never finishes, so no Seeked event is fired before the source goes away.
      playerMock.eventEmitter.fireSourceUnloadedEvent();
      expect(isSeekingState).toBe(false);

      const setPlaybackPositionSpy = jest.spyOn(seekbar, 'setPlaybackPosition');
      playerMock.eventEmitter.fireSourceLoadedEvent();
      playerMock.eventEmitter.fireStallEndedEvent();

      expect(setPlaybackPositionSpy).toHaveBeenCalled();
    });
  });

  describe('group playback', () => {
    beforeEach(() => {
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(0);
      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    it('should suspend active group session on seeking', () => {
      const beginSuspensionSpy = jest.fn();
      (playerMock as any).groupPlayback = {
        hasJoined: () => true,
        beginSuspension: beginSuspensionSpy,
      };

      seekbar['onSeekEvent']();

      expect(seekbar['isUserSeeking']).toBe(true);
      expect(uiInstanceManagerMock.onSeek.dispatch).toHaveBeenCalled();
      expect(beginSuspensionSpy).toHaveBeenCalled();
    });
  });

  describe('buffer levels', () => {
    beforeEach(() => {
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(20);
      jest.spyOn(playerMock, 'getMaxTimeShift').mockReturnValue(-60);

      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    test.each`
      isLive
      ${true}
      ${false}
    `('should get updated accordingly when a request has finished and isLive=$isLive', ({ isLive }) => {
      const setBufferPositionSpy = jest.spyOn(seekbar, 'setBufferPosition');
      jest.spyOn(playerMock, 'isLive').mockReturnValue(isLive);
      jest.spyOn(playerMock, 'getCurrentTime').mockReturnValue(35);
      jest.spyOn(playerMock, 'getSeekableRange').mockReturnValue({ start: 30, end: 40 });

      playerMock.eventEmitter.fireSegmentRequestFinished();

      expect(setBufferPositionSpy).toHaveBeenCalledTimes(1);
      expect(setBufferPositionSpy).toHaveBeenCalledWith(isLive ? 100 : 25);
    });
  });

  describe('label positioning', () => {
    let uiBounds: DOMRect;
    let setPositionInBoundsSpy: jest.SpyInstance;

    beforeEach(() => {
      jest.spyOn(playerMock, 'getDuration').mockReturnValue(20);

      uiBounds = { left: 50, right: 1150 } as DOMRect;
      const uiElement = { getBoundingClientRect: () => uiBounds };
      (uiInstanceManagerMock.getUI() as any).getDomElement = () => ({ get: () => uiElement });

      const label = new SeekBarLabel();
      setPositionInBoundsSpy = jest.spyOn(label, 'setPositionInBounds').mockImplementation(() => {});
      seekbar = new SeekBar({ label });
      seekbar.configure(playerMock, uiInstanceManagerMock);
    });

    afterEach(() => {
      seekbar.release();
    });

    const previewAt = (offsetPx: number) => (seekbar as any).onSeekPreviewEvent(0.9, offsetPx, false);

    it('clamps the label to the current UI bounds after the window was resized', () => {
      previewAt(990);
      expect(setPositionInBoundsSpy).toHaveBeenLastCalledWith(990, { left: 50, right: 1150 });

      // A centered player only moves when the window grows past its max width, which fires no PlayerResized event
      uiBounds = { left: 400, right: 1500 } as DOMRect;
      window.dispatchEvent(new Event('resize'));
      previewAt(990);

      expect(setPositionInBoundsSpy).toHaveBeenLastCalledWith(990, { left: 400, right: 1500 });
    });

    it('reuses the cached UI bounds while the window is not resized', () => {
      previewAt(990);
      uiBounds = { left: 400, right: 1500 } as DOMRect;
      previewAt(990);

      expect(setPositionInBoundsSpy).toHaveBeenLastCalledWith(990, { left: 50, right: 1150 });
    });

    it('stops listening to window resizes when released', () => {
      previewAt(990);
      seekbar.release();

      uiBounds = { left: 400, right: 1500 } as DOMRect;
      window.dispatchEvent(new Event('resize'));
      previewAt(990);

      expect(setPositionInBoundsSpy).toHaveBeenLastCalledWith(990, { left: 50, right: 1150 });
    });
  });
});
