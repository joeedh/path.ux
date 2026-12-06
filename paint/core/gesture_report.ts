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
  /** Which run of the machine took the row: each press starts a run, and two may be open. */
  readonly run: number;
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
  /**
   * The event that caused the row. A press is reported once its op starts, which may be after
   * later events have arrived, so a listener attributes a report by this and not by arrival.
   */
  readonly cause?: Event;
}

type Listener = (report: GestureReport) => void;

const listeners: Listener[] = [];

/**
 * What hears a report, or undefined while nothing listens. A caller tests it before building a
 * report, so that with no listener a report costs that test alone.
 */
export let gestureListener: Listener | undefined;

function heard(report: GestureReport) {
  for (const listener of [...listeners]) {
    listener(report);
  }
}

/** Adds a listener, and returns what removes it. */
export function addGestureListener(listener: Listener): () => void {
  listeners.push(listener);
  gestureListener = heard;
  return () => {
    const at = listeners.indexOf(listener);
    if (at >= 0) {
      listeners.splice(at, 1);
    }
    gestureListener = listeners.length > 0 ? heard : undefined;
  };
}
