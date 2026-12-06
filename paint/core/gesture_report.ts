// the hook through which the canvas and the gesture ops tell a listener which row of a gesture
// machine they took; it knows nothing of what listens

/** The facts a canvas computed for one pointer or key event, by fact name. */
export type GestureFacts = Readonly<Record<string, string | boolean>>;

/** One row a gesture machine took, or an input it held because no row matched. */
export interface GestureReport {
  /** The machine's id, which is its table's. */
  readonly machine: string;
  /** The area id of the canvas the machine runs on. */
  readonly instance: number;
  /** The state the machine was in. */
  readonly from: string;
  /** The event, such as `press`, `move` or `key:Escape`. */
  readonly on: string;
  /** The row's name, or undefined when no row matched and the input was held. */
  readonly row: string | undefined;
  /** The row's place in its table, or -1 when the input was held. */
  readonly index: number;
  /** The state the machine went to. */
  readonly to: string;
  readonly facts: GestureFacts;
}

/**
 * The one listener, or undefined. A caller tests it before building a report, so that with no
 * listener a report costs that test alone.
 */
export let gestureListener: ((report: GestureReport) => void) | undefined;

/** Sets the one listener, or clears it with undefined. */
export function setGestureListener(next: ((report: GestureReport) => void) | undefined) {
  gestureListener = next;
}
