// The trace's JSON form holds each distinct state once, in a table its inputs index
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { jsonProblems, line, schemaOf } from "./forms";

/** The diagram app after a few keys. */
function diagram() {
  const { app, doc } = makeDiagramApp();
  doc.add("rect", "a");
  doc.select(["s1"]);
  app.pressKey("R");
  app.pressKey("Escape");
  app.pressKey("ctrl+A");
  return app as App<unknown>;
}

const through = (
  app: App<unknown>,
  trace: readonly TraceEvent[],
  inline: boolean,
  schema = schemaOf(app.model)
) => traceFromJSON(JSON.parse(JSON.stringify(traceToJSON(trace, { inline }))) as TraceJSON, schema);

/** A stroke of `moves` inputs that each leave the state as it was. */
function stroke(app: App<unknown>, moves: number): TraceEvent[] {
  const last = app.trace.at(-1)!;
  const moving: TraceEvent = {
    input   : "pointer move canvas/surface:view",
    takenBy : "nothing",
    ran     : false,
    before  : last.after,
    after   : last.after,
    notified: [],
  };
  return [...app.trace, ...Array.from({ length: moves }, () => moving)];
}

describe("the states table", () => {
  it("holds each distinct state once, so a long stroke stays small", () => {
    const app = diagram();
    const trace = stroke(app, 500);
    const table = traceToJSON(trace);
    const inline = JSON.stringify(traceToJSON(trace, { inline: true })).length;
    expect(table.states!.length).toBeLessThanOrEqual(app.trace.length + 1);
    expect(JSON.stringify(table).length * 5).toBeLessThan(inline);
  });

  it("is read with the same findings as the inline form, for each mock app's trace", () => {
    const split = makeSplitApp();
    split.app.pressKey("=");
    split.app.pressKey("ctrl+A");
    for (const app of [diagram(), split.app as App<unknown>]) {
      // read through one schema, so both traces hold the same terms
      const trace = stroke(app, 3);
      const schema = schemaOf(app.model);
      const run = (inline: boolean) =>
        check(schema.model, rulesFor(schema.model, "desktop", houseRules), {
          trace: through(app, trace, inline, schema),
        }).map(line);
      expect(run(false)).toEqual(run(true));
      expect(run(false).some((text) => text.startsWith("conformance."))).toBe(true);
    }
  });

  it("reads one state for every side that gives one index", () => {
    const app = diagram();
    const back = through(app, stroke(app, 2), false);
    const [a, b] = back.slice(-2);
    expect(a.after).toBe(a.before);
    expect(b.before).toBe(a.after);
    expect(back[1].before).toBe(back[0].after);
  });

  it("refuses an index the table does not hold, with one error each", () => {
    const app = diagram();
    const json = traceToJSON(app.trace);
    const cases: [string, unknown][] = [
      ["past the end", { ...json, events: [{ ...json.events[0], before: 99 }] }],
      ["a fraction", { ...json, events: [{ ...json.events[0], after: 0.5 }] }],
      ["with no table", { ...json, states: undefined }],
    ];
    for (const [name, bad] of cases) {
      const problems = jsonProblems(app.model, bad);
      expect(problems.length, name).toBe(name === "with no table" ? json.events.length * 2 : 1);
      expect(problems[0], name).toMatch(/states table/);
    }
  });

  it("reports a malformed state of the table once, however many sides give it", () => {
    const app = diagram();
    const trace = stroke(app, 20);
    const json = traceToJSON(trace);
    const shared = trace.length - 1;
    const index = json.events[shared].before as number;
    const states = json.states!.map((s, i) => (i === index ? { ...s, values: {} } : s));
    expect(jsonProblems(app.model, { ...json, states })).toEqual([
      `states[${index}].values: expected a list`,
    ]);
  });
});
