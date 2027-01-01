import * as util from "../../path-controller/util/util";

interface TimeoutQueueItem {
  cb: () => void;
  timeout: number;
  time: number;
}

const setTimeoutQueue = new Set<TimeoutQueueItem>();
let haveTimeout = false;

function timeout_cb(): void {
  // a test runner can remove the window while this timer is pending; a page always has one
  if (typeof window === "undefined") {
    haveTimeout = false;
    return;
  }

  if (setTimeoutQueue.size === 0) {
    haveTimeout = false;
    return;
  }

  for (const item of new Set(setTimeoutQueue)) {
    const { cb, timeout, time } = item;
    if (util.time_ms() - time < timeout) {
      continue;
    }

    setTimeoutQueue.delete(item);

    try {
      cb();
    } catch (error) {
      console.error((error as Error).stack);
    }
  }

  window.setTimeout(timeout_cb, 0);
}

/** Runs `cb` after `timeout` ms. Short waits share one timer, since widgets start many at once. */
export function internalSetTimeout(cb: () => void, timeout = 0): void {
  if (timeout !== undefined && timeout > 100) {
    //call directly
    window.setTimeout(cb, timeout);
    return;
  }

  setTimeoutQueue.add({
    cb,
    timeout,
    time: util.time_ms(),
  });

  if (!haveTimeout) {
    haveTimeout = true;
    window.setTimeout(timeout_cb, 0);
  }
}

window.setTimeoutQueue = setTimeoutQueue as unknown as typeof window.setTimeoutQueue;
