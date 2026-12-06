import { INode } from '@lightningjs/renderer';
import { PointerCallbacks, PointerManager } from '../../src/ts/lightning/input/PointerManager';
import { LPointerTarget } from '../../src/ts/lightning/input/LPointerTarget';

// The manager uses pointer events where the browser has them and mouse events otherwise
const usesPointerEvents = typeof window.PointerEvent === 'function';
const EVENT_NAMES = usesPointerEvents
  ? { down: 'pointerdown', move: 'pointermove', up: 'pointerup', leave: 'pointerleave' }
  : { down: 'mousedown', move: 'mousemove', up: 'mouseup', leave: 'mouseleave' };

interface FakeNode {
  absX: number;
  absY: number;
  w: number;
  h: number;
  alpha: number;
  parent: FakeNode | null;
}

function node(absX: number, absY: number, w: number, h: number, parent: FakeNode | null = null): FakeNode {
  return { absX, absY, w, h, alpha: 1, parent };
}

type TestTarget = LPointerTarget & {
  onPointerHover: jest.Mock;
  onPointerMove: jest.Mock;
  onPointerDown: jest.Mock;
  onPointerUp: jest.Mock;
  onClick: jest.Mock;
  onWheel: jest.Mock;
};

function target(root: FakeNode, drags = false): TestTarget {
  return {
    root: root as unknown as INode,
    onPointerHover: jest.fn(),
    onPointerMove: jest.fn(),
    onPointerDown: jest.fn(() => drags),
    onPointerUp: jest.fn(),
    onClick: jest.fn(),
    onWheel: jest.fn(() => true),
  };
}

