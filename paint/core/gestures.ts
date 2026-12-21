import type { Availability } from "path.ux/uxadapter";

import { gestureListener, type GestureFacts } from "./gesture_report";

// a gesture machine of the canvas, written as data beside the code it describes; the UX model's
// machines are built from these tables (paint/uxmodel/machines.ts), and shape.pick_drag and
// shape.corner_drag run from their rows

/**
 * The facts the canvas computes for a pointer or key event, each with the values it takes. A
 * guard reads a fact by name.
 */
export const GESTURE_FACTS = {
  /** The button pressed: 0 is left and 1 is middle, and every other button is other. */
  "pointer.button" : ["left", "middle", "other"],
  /**
   * The canvas's `_spaceDown` at the press: set by a Space keydown the canvas heard, cleared by
   * any Space keyup or a window blur. A Space pressed while a modal op holds the keys is missed.
   */
  "pointer.space"  : "bool",
  /** What the canvas's `pick` found under the press. */
  "pointer.target" : ["none", "canvas", "shape", "corner"],
  /** Whether Shift was held at the release. */
  "pointer.shift"  : "bool",
  /** Whether the pointer has moved past `CLICK_DISTANCE` since the press, at any time. */
  "drag.past"      : "bool",
  /** Whether a box selection's rectangle touches a shape of the active layer, at the release. */
  "box.hits"       : "bool",
  /** Whether a shape lay under the press on a corner, which a click there picks. */
  "corner.hits"    : "bool",
  /**
   * Whether something else held the app at the press: a gesture running on any canvas, the
   * toolstack's lock held or queued, an Open's file being read or loaded (J72), or the question
   * before New or Open up (F24, F25).
   */
  "pointer.blocked": "bool",
} as const;

export type FactName = keyof typeof GESTURE_FACTS;

/** The events a gesture row may be on. */
export type GestureEvent = "press" | "move" | "release" | "cancel" | `key:${string}`;

/**
 * A row's guard. A fact is read from the event; a term is read by datapath from the app's state;
 * `canRun` names an op whose precondition must hold, as its table's `preconditions` states it.
 */
export type Guard =
  | { readonly fact: FactName; readonly is: string | boolean }
  | { readonly term: string; readonly is: string | number | boolean }
  | { readonly term: string; readonly oneOf: readonly string[] }
  | { readonly nonEmpty: string }
  | { readonly canRun: string }
  | { readonly not: Guard }
  | { readonly all: readonly Guard[] }
  | { readonly any: readonly Guard[] };

/** One row of a gesture machine: from a state, on an event, to a state, while its guard holds. */
export interface GestureRow {
  /** Names the row in a report. */
  readonly name: string;
  readonly from: string;
  readonly on: GestureEvent;
  readonly to: string;
  readonly when?: Guard;
  /** The handler the row runs. */
  readonly does?: string;
  /** The command the row runs, by toolpath. */
  readonly command?: string;
  /** True when the row undoes what the gesture changed since the press. */
  readonly restores?: boolean;
}

/** The machine of one tool mode on the canvas. Rows are tried in order, and the first wins. */
export interface GestureTable {
  readonly machine: string;
  /** The value of `tools.mode` in which the machine is live. */
  readonly mode: string;
  readonly initial: string;
  readonly rows: readonly GestureRow[];
  /** The terms each handler writes, by path. A handler left out may write anything. */
  readonly writes: Readonly<Record<string, readonly string[]>>;
  /**
   * When each op that a `canRun` guard names may run, and each command a row runs, by toolpath.
   * A `canRun` guard needs a `requires`.
   */
  readonly preconditions: Readonly<Record<string, Availability>>;
  /** What the machine's gestures do in code the rows cannot state, each with the reason. */
  readonly unreadable?: readonly string[];
}

/**
 * The second finger (stage 5, D2), which no row can state, since a row's event has no second
 * pointer.
 */
