import { Action, Direction } from '../../src/ts/spatialnavigation/types';
import { FocusManager } from '../../src/ts/lightning/input/FocusManager';
import { LFocusable } from '../../src/ts/lightning/input/LFocusable';
import { SeekPreview } from '../../src/ts/lightning/input/SeekPreview';
import { VisibilityController } from '../../src/ts/lightning/input/VisibilityController';
import { initialPlayerViewState, PlayerViewState } from '../../src/ts/lightning/state/PlayerViewState';

function vodState(overrides: Partial<PlayerViewState> = {}): PlayerViewState {
  return { ...initialPlayerViewState, playback: 'playing', duration: 1000, currentTime: 500, ...overrides };
}

describe('SeekPreview', () => {
  let onCommit: jest.Mock;
  let preview: SeekPreview;

  beforeEach(() => {
    jest.useFakeTimers();
    onCommit = jest.fn();
    preview = new SeekPreview(onCommit, 600);
  });

  afterEach(() => {
    preview.release();
    jest.useRealTimers();
  });

  it('moves only the preview while stepping and commits one seek after the idle delay', () => {
    const state = vodState();

    preview.step(1, state);
    preview.step(1, state);
    preview.step(1, state);
    jest.advanceTimersByTime(599);

    expect(onCommit).not.toHaveBeenCalled();
    expect(preview.fraction).toBeCloseTo(0.53);

    jest.advanceTimersByTime(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(expect.closeTo(0.53, 5));
  });

  it('accelerates when stepping repeatedly', () => {
    const state = vodState();
    for (let i = 0; i < 6; i++) {
      preview.step(1, state);
    }

    // Five 10 s steps, then one 20 s step
    expect(preview.fraction).toBeCloseTo(0.57);
  });

  it('keeps showing the committed position until the player catches up', () => {
    preview.step(-1, vodState());
    preview.commit();

    preview.reconcile(vodState());
    expect(preview.fraction).toBeCloseTo(0.49);

    preview.reconcile(vodState({ currentTime: 490 }));
    expect(preview.fraction).toBeNull();
  });

  it('steps through the timeshift window on live streams', () => {
    const live = vodState({ isLive: true, duration: 0, timeShiftAvailable: true, maxTimeShift: -100, timeShift: 0 });

    preview.step(-1, live);

    expect(preview.fraction).toBeCloseTo(0.95);
  });

  it('ignores steps when the stream is not seekable', () => {
    const live = vodState({ isLive: true, duration: 0, timeShiftAvailable: false });

    expect(preview.step(-1, live)).toBe(false);
    expect(preview.fraction).toBeNull();
  });

  it('follows a drag without seeking until the drag is committed', () => {
    const state = vodState();

    preview.drag(0.2, state);
    preview.drag(1.5, state);
    jest.advanceTimersByTime(5000);
    expect(onCommit).not.toHaveBeenCalled();
    expect(preview.fraction).toBe(1);

    preview.drag(0.75, state);
    preview.commit();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(0.75);
  });

  it('ignores drags when the stream is not seekable', () => {
    expect(preview.drag(0.5, vodState({ duration: 0 }))).toBe(false);
    expect(preview.fraction).toBeNull();
  });

  describe('tapping a key', () => {
    it('steps once the key is released', () => {
      const state = vodState();

      preview.press(1, state);
      expect(preview.fraction).toBeNull();
      preview.endPress(state);

      expect(preview.fraction).toBeCloseTo(0.51);
      expect(onCommit).not.toHaveBeenCalled();
      jest.advanceTimersByTime(600);
      expect(onCommit).toHaveBeenCalledTimes(1);
    });

    it('does not commit earlier taps while the next key is down', () => {
      const state = vodState();
      preview.press(1, state);
      preview.endPress(state);

      preview.press(1, state);
      jest.advanceTimersByTime(650);

      expect(onCommit).not.toHaveBeenCalled();
    });

    it('steps on its own when the key is never released', () => {
      preview.press(-1, vodState());

      jest.advanceTimersByTime(699);
      expect(preview.fraction).toBeNull();
      jest.advanceTimersByTime(1);

      expect(preview.fraction).toBeCloseTo(0.49);
    });

    it('ignores presses when the stream is not seekable', () => {
      const live = vodState({ isLive: true, duration: 0, timeShiftAvailable: false });

      expect(preview.press(1, live)).toBe(false);
    });
  });

  describe('holding a key', () => {
    it('moves the preview over time without seeking and commits once on release', () => {
      const onChange = jest.fn();
      preview.release();
      preview = new SeekPreview(onCommit, 600, onChange);
      const state = vodState();

      preview.hold(1, state);
      jest.advanceTimersByTime(400);
      const afterFirstInterval = preview.fraction;
      preview.hold(1, state);
      jest.advanceTimersByTime(400);

      expect(afterFirstInterval).toBeGreaterThan(0.5);
      expect(preview.fraction).toBeGreaterThan(afterFirstInterval);
      expect(onChange).toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();

      expect(preview.endScrub()).toBe(true);
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onCommit).toHaveBeenCalledWith(preview.fraction);
      expect(preview.isScrubbing).toBe(false);
    });

    it('speeds up the longer the key is held, up to a share of the duration per second', () => {
      const state = vodState({ duration: 10000, currentTime: 0 });

      preview.hold(1, state);
      jest.advanceTimersByTime(200);
      const firstSecondsMoved = preview.fraction * 10000;
      // The cap of 1000 s per second is reached after about five seconds
      for (let i = 0; i < 15; i++) {
        preview.hold(1, state);
        jest.advanceTimersByTime(400);
      }
      const before = preview.fraction;
      preview.hold(1, state);
      jest.advanceTimersByTime(400);

      // About 30 s per second at first, then capped at 10% of the duration per second
      expect(firstSecondsMoved).toBeGreaterThan(4);
      expect(firstSecondsMoved).toBeLessThan(10);
      expect(preview.fraction - before).toBeCloseTo(0.04, 2);
    });

    it('stops at the ends of the seekable range', () => {
      const state = vodState({ currentTime: 995 });

      preview.hold(1, state);
      for (let i = 0; i < 5; i++) {
        jest.advanceTimersByTime(400);
        preview.hold(1, state);
      }

      expect(preview.fraction).toBe(1);
    });

    it('commits on its own when neither a release nor another repeat arrives', () => {
      preview.hold(-1, vodState());

      jest.advanceTimersByTime(999);
      expect(onCommit).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);

      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(preview.fraction).toBeLessThan(0.5);
    });

    it('continues from a tap preview and does not commit it in between', () => {
      const state = vodState();
      preview.step(1, state);
      preview.hold(1, state);
      jest.advanceTimersByTime(450);
      preview.hold(1, state);
      jest.advanceTimersByTime(450);

      expect(onCommit).not.toHaveBeenCalled();
      expect(preview.fraction).toBeGreaterThan(0.51);
    });

    it('does not step when a press turns into a hold', () => {
      const state = vodState();

      preview.press(1, state);
      expect(preview.fraction).toBeNull();
      preview.hold(1, state);
      jest.advanceTimersByTime(40);

      // One scrub tick at 30 s per second, without the 10 s step of a tap
      expect(preview.fraction * 1000).toBeGreaterThan(500);
      expect(preview.fraction * 1000).toBeLessThan(505);
    });

    it('ignores holds when the stream is not seekable', () => {
      const live = vodState({ isLive: true, duration: 0, timeShiftAvailable: false });

      expect(preview.hold(-1, live)).toBe(false);
      expect(preview.isScrubbing).toBe(false);
    });
  });
});