describe('PointerManager', () => {
  let element: HTMLElement;
  let callbacks: { [K in keyof PointerCallbacks]: jest.Mock };
  let manager: PointerManager;

  function fire(on: EventTarget, type: keyof typeof EVENT_NAMES, x: number, y: number): void {
    // The stage is mapped 1:1 to page coordinates in these tests
    on.dispatchEvent(new MouseEvent(EVENT_NAMES[type], { clientX: x, clientY: y, button: 0, bubbles: true }));
  }

  beforeEach(() => {
    element = document.createElement('div');
    document.body.appendChild(element);
    callbacks = { onActivity: jest.fn(() => false), onBackgroundClick: jest.fn(), onHoverChange: jest.fn() };
    manager = new PointerManager({ element, toStagePoint: (x, y) => ({ x, y }) }, callbacks);
  });

  afterEach(() => {
    manager.release();
    element.remove();
  });

  it('clicks the target under the pointer with coordinates relative to it', () => {
    const button = target(node(100, 200, 50, 50));
    manager.register(button);

    fire(element, 'down', 110, 230);
    fire(document, 'up', 120, 240);

    expect(button.onClick).toHaveBeenCalledWith(20, 40);
    expect(callbacks.onBackgroundClick).not.toHaveBeenCalled();
  });

  it('reports a click outside every target as a background click', () => {
    manager.register(target(node(100, 200, 50, 50)));

    fire(element, 'down', 10, 10);
    fire(document, 'up', 12, 12);

    expect(callbacks.onBackgroundClick).toHaveBeenCalledWith('mouse');
  });

  it('does not click when the press ends somewhere else', () => {
    const button = target(node(100, 200, 50, 50));
    manager.register(button);

    fire(element, 'down', 110, 230);
    fire(document, 'up', 10, 10);

    expect(button.onClick).not.toHaveBeenCalled();
    expect(callbacks.onBackgroundClick).not.toHaveBeenCalled();
  });

  it('sends every move of a drag to the dragged target, also outside it, and ends it without a click', () => {
    const seekBar = target(node(100, 500, 1000, 36), true);
    manager.register(seekBar);

    fire(element, 'down', 200, 510);
    fire(document, 'move', 1500, 900);
    fire(document, 'up', 1600, 900);

    expect(seekBar.onPointerDown).toHaveBeenCalledWith(100, 10);
    expect(seekBar.onPointerMove).toHaveBeenCalledWith(1400, 400);
    expect(seekBar.onPointerUp).toHaveBeenCalledWith(1500, 400);
    expect(seekBar.onClick).not.toHaveBeenCalled();
  });

  it('skips targets inside a node that is faded out', () => {
    const bar = node(0, 0, 1920, 200);
    const button = target(node(100, 100, 50, 50, bar));
    manager.register(button);
    bar.alpha = 0;

    fire(element, 'down', 110, 110);
    fire(document, 'up', 110, 110);

    expect(button.onClick).not.toHaveBeenCalled();
    expect(callbacks.onBackgroundClick).toHaveBeenCalled();
  });

  it('hits the target registered last where targets overlap', () => {
    const below = target(node(0, 0, 100, 100));
    const above = target(node(50, 50, 100, 100));
    manager.register(below);
    manager.register(above);

    expect(manager.hitTest(75, 75)?.target).toBe(above);
    expect(manager.hitTest(25, 25)?.target).toBe(below);
  });

  it('counts the hit padding around thin targets', () => {
    const seekBar: LPointerTarget = { ...target(node(0, 100, 1000, 10)), hitPadding: 8 };
    manager.register(seekBar);

    expect(manager.hitTest(500, 95)?.target).toBe(seekBar);
    expect(manager.hitTest(500, 115)?.target).toBe(seekBar);
    expect(manager.hitTest(500, 120)).toBeNull();
  });

  it('tracks the hovered target and reports when the mouse leaves all targets', () => {
    const first = target(node(0, 0, 100, 100));
    const second = target(node(200, 0, 100, 100));
    manager.register(first);
    manager.register(second);

    fire(element, 'move', 50, 50);
    expect(first.onPointerHover).toHaveBeenLastCalledWith(true);
    expect(first.onPointerMove).toHaveBeenCalledWith(50, 50);
    expect(callbacks.onHoverChange).toHaveBeenLastCalledWith(true);

    fire(element, 'move', 250, 50);
    expect(first.onPointerHover).toHaveBeenLastCalledWith(false);
    expect(second.onPointerHover).toHaveBeenLastCalledWith(true);

    fire(element, 'leave', 400, 50);
    expect(second.onPointerHover).toHaveBeenLastCalledWith(false);
    expect(callbacks.onHoverChange).toHaveBeenLastCalledWith(false);
  });

  it('ends the hover on request and when webOS hides the cursor', () => {
    const button = target(node(0, 0, 100, 100));
    manager.register(button);

    fire(element, 'move', 50, 50);
    manager.clearHover();
    expect(button.onPointerHover).toHaveBeenLastCalledWith(false);
    expect(callbacks.onHoverChange).toHaveBeenLastCalledWith(false);

    fire(element, 'move', 60, 50);
    expect(button.onPointerHover).toHaveBeenLastCalledWith(true);
    document.dispatchEvent(new CustomEvent('cursorStateChange', { detail: { visibility: false } }));
    expect(button.onPointerHover).toHaveBeenLastCalledWith(false);
  });

  it('ignores moves that report the position of the previous one', () => {
    fire(element, 'move', 50, 50);
    fire(element, 'move', 50, 50);

    expect(callbacks.onActivity).toHaveBeenCalledTimes(1);
  });

  it('drops a press that the activity callback swallows', () => {
    const button = target(node(0, 0, 100, 100));
    manager.register(button);
    callbacks.onActivity.mockReturnValueOnce(true);

    fire(element, 'down', 50, 50);
    fire(document, 'up', 50, 50);

    expect(button.onPointerDown).not.toHaveBeenCalled();
    expect(button.onClick).not.toHaveBeenCalled();
  });

  it('prevents page scrolling only when the target used the wheel', () => {
    const panel = target(node(0, 0, 100, 100));
    manager.register(panel);

    const used = new WheelEvent('wheel', { clientX: 50, clientY: 50, deltaY: 40, cancelable: true });
    element.dispatchEvent(used);
    const outside = new WheelEvent('wheel', { clientX: 500, clientY: 50, deltaY: 40, cancelable: true });
    element.dispatchEvent(outside);

    expect(panel.onWheel).toHaveBeenCalledWith(40);
    expect(used.defaultPrevented).toBe(true);
    expect(outside.defaultPrevented).toBe(false);
  });

  it('stops listening when released', () => {
    const button = target(node(0, 0, 100, 100));
    manager.register(button);
    manager.release();

    fire(element, 'down', 50, 50);
    fire(document, 'up', 50, 50);
    fire(element, 'move', 60, 60);

    expect(callbacks.onActivity).not.toHaveBeenCalled();
    expect(button.onClick).not.toHaveBeenCalled();
  });
});
