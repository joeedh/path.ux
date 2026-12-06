import { noteHeld, noteOwner, noteStep, type Term } from "path.ux/uxadapter";

import { addGestureListener, type GestureReport } from "../core/gesture_report";
import { CANVAS_GESTURES, CANVAS_SURFACE } from "./machines";

// passes the canvas's gesture reports to the recorder: each row as the step of the input that
// caused it, each held input as held, and on each canvas the machine with a run open as its owner

const initial = new Map(CANVAS_GESTURES.map((table) => [table.machine, table.initial]));

const canvasInstance = (areaId: number) => `paint_canvas#${areaId}`;

/**
 * Starts passing reports on, with the facts named by the schema's terms (`terms`); a fact the
 * schema has no term for is left out. Returns what stops it.
 */
export function noteGestures(terms: ReadonlyMap<string, Term>): () => void {
  // each run's machine, canvas and state: a canvas's machine owns it while any run on it is open
  const runs = new Map<number, { machine: string; instance: number; state: string }>();
  const facts = (report: GestureReport) => {
    const out = new Map<Term, unknown>();
    for (const [name, value] of Object.entries(report.facts)) {
      const term = terms.get(name);
      if (term?.fact === true) {
        out.set(term, value);
      }
    }
    return out;
  };
  const stop = addGestureListener((report) => {
    if (report.row === undefined) {
      noteHeld(report.machine, report.cause, report.on);
    } else {
      const { machine, from, on, index: row, to } = report;
      noteStep(
        { machine, from, on, row, to, surface: CANVAS_SURFACE },
        facts(report),
        report.cause
      );
    }
    const { machine, instance, to } = report;
    if (to === initial.get(machine)) {
      runs.delete(report.run);
    } else {
      runs.set(report.run, { machine, instance, state: to });
    }
    const open = [...runs.values()].find((run) => run.instance === instance);
    noteOwner(open?.machine, canvasInstance(instance));
  });
  return () => {
    stop();
    for (const run of runs.values()) {
      noteOwner(undefined, canvasInstance(run.instance));
    }
  };
}
