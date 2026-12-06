import type { KeyMap } from "../path-controller/util/simple_events";

/**
 * A debug hook that tells a recorder what the screen did with each key press. Unset, the screen
 * tests one variable per key and records nothing. Not re-exported by the `pathux` barrel.
 */

/** What the screen did with one key press. */
export type KeyDispatch =
  /** A focused text input, or a draggable element under the pointer, kept the key from the keymaps. */
  | { readonly kind: "text" }
  /** A modal handler held the keys, so the screen did not dispatch it. */
  | { readonly kind: "modal" }
  /** A keymap took it: an area's, given with the area, or the screen's own. */
  | { readonly kind: "keymap"; readonly keymap: KeyMap; readonly area?: Element }
  /**
   * No keymap took it, and the active area's own `on_keydown` was called. `prevented` says whether
   * the handler called `preventDefault`, the one sign it gives of having used the key.
   */
  | { readonly kind: "handler"; readonly area: Element; readonly prevented: boolean }
  /** Nothing took it. */
  | { readonly kind: "none" };

let probe: ((dispatch: KeyDispatch) => void) | undefined;

/** Hears what the screen does with each key press; undefined stops it. */
export function setKeyDispatchProbe(listener: ((dispatch: KeyDispatch) => void) | undefined) {
  probe = listener;
}

/** The probe, read by the screen before it records anything. */
export function keyDispatchProbe(): ((dispatch: KeyDispatch) => void) | undefined {
  return probe;
}