describe('FocusManager', () => {
  type TestFocusable = LFocusable & { focused: boolean; handleSelect: jest.Mock; handleDirection: jest.Mock };

  function focusable(consumesHorizontal = false): TestFocusable {
    const item: TestFocusable = {
      focused: false,
      onFocus: jest.fn(() => {
        item.focused = true;
      }),
      onBlur: jest.fn(() => {
        item.focused = false;
      }),
      handleSelect: jest.fn(() => true),
      handleDirection: jest.fn(
        (direction: Direction) => consumesHorizontal && (direction === Direction.LEFT || direction === Direction.RIGHT),
      ),
    };
    return item;
  }

  let manager: FocusManager;

  afterEach(() => manager.release());

  it('shows focus on the initial component with the first key press, without moving it', () => {
    const play = focusable();
    const next = focusable();
    manager = new FocusManager([[play, next]], play);

    expect(play.focused).toBe(false);
    expect(manager.handleInput(Direction.RIGHT)).toBe(true);
    expect(play.focused).toBe(true);
    expect(next.focused).toBe(false);
  });

  it('moves between rows', () => {
    const seekBar = focusable(true);
    const play = focusable();
    const next = focusable();
    manager = new FocusManager([[seekBar], [play, next]], play);
    manager.handleInput(Direction.RIGHT);

    manager.handleInput(Direction.RIGHT);
    expect(next.focused).toBe(true);
    manager.handleInput(Direction.UP);
    expect(seekBar.focused).toBe(true);
    expect(next.focused).toBe(false);
  });

  it('lets the focused component consume directions', () => {
    const seekBar = focusable(true);
    const play = focusable();
    manager = new FocusManager([[seekBar], [play]], seekBar);
    manager.handleInput(Direction.LEFT);

    expect(manager.handleInput(Direction.LEFT)).toBe(true);
    expect(seekBar.handleDirection).toHaveBeenCalledWith(Direction.LEFT, false);
    expect(seekBar.focused).toBe(true);
  });

  it('skips components that are not focusable', () => {
    const play = focusable();
    const hidden = focusable();
    const settings = focusable();
    hidden.isFocusable = () => false;
    manager = new FocusManager([[play, hidden, settings]], play);
    manager.handleInput(Direction.RIGHT);

    manager.handleInput(Direction.RIGHT);

    expect(settings.focused).toBe(true);
    expect(hidden.onFocus).not.toHaveBeenCalled();
  });

  it('keeps focus inside a pushed scope and restores it when the scope is popped', () => {
    const settings = focusable();
    const panelFirst = focusable();
    const panelSecond = focusable();
    manager = new FocusManager([[settings]], settings);
    manager.handleInput(Direction.RIGHT);

    manager.pushScope([[panelFirst], [panelSecond]], panelSecond);
    expect(panelSecond.focused).toBe(true);
    expect(settings.focused).toBe(false);
    expect(manager.handleInput(Direction.DOWN)).toBe(false);

    manager.popScope();
    expect(settings.focused).toBe(true);
    expect(panelSecond.focused).toBe(false);
  });

  it('replaces a pushed scope without blurring the previous, already released entries', () => {
    const settings = focusable();
    const oldEntry = focusable();
    const newEntry = focusable();
    manager = new FocusManager([[settings]], settings);
    manager.handleInput(Direction.RIGHT);
    manager.pushScope([[oldEntry]], oldEntry);

    manager.replaceScope([[newEntry]], newEntry);

    expect(oldEntry.onBlur).not.toHaveBeenCalled();
    expect(newEntry.focused).toBe(true);
    manager.popScope();
    expect(settings.focused).toBe(true);
  });

  it('moves focus off a component that stopped being focusable', () => {
    const play = focusable();
    const volume = focusable();
    const fullscreen = focusable();
    manager = new FocusManager([[play, volume, fullscreen]], fullscreen);
    manager.handleInput(Direction.RIGHT);
    let fullscreenAvailable = true;
    fullscreen.isFocusable = () => fullscreenAvailable;

    manager.revalidateFocus();
    expect(fullscreen.focused).toBe(true);

    fullscreenAvailable = false;
    manager.revalidateFocus();

    expect(fullscreen.focused).toBe(false);
    expect(volume.focused).toBe(true);
  });

  it('keeps focus hidden in a scope pushed while pointer input hid it', () => {
    const settings = focusable();
    const panelItem = focusable();
    manager = new FocusManager([[settings]], settings);
    manager.handleInput(Direction.RIGHT);

    manager.hideFocus();
    expect(settings.focused).toBe(false);
    manager.pushScope([[panelItem]], panelItem);
    expect(panelItem.focused).toBe(false);

    // The next key press shows the focus inside the panel without moving it
    expect(manager.handleInput(Direction.DOWN)).toBe(true);
    expect(panelItem.focused).toBe(true);
  });

  it('lets the focused component handle Back before interceptors', () => {
    const panelItem = focusable();
    panelItem.handleBack = jest.fn(() => true);
    const interceptor = jest.fn(() => true);
    manager = new FocusManager([[panelItem]]);
    manager.handleInput(Direction.RIGHT);
    manager.addInterceptor(interceptor);

    expect(manager.handleInput(Action.BACK)).toBe(true);
    expect(panelItem.handleBack).toHaveBeenCalled();
    expect(interceptor).not.toHaveBeenCalled();
  });

  it('forwards Select to the focused component', () => {
    const play = focusable();
    manager = new FocusManager([[play]]);

    manager.handleInput(Action.SELECT);

    expect(play.handleSelect).toHaveBeenCalled();
  });

  it('skips focus handling when an interceptor consumes the input', () => {
    const play = focusable();
    manager = new FocusManager([[play]]);
    manager.addInterceptor(() => true);

    manager.handleInput(Action.SELECT);

    expect(play.handleSelect).not.toHaveBeenCalled();
  });

  it('maps keyboard events through the platform key map and releases the listener', () => {
    const play = focusable();
    manager = new FocusManager([[play]]);

    document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13 } as KeyboardEventInit));
    manager.release();
    document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13 } as KeyboardEventInit));

    expect(play.handleSelect).toHaveBeenCalledTimes(1);
  });

  it('marks held keys as repeats and forwards direction releases', () => {
    const seekBar = focusable(true);
    seekBar.handleDirectionEnd = jest.fn();
    manager = new FocusManager([[seekBar]]);
    manager.handleInput(Direction.RIGHT);
    seekBar.handleDirection.mockClear();
    const right = { keyCode: 39 } as KeyboardEventInit;

    document.dispatchEvent(new KeyboardEvent('keydown', right));
    document.dispatchEvent(new KeyboardEvent('keydown', right));
    document.dispatchEvent(new KeyboardEvent('keyup', right));
    document.dispatchEvent(new KeyboardEvent('keydown', right));

    expect(seekBar.handleDirection.mock.calls.map(call => call[1])).toEqual([false, true, false]);
    expect(seekBar.handleDirectionEnd).toHaveBeenCalledWith(Direction.RIGHT);
  });

  it('releases held keys when the page loses focus', () => {
    const seekBar = focusable(true);
    seekBar.handleDirectionEnd = jest.fn();
    manager = new FocusManager([[seekBar]]);

    document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 37 } as KeyboardEventInit));
    window.dispatchEvent(new Event('blur'));

    expect(seekBar.handleDirectionEnd).toHaveBeenCalledWith(Direction.LEFT);
  });
});

