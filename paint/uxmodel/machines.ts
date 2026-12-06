import { UndoFlags } from "path.ux";
import {
  and,
  bool,
  DeclarationCheck,
  enumOf,
  eq,
  fact,
  machine,
  not,
  or,
  pathPreds,
  schemaFromJSON,
  schemaToJSON,
  Selection,
  type AdapterOutput,
  type Pred,
  type SnapshotRead,
  type Term,
  type TransitionDef,
} from "path.ux/uxadapter";

import { GESTURE_FACTS, type Guard, type GestureTable } from "../core/gestures";
import { paintOps } from "../ops/index";
import { PAINT_GESTURES } from "../toolmodes/paint_mode";
import { SHAPE_GESTURES } from "../toolmodes/shape_mode";

// the canvas's gesture machines in the UX model, built from the tables the canvas and its ops
// run by; the adapter reads no machines, so they are added to the schema it wrote

/** The canvas's machines, one for each tool mode. */
export const CANVAS_GESTURES: readonly GestureTable[] = [PAINT_GESTURES, SHAPE_GESTURES];

/** The node of the canvas's view, which takes every press the machines describe. */
export const CANVAS_SURFACE = "paint_canvas/surface:view";

/**
 * The canvas view's listeners the machines do not describe: the hover move, the pointer leaving,
 * the wheel, which zooms, and the context menu (canvas_view.ts:68-71).
 */
const RAW_HANDLERS = 4;

const factTypes: Record<string, string> = {
  "pointer.button": "CanvasButton",
  "pointer.target": "CanvasTarget",
};

/** The model's term for each fact a guard reads. */
const facts = new Map<string, Term>(
  Object.entries(GESTURE_FACTS).map(([name, values]) => [
    name,
    fact(name, values === "bool" ? bool : enumOf(factTypes[name], ...values)),
  ])
);

/** The command the toolpath `id` names, as the model holds one. */
function toolOf(id: string) {
  const cls = paintOps.find((op) => op.tooldef().toolpath === id);
  if (cls === undefined) {
    throw new Error(`a gesture row runs ${id}, and no op of the app has that toolpath`);
  }
  return cls._getFinalToolDef();
}

/**
 * Adds the canvas's machines to `out`'s schema: their fact terms, the surface they run on, a
 * gesture route for each row that runs a command, and the commands no other route named.
 */
export function withGestureMachines(out: AdapterOutput): AdapterOutput {
  const read = schemaFromJSON(out.schema, { protocols: [Selection], terms: [] });
  const { model, terms } = read;
  const check = new DeclarationCheck();
  const scope = "paint_canvas";

  for (const table of CANVAS_GESTURES) {
    const p = pathPreds(terms, check, `the gesture table ${table.machine}`);
    const pred = (guard: Guard): Pred => {
      if ("fact" in guard) {
        return eq(facts.get(guard.fact)!, guard.is);
      }
      if ("term" in guard) {
        return "is" in guard ? p.eq(guard.term, guard.is) : p.oneOf(guard.term, ...guard.oneOf);
      }
      if ("nonEmpty" in guard) {
        return p.nonEmpty(guard.nonEmpty);
      }
      if ("canRun" in guard) {
        const requires = table.preconditions[guard.canRun]?.requires;
        if (requires === undefined) {
          check.fail(`${table.machine} guards a row with ${guard.canRun}, which has no requires`);
          return and();
        }
        return requires(p);
      }
      if ("not" in guard) {
        return not(pred(guard.not));
      }
      return "all" in guard ? and(...guard.all.map(pred)) : or(...guard.any.map(pred));
    };

    const transitions = table.rows.map((row): TransitionDef => ({
      from: row.from,
      on  : row.on,
      to  : row.to,
      ...(row.when === undefined ? {} : { when: pred(row.when) }),
      ...(row.does === undefined ? {} : { does: row.does }),
      ...(row.command === undefined ? {} : { command: row.command }),
      ...(row.restores ? { restores: true } : {}),
    }));
    const writes = Object.fromEntries(
      Object.entries(table.writes).map(([handler, paths]) => [
        handler,
        paths.map((path) => terms.get(path)!),
      ])
    );
    model.addMachine(
      machine(table.machine, table.initial, transitions, p.eq("tools.mode", table.mode), writes)
    );

    for (const row of table.rows) {
      if (row.command === undefined) {
        continue;
      }
      model.addRoute({
        command: row.command,
        via    : "gesture",
        scope,
        node   : CANVAS_SURFACE,
        machine: table.machine,
      });
      if (model.commands.has(row.command)) {
        continue;
      }
      const def = toolOf(row.command);
      const when = table.preconditions[row.command];
      model.addCommand({
        id      : row.command,
        name    : def.uiname ?? row.command,
        opaque  : when?.opaque !== undefined,
        reads   : [],
        undoable: ((def.undoflag ?? 0) & UndoFlags.NO_UNDO) === 0,
        ...(when?.requires === undefined ? {} : { requires: when.requires(p) }),
        ...(when?.opaque === undefined ? {} : { note: when.opaque }),
      });
    }
  }

  model.addNode({ scope, key: "surface:view", roles: ["pointer-surface"] });
  model.setSurface({
    node: CANVAS_SURFACE,
    scope,
    machines   : CANVAS_GESTURES.map((table) => table.machine),
    rawHandlers: RAW_HANDLERS,
  });
  check.throwIfAny();
  const schema = schemaToJSON(model);
  return { ...out, schema, problems: schema.problems };
}

/**
 * `read` with the canvas surface's record left out. The adapter does not read surfaces yet, so
 * every snapshot would record the surface absent; a control a snapshot leaves out is not compared.
 */
export function withoutSurface(read: SnapshotRead): SnapshotRead {
  const isSurface = (id: { scope: string; kind?: string; subject: string }) =>
    `${id.scope}/${id.kind}:${id.subject}` === CANVAS_SURFACE;
  return {
    ...read,
    snapshot: {
      ...read.snapshot,
      nodes: read.snapshot.nodes.filter((node) => !isSurface(node.id)),
    },
    leftOut : [...read.leftOut, `node ${CANVAS_SURFACE}: the adapter does not read surfaces yet`],
  };
}
