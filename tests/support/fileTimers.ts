import { afterAll } from "vitest";

/**
 * Clears the timers that this test file leaves pending once its last test has ended, as closing a
 * page does. Without it they can fire after vitest has removed the window. Call it at the top of
 * a file whose widgets start timers that no test waits for, such as a button's 100 ms press.
 */
export function clearTimersAfterFile() {
  const pending = new Set<number>();
  const { setTimeout: realTimeout, setInterval: realInterval } = window;

  function tracked<F extends (...args: never[]) => unknown>(real: F): F {
    return ((...args: Parameters<F>) => {
      const id = real(...args) as number;
      pending.add(id);
      return id;
    }) as unknown as F;
  }
  window.setTimeout = tracked(realTimeout);
  window.setInterval = tracked(realInterval);

  afterAll(() => {
    window.setTimeout = realTimeout;
    window.setInterval = realInterval;
    // clearTimeout stops an interval as well
    pending.forEach((id) => clearTimeout(id));
  });
}