describe('VisibilityController', () => {
  let target: { show: jest.Mock; hide: jest.Mock };
  let visibility: VisibilityController;

  beforeEach(() => {
    jest.useFakeTimers();
    target = { show: jest.fn(), hide: jest.fn() };
    visibility = new VisibilityController(target, 5000);
  });

  afterEach(() => {
    visibility.release();
    jest.useRealTimers();
  });

  it('hides after the delay while playing and stays visible while paused', () => {
    visibility.update(vodState({ playback: 'paused' }));
    jest.advanceTimersByTime(10000);
    expect(target.hide).not.toHaveBeenCalled();

    visibility.update(vodState());
    jest.advanceTimersByTime(5000);
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('consumes the first key press on hidden controls to reveal them', () => {
    visibility.update(vodState());
    jest.advanceTimersByTime(5000);

    expect(visibility.handleInput(Action.SELECT)).toBe(true);
    expect(target.show).toHaveBeenCalledTimes(1);
    expect(visibility.handleInput(Action.SELECT)).toBe(false);
  });

  it('postpones hiding on input', () => {
    visibility.update(vodState());
    jest.advanceTimersByTime(4000);
    visibility.handleInput(Direction.LEFT);
    jest.advanceTimersByTime(4000);

    expect(target.hide).not.toHaveBeenCalled();
  });

  it('does not auto-hide while held, and resumes after release', () => {
    visibility.update(vodState());
    visibility.setHeld('panel', true);
    jest.advanceTimersByTime(10000);
    expect(target.hide).not.toHaveBeenCalled();

    visibility.setHeld('panel', false);
    jest.advanceTimersByTime(5000);
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('keeps the controls while any reason holds them', () => {
    visibility.update(vodState());
    visibility.setHeld('panel', true);
    visibility.setHeld('pointer', true);
    visibility.setHeld('panel', false);
    jest.advanceTimersByTime(10000);
    expect(target.hide).not.toHaveBeenCalled();

    visibility.setHeld('pointer', false);
    jest.advanceTimersByTime(5000);
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('reveals hidden controls on pointer activity and restarts the delay', () => {
    visibility.update(vodState());
    jest.advanceTimersByTime(5000);

    expect(visibility.reveal()).toBe(true);
    expect(target.show).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(4000);
    expect(visibility.reveal()).toBe(false);
    jest.advanceTimersByTime(4000);
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('hides right away on request only while playing', () => {
    visibility.update(vodState({ playback: 'paused' }));
    visibility.hideIfPlaying();
    expect(target.hide).not.toHaveBeenCalled();

    visibility.update(vodState());
    visibility.hideIfPlaying();
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('hides on Back while playing and passes Back through when hidden', () => {
    visibility.update(vodState());

    expect(visibility.handleInput(Action.BACK)).toBe(true);
    expect(target.hide).toHaveBeenCalledTimes(1);
    expect(visibility.handleInput(Action.BACK)).toBe(false);
  });
});
