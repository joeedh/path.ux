import type { KeyMap } from "../../path-controller/util/simple_events";
import { haveModal, keymap } from "../../path-controller/util/simple_events";
import * as util from "../../path-controller/util/util";
import { checkForTextBox } from "../../widgets/ui_textbox";
import type { Screen } from "../FrameManager";
import { keyDispatchProbe, type KeyDispatch } from "../key_probe";
import type { AreaAny } from "../ScreenArea";

type AnyScreen = Screen<any, any>;

/** Whether a hotkey's action runs the tool at `toolpath`, with or without arguments. */
function runsTool(action: string, toolpath: string) {
  const path = toolpath.trim();
  const written = action.trim();
  return written.startsWith(path) && !/^[\w.$]/.test(written.slice(path.length));
}

/** A key's identity across its press and release; `key` can change between them, `code` cannot. */
function keyId(e: KeyboardEvent) {
  return e.code || e.key;
}

export function getHotKey(screen: AnyScreen, toolpath: string) {
  const test = (keymap: KeyMap) => {
    for (const hk of keymap) {
      if (typeof hk.action != "string") continue;

      if (runsTool(hk.action, toolpath)) {
        return hk;
      }
    }
  };

  let ret = test(screen.keymap);
  if (ret) return ret;

  for (const keymap of screen.sareas.active?.area?.getKeyMaps() ?? []) {
    ret = test(keymap);

    if (ret) return ret;
  }

  if (ret === undefined) {
    //just to be safe, check all areas in case the
    //context is confused as to which area is currently "active"

    for (const sarea of screen.sareas) {
      const area = sarea.area;
      if (!area) continue;

      for (const keymap of area.getKeyMaps()) {
        ret = test(keymap);

        if (ret) {
          return ret;
        }
      }
    }
  }

  return undefined;
}

/** Offers a key press to the keymaps, and returns whether one took it. */
export function execKeyMap(screen: AnyScreen, e: KeyboardEvent) {
  let handled = false;
  let taken: KeyDispatch | undefined;

  if (window.DEBUG?.keymap) {
    console.warn("execKeyMap called", e.keyCode, document.activeElement?.tagName);
  }

  const tryArea = (area: AreaAny) => {
    area.push_ctx_active();
    try {
      for (const keymap of area.getKeyMaps()) {
        if (keymap?.handle(area.ctx, e)) {
          handled = true;
          taken = { kind: "keymap", keymap, area };
          break;
        }
      }
    } finally {
      area.pop_ctx_active();
    }
  };

  if (screen.sareas.active?.area) {
    tryArea(screen.sareas.active.area);
  }

  if (!handled && screen.keymap.handle(screen.ctx, e)) {
    handled = true;
    taken = { kind: "keymap", keymap: screen.keymap };
  }

  if (!handled && screen.testAllKeyMaps) {
    for (const sarea of screen.sareas) {
      if (handled) {
        break;
      }

      if (sarea.area) {
        tryArea(sarea.area);
      }
    }
  }

  if (taken !== undefined) {
    keyDispatchProbe()?.(taken);
  }
  return handled;
}

export function on_keydown(screen: AnyScreen, e: KeyboardEvent) {
  const probe = keyDispatchProbe();
  if (checkForTextBox(screen, screen.mpos[0], screen.mpos[1])) {
    console.log("textbox detected");
    probe?.({ kind: "text" });
    return;
  }

  if (!haveModal() && screen.execKeyMap(e)) {
    e.preventDefault();
    return;
  }

  const active = screen.sareas.active;
  if (!haveModal() && active?.on_keydown) {
    screen.keysDown.set(keyId(e), active);
    if (probe === undefined) {
      return active.on_keydown(e);
    }
    const was = e.defaultPrevented;
    const result = active.on_keydown(e);
    probe({
      kind     : "handler",
      area     : active.area ?? active,
      prevented: !was && e.defaultPrevented,
    });
    return result;
  }
  probe?.(haveModal() ? { kind: "modal" } : { kind: "none" });
}

export function on_keyup(screen: AnyScreen, e: KeyboardEvent) {
  const id = keyId(e);
  const sarea = screen.keysDown.get(id);
  if (sarea === undefined) {
    return;
  }

  screen.keysDown.delete(id);
  return sarea.on_keyup?.(e);
}

let _events_started = false;
let get_screen_cb: () => Screen;
/** Removes the key listeners from the window they were added to. */
let removeKeyListeners: (() => void) | undefined;
let keyboardDom: Window | undefined;

const start_cbs = [] as (() => void)[];
const stop_cbs = [] as (() => void)[];

let key_event_opts: AddEventListenerOptions | undefined;

export function startEvents(getScreenFunc: () => Screen | undefined) {
  get_screen_cb = getScreenFunc as unknown as typeof get_screen_cb;

  if (_events_started) {
    return;
  }

  _events_started = true;

  const on_keydown = (e: KeyboardEvent) => {
    /* Prevent browser from unfocuing the page with the alt key.
     * Happens during touch/pen event handing in Chrome (Oct2023).
     */
    if (e.keyCode === keymap["Alt"]) {
      e.preventDefault();
    }

    const screen = get_screen_cb();

    return screen.on_keydown(e);
  };

  const on_keyup = (e: KeyboardEvent) => get_screen_cb()?.on_keyup(e);

  const dom = keyboardDom ?? window;
  const opts = key_event_opts;
  dom.addEventListener("keydown", on_keydown, opts);
  dom.addEventListener("keyup", on_keyup, opts);
  removeKeyListeners = () => {
    dom.removeEventListener("keydown", on_keydown, opts);
    dom.removeEventListener("keyup", on_keyup, opts);
  };

  for (const cb of start_cbs) {
    cb();
  }
}

export function stopEvents() {
  removeKeyListeners?.();
  removeKeyListeners = undefined;
  _events_started = false;

  for (const cb of stop_cbs) {
    try {
      cb();
    } catch (error) {
      util.print_stack(error as Error);
    }
  }

  return get_screen_cb;
}

/** Listens for keys on `dom` in place of this window, now or once the events start. */
export function setKeyboardDom(dom: Window) {
  const started = _events_started;
  if (started) {
    stopEvents();
  }
  keyboardDom = dom;

  if (started) {
    startEvents(get_screen_cb);
  }
}

/** Sets options passed to addEventListener() for on_keydown hotkey handler */
export function setKeyboardOpts(opts: AddEventListenerOptions) {
  key_event_opts = opts;
}

export function _onEventsStart(cb: () => void) {
  start_cbs.push(cb);
}

export function _onEventsStop(cb: () => void) {
  stop_cbs.push(cb);
}