export const SECOND_TOUCH_UNREADABLE: readonly string[] = [
  "a second touch during a touch gesture withdraws it, with nothing committed, and hands both " +
    "fingers to panzoom.pinch (ops/pinch.ts); the language has no second pointer",
  "two touches on an idle canvas start panzoom.pinch (canvas_touches.ts), for the same reason",
];

/** The start state of every machine of the canvas. */
export const IDLE = "idle";

/** Builds a guard that every one of `guards` holds. */
export const all = (...guards: Guard[]): Guard => ({ all: guards });
/** Builds a guard that a fact has a value. */
export const fact = (name: FactName, is: string | boolean): Guard => ({ fact: name, is });
/** Builds a guard that a fact does not have a value. */
export const notFact = (name: FactName, is: string | boolean): Guard => ({ not: fact(name, is) });

const UNBLOCKED: Guard = { fact: "pointer.blocked", is: false };

/** The row a press takes when no other row out of the start state does: it is ignored. */
export const IGNORED_PRESS: GestureRow = {
  name: "press.ignored",
  from: IDLE,
  on  : "press",
  to  : IDLE,
};

/**
 * `rows` with `pointer.blocked` false added to the guard of every press row but `press.ignored`,
 * so that a press while something else holds the app is ignored (F24, F25).
 */
export function unlessBlocked(rows: readonly GestureRow[]): GestureRow[] {
  return rows.map((row) =>
    row.on !== "press" || row === IGNORED_PRESS
      ? row
      : { ...row, when: row.when === undefined ? UNBLOCKED : all(UNBLOCKED, row.when) }
  );
}

/** What `refusal.show` writes: the reason a refused press puts in the status line. */
export const REFUSAL_WRITES = { "refusal.show": ["lastRefusal"] } as const;

/** The event of a key press: `key:` and the key's name, with Space named. */
export function keyEvent(e: KeyboardEvent): GestureEvent {
  return `key:${e.key === " " ? "Space" : e.key}`;
}

/** What a guard reads besides the event's facts: a term's value, and whether an op may run. */
export interface GuardEnv {
  term(path: string): unknown;
  canRun(op: string): boolean;
}

/**
 * Whether a guard holds on an event's facts, or undefined where it reads state and no `env` is
 * given. A run has none, so its rows read facts alone.
 */
export function guardHolds(guard: Guard, facts: GestureFacts, env?: GuardEnv): boolean | undefined {
  if ("fact" in guard) {
    return facts[guard.fact] === guard.is;
  }
  if ("not" in guard) {
    const inner = guardHolds(guard.not, facts, env);
    return inner === undefined ? undefined : !inner;
  }
  if ("all" in guard || "any" in guard) {
    const parts = "all" in guard ? guard.all : guard.any;
    const answers = parts.map((part) => guardHolds(part, facts, env));
    if (answers.includes(undefined)) {
      return undefined;
    }
    return "all" in guard ? answers.every(Boolean) : answers.some(Boolean);
  }
  if (env === undefined) {
    return undefined;
  }
  if ("canRun" in guard) {
    return env.canRun(guard.canRun);
  }
  if ("nonEmpty" in guard) {
    const value = env.term(guard.nonEmpty);
    return Array.isArray(value) && value.length > 0;
  }
  const value = env.term(guard.term);
  return "is" in guard ? value === guard.is : guard.oneOf.includes(String(value));
}

/** The facts of an event, built only when a listener will read them. */
export type FactsOf = () => GestureFacts;

const NO_FACTS: GestureFacts = {};
/** The facts of an event no guard reads. */
export const noFacts: FactsOf = () => NO_FACTS;

// each table's rows by name, so that taking a named row is one lookup
const rowIndex = new WeakMap<GestureTable, Map<string, number>>();

function indexOf(table: GestureTable, name: string): number {
  let names = rowIndex.get(table);
  if (names === undefined) {
    names = new Map(table.rows.map((row, i) => [row.name, i]));
    rowIndex.set(table, names);
  }
  const index = names.get(name);
  if (index === undefined) {
    throw new Error(`the gesture table ${table.machine} has no row ${name}`);
  }
  return index;
}

