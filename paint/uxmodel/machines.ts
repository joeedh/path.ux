import {
  and,
  not,
  or,
  type Availability,
  type Declarations,
  type PathPreds,
  type Pred,
  type Term,
  type TransitionDef,
} from "path.ux/uxadapter";

import { GESTURE_FACTS, type Guard, type GestureTable } from "../core/gestures";
import { PAINT_GESTURES } from "../toolmodes/paint_mode";
import { SHAPE_GESTURES } from "../toolmodes/shape_mode";

// the canvas's gesture machines as declarations for the adapter, built from the tables the canvas
// and its ops run by

/** The canvas's machines, one for each tool mode. */
export const CANVAS_GESTURES: readonly GestureTable[] = [PAINT_GESTURES, SHAPE_GESTURES];

/** The node of the canvas's view, which takes every press the machines describe. */
export const CANVAS_SURFACE = "paint_canvas/surface:view";

const factTypes: Record<string, string> = {
  "pointer.button": "CanvasButton",
  "pointer.target": "CanvasTarget",
};

/** A table's guard as a predicate, over its facts and over terms by path. */
function guardPred(
  table: GestureTable,
  guard: Guard,
  p: PathPreds,
  fact: (name: string) => Term
): Pred {
  const pred = (g: Guard): Pred => {
    if ("fact" in g) {
      return { op: "eq", term: fact(g.fact), value: g.is };
    }
    if ("term" in g) {
      return "is" in g ? p.eq(g.term, g.is) : p.oneOf(g.term, ...g.oneOf);
    }
    if ("nonEmpty" in g) {
      return p.nonEmpty(g.nonEmpty);
    }
    if ("canRun" in g) {
      const requires = table.preconditions[g.canRun]?.requires;
      if (requires === undefined) {
        throw new Error(`${table.machine} guards a row with ${g.canRun}, which has no requires`);
      }
      return requires(p);
    }
    if ("not" in g) {
      return not(pred(g.not));
    }
    return "all" in g ? and(...g.all.map(pred)) : or(...g.any.map(pred));
  };
  return pred(guard);
}

/** The canvas's machines, their facts, the surface they run on, and when each row's command may run. */
export const gestureDeclarations: Required<Pick<Declarations, "facts" | "machines" | "surfaces">> =
  {
    facts: Object.entries(GESTURE_FACTS).map(([name, values]) =>
      values === "bool" ? { name, values } : { name, values, typeName: factTypes[name] }
    ),
    machines: CANVAS_GESTURES.map((table) => ({
      id         : table.machine,
      initial    : table.initial,
      live       : (p: PathPreds) => p.eq("tools.mode", table.mode),
      transitions: (p: PathPreds, fact: (name: string) => Term) =>
        table.rows.map((row): TransitionDef => ({
          from: row.from,
          on  : row.on,
          to  : row.to,
          ...(row.when === undefined ? {} : { when: guardPred(table, row.when, p, fact) }),
          ...(row.does === undefined ? {} : { does: row.does }),
          ...(row.command === undefined ? {} : { command: row.command }),
          ...(row.restores ? { restores: true } : {}),
        })),
      writes     : table.writes,
      ...(table.unreadable === undefined ? {} : { unreadable: table.unreadable }),
    })),
    surfaces: [
      {
        scope      : "paint_canvas",
        key        : "surface:view",
        selector   : "paint-canvas-view-x",
        machines   : CANVAS_GESTURES.map((table) => table.machine),
        // the hover move, the pointer leaving, the wheel, which zooms, and the context menu
        rawHandlers: 4,
        why: "the canvas view takes every press the machines describe (canvas_view.ts pointer listeners)",
      },
    ],
  };

/** When each command a row runs may run, as the tables state it. */
export function gestureAvailability(): Record<string, Availability> {
  const out: Record<string, Availability> = {};
  for (const table of CANVAS_GESTURES) {
    for (const row of table.rows) {
      const when = row.command === undefined ? undefined : table.preconditions[row.command];
      if (row.command !== undefined && when !== undefined) {
        out[row.command] = when;
      }
    }
  }
  return out;
}
