/**
 * Built-ins the Lightning renderer uses that TV browsers older than the renderer's own target lack, such as webOS 2018
 * and 2019 (Chromium 53). Like the HTML UI's polyfills, this relies on the player bundle for `Object.values` and
 * `Promise`, because a UI is only constructed around an existing player.
 *
 * main.ts imports this module first, so the polyfills are installed before any renderer code runs.
 */

// https://developer.mozilla.org/en-US/docs/Web/API/Window/queueMicrotask (Chromium 71)
if (typeof window.queueMicrotask !== 'function') {
  Object.defineProperty(window, 'queueMicrotask', {
    value: (callback: () => void) => {
      Promise.resolve()
        .then(callback)
        .catch(error =>
          setTimeout(() => {
            throw error;
          }),
        );
    },
    configurable: true,
    writable: true,
    enumerable: false,
  });
}