/**
 * One run of a gesture machine on one canvas, from a press back to the start state. The code
 * that decides an event names the row it took, or the run finds it with `step`, and either way
 * the run moves to the row's target and reports the row.
 */
let runs = 0;

export class GestureRun {
  state: string;
  /** The run's number, which tells two runs open on one canvas apart. */
  readonly id = ++runs;

  constructor(
    readonly table: GestureTable,
    readonly instance: number,
    state = table.initial
  ) {
    this.state = state;
  }

  /** Takes the row named `name`, which the caller's code decided on; `cause` is its event. */
  take(name: string, facts: FactsOf, cause?: Event): GestureRow {
    return this._move(indexOf(this.table, name), facts, cause);
  }

  /**
   * Finds the first row out of the current state on `on` whose guard holds on `facts`, takes it
   * and returns it. With none, the input is held, and is reported so.
   */
  step(on: GestureEvent, facts: GestureFacts, cause?: Event): GestureRow | undefined {
    const index = this.table.rows.findIndex((row) => {
      if (row.from !== this.state || row.on !== on) {
        return false;
      }
      const holds = row.when === undefined ? true : guardHolds(row.when, facts);
      if (holds === undefined) {
        throw new Error(`the row ${row.name} reads state, which a run cannot read`);
      }
      return holds;
    });
    if (index < 0) {
      this.hold(on, () => facts, cause);
      return undefined;
    }
    return this._move(index, () => facts, cause);
  }

  /** Reports that no row matched `on`, so the input was held and the state stays. */
  hold(on: string, facts: FactsOf, cause?: Event) {
    if (gestureListener) {
      gestureListener({
        machine : this.table.machine,
        instance: this.instance,
        run     : this.id,
        from    : this.state,
        on,
        row  : undefined,
        index: -1,
        to   : this.state,
        facts: facts(),
        ...(cause === undefined ? {} : { cause }),
      });
    }
  }

  private _move(index: number, facts: FactsOf, cause?: Event): GestureRow {
    const row = this.table.rows[index];
    const from = this.state;
    this.state = row.to;
    if (gestureListener) {
      gestureListener({
        machine : this.table.machine,
        instance: this.instance,
        run     : this.id,
        from,
        on : row.on,
        row: row.name,
        index,
        to   : row.to,
        facts: facts(),
        ...(cause === undefined ? {} : { cause }),
      });
    }
    return row;
  }
}

/**
 * A press the canvas turned into an op: the run it began, the facts the canvas computed, the
 * press's own event, the row the press takes once the op starts, and the row it takes if the op
 * is refused.
 *
 * The pan, the pick and the corner have no refused row, because their ops cannot be refused once
 * the canvas has built them: `ViewPanOp.canRun` passes when the op has a host, which `fromEvent`
 * sets, and `PickDragOp.canRun` and `CornerDragOp.canRun` ask only that the shape the canvas's own
 * `pick` found is on a layer that can be edited, which `pick` has checked. Should one be refused
 * all the same, the press is reported held; a row of the table takes that press, so the gesture
 * probe reports the held press as a mismatch.
 */
export interface GesturePress {
  readonly run: GestureRun;
  readonly facts: GestureFacts;
  readonly cause: Event;
  readonly row: string;
  readonly refused?: string;
}

/** Takes a press's row once the op it started has passed its checks, and returns the run. */
export function startGesture(press: GesturePress | undefined): GestureRun | undefined {
  if (press !== undefined) {
    press.run.take(press.row, () => press.facts, press.cause);
  }
  return press?.run;
}

/** Takes a press's refused row, for an op the toolstack or the op's own check refused. */
export function refuseGesture(press: GesturePress) {
  if (press.refused === undefined) {
    press.run.hold("press", () => press.facts, press.cause);
  } else {
    press.run.take(press.refused, () => press.facts, press.cause);
  }
}
