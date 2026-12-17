/**
 * Capture listeners on the window, added when this module is first evaluated, that hand each input
 * event to a recorder. The window runs its capture listeners in the order they were added, so a
 * page that records imports this module before anything of path.ux or of the app: the recorder
 * then reads the state before an input ahead of every listener that could act on it, the screen's
 * key handlers and the menu wrangler's included. With no recorder set, each event costs one test
 * of an unset variable. Imports nothing, and is not re-exported by any barrel: a page imports it
 * as `path.ux/uxadapter/input_tap`, its own entry, since the adapter's entry loads path.ux first.
 */

/** The events the recorder hears. */
export const TAPPED_EVENTS = [
  "keydown",
  "keyup",
  "click",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "wheel",
] as const;

let tap: ((e: Event) => void) | undefined;

/** Hands every tapped event to `listener`; undefined stops it. */
export function setInputTap(listener: ((e: Event) => void) | undefined): void {
  tap = listener;
}

if (typeof window !== "undefined") {
  for (const type of TAPPED_EVENTS) {
    window.addEventListener(type, (e) => tap?.(e), { capture: true, passive: true });
  }
}
