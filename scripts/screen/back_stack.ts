/**
 * The back stack: what is open over the page and closes on the browser's Back, which is the Back
 * button or gesture on Android. An app turns it on with `cconst.backCloses`.
 *
 * Each open thing has one entry in the page's history, so a Back with something open never leaves
 * the page. The number of entries below the current one is kept in `history.state`, beside
 * whatever the app stores there. The history is brought in step after the current task, so
 * closing one popup to open another leaves it alone.
 */
import cconst from "../config/const";

type Entry = { close: () => void };

// the key in history.state that holds how many of the stack's entries the page is above
const DEPTH = "pathuxBack";

const entries: Entry[] = [];
let listening = false;
let syncing = false;
// a history.go of the stack's own is on its way, and its popstate closes nothing
let leaving = false;

const depth = () => {
  const state = history.state as Record<string, unknown> | null;
  const n = state?.[DEPTH];
  return typeof n === "number" ? n : 0;
};

function sync() {
  syncing = false;
  if (leaving) {
    return;
  }
  let at = depth();
  if (at > entries.length) {
    leaving = true;
    history.go(entries.length - at);
    return;
  }
  while (at < entries.length) {
    at++;
    history.pushState({ ...(history.state as object | null), [DEPTH]: at }, "");
  }
}

function syncSoon() {
  if (!syncing) {
    syncing = true;
    queueMicrotask(sync);
  }
}

function onPopState() {
  if (leaving) {
    leaving = false;
  } else {
    // a long press on Back may pass several entries at once
    for (let at = depth(); entries.length > at;) {
      entries.pop()!.close();
    }
  }
  syncSoon();
}

/**
 * Registers something that has just opened. Back calls `close` once everything opened later has
 * closed. Returns a function to call when it closes another way, which is safe to call twice.
 * Does nothing while `cconst.backCloses` is off.
 */
export function pushBackEntry(close: () => void): () => void {
  if (!cconst.backCloses) {
    return () => {};
  }
  if (!listening) {
    listening = true;
    window.addEventListener("popstate", onPopState);
  }
  const entry = { close };
  entries.push(entry);
  syncSoon();
  return () => {
    const i = entries.indexOf(entry);
    if (i >= 0) {
      entries.splice(i, 1);
      syncSoon();
    }
  };
}
