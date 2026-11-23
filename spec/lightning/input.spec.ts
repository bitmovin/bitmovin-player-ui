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
    visibility.setHeld(true);
    jest.advanceTimersByTime(10000);
    expect(target.hide).not.toHaveBeenCalled();

    visibility.setHeld(false);
    jest.advanceTimersByTime(5000);
    expect(target.hide).toHaveBeenCalledTimes(1);
  });

  it('hides on Back while playing and passes Back through when hidden', () => {
    visibility.update(vodState());

    expect(visibility.handleInput(Action.BACK)).toBe(true);
    expect(target.hide).toHaveBeenCalledTimes(1);
    expect(visibility.handleInput(Action.BACK)).toBe(false);
  });
});
