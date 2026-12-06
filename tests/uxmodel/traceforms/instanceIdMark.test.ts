// an instance id may hold the `#` that separates a copy's surface from its instance
import { describe, expect, it } from "vitest";

import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { findings, line } from "./forms";

const NAMES: Record<string, string> = { A: "canvas#1", B: "canvas#11" };
const named = (id: string | undefined) => (id === undefined ? undefined : (NAMES[id] ?? id));

const renamedState = (state: TraceState): TraceState => ({
  ...state,
  activeInstance: named(state.activeInstance),
  instances     : state.instances?.map((record) => ({ ...record, id: named(record.id)! })),
});

/** The trace with A and B named as a host with numbered areas names them. */
const renamed = (trace: readonly TraceEvent[]): TraceEvent[] =>
  trace.map((event) => ({
    ...event,
    instance: named(event.instance),
    before  : renamedState(event.before),
    after   : renamedState(event.after),
    notified: event.notified.map((path) =>
      path.replace(/@([AB])$/, (_, id: string) => `@${NAMES[id]}`)
    ),
  }));

const inWords = (text: string) =>
  text.replace(/(@| in | instance )([AB])\b/g, (_, lead: string, id: string) => lead + NAMES[id]);

/** A's pick held on a shape, then a click on A's own toolbar that turns A's grid on. */
function gridDuringPick() {
  const made = makeSplitApp();
  made.doc.add("rect", "a");
  made.app.pointer(made.canvas.view, "press", { shape: "s1" });
  made.app.click("canvas/cmd:view.grid");
  return made.app as App<unknown>;
}

const traceLines = (app: App<unknown>, trace: readonly TraceEvent[]) =>
  findings(app, trace)
    .filter((f) => f.tier === "trace")
    .map(line);

describe("an instance id that holds a #", () => {
  it("reports a change in the gesture's own instance as it does under a plain id", () => {
    const app = gridDuringPick();
    const plain = traceLines(app, app.trace);
    const gesture = plain.filter((text) => text.startsWith("exclusive-gesture:canvas.pick "));
    expect(gesture).toHaveLength(1);
    expect(gesture[0]).toContain(" violated ");
    expect(gesture[0]).toContain("in A");
    expect(traceLines(app, renamed(app.trace))).toEqual(plain.map(inWords));
  });

  it("names the whole id in a message", () => {
    const app = gridDuringPick();
    const gesture = traceLines(app, renamed(app.trace)).filter((text) =>
      text.startsWith("exclusive-gesture:canvas.pick ")
    );
    expect(gesture[0]).toContain("canvas.pick in canvas#1 ");
  });
});
