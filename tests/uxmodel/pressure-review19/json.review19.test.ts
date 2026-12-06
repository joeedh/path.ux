// Review 19 probes: the states table of the JSON trace form
import { describe, expect, it } from "vitest";

import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { findings, jsonProblems, line, schemaOf } from "../traceforms/forms";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";

function recorded() {
  const { app, doc } = makeDiagramApp();
  doc.add("rect", "a");
  doc.select(["s1"]);
  app.pressKey("R");
  app.pressKey("Escape");
  app.pressKey("Delete");
  app.pressKey("ctrl+Z");
  return app as App<unknown>;
}

const copy = <X>(x: X): X => JSON.parse(JSON.stringify(x)) as X;

describe("review19: the states table", () => {
  it("bad indices give one error each", () => {
    const app = recorded();
    const json = copy(traceToJSON(app.trace));
    for (const bad of [-1, 1.5, 9999, "0", null]) {
      const j = copy(json) as unknown as { events: Record<string, unknown>[] };
      j.events[1].before = bad;
      const problems = jsonProblems(app.model, j);
      expect(problems, String(bad)).toHaveLength(1);
    }
  });

  it("a malformed table state shared by many sides is one error", () => {
    const app = recorded();
    const j = copy(traceToJSON(app.trace)) as unknown as {
      states: Record<string, unknown>[];
      events: Record<string, unknown>[];
    };
    j.states[0] = { ...j.states[0], values: [["doc.nope", 1]] };
    expect(j.events.filter((e) => e.before === 0 || e.after === 0).length).toBeGreaterThan(1);
    const problems = jsonProblems(app.model, j);
    expect(problems).toHaveLength(1);
  });

  it("mixed inline and indexed sides read, and findings equal both pure forms", () => {
    const app = recorded();
    const schema = schemaOf(app.model);
    const table = copy(traceToJSON(app.trace));
    const inline = copy(traceToJSON(app.trace, { inline: true }));
    const mixed = {
      ...table,
      events: table.events.map((e, i) => (i % 2 === 0 ? inline.events[i] : e)),
    } as TraceJSON;
    const rules = rulesFor(schema.model, "desktop", houseRules);
    const run = (j: TraceJSON) =>
      check(schema.model, rules, { trace: traceFromJSON(j, schema) })
        .map(line)
        .sort()
        .join("\n");
    expect(run(mixed)).toBe(run(table));
    expect(run(inline)).toBe(run(table));
    // the table merges equal states, so the after of one input is the before of the next
    const back = traceFromJSON(table, schema);
    expect(back.slice(1).some((e, i) => e.before === back[i].after)).toBe(true);
    expect(findings(app, app.trace).length).toBeGreaterThan(0);
  });

  it("an unused or empty table, and no table with indices", () => {
    const app = recorded();
    const inline = copy(traceToJSON(app.trace, { inline: true }));
    expect(jsonProblems(app.model, { ...inline, states: [] })).toEqual([]);
    const indexed = copy(traceToJSON(app.trace));
    const noTable = { ...indexed, states: undefined };
    const problems = jsonProblems(app.model, noTable);
    expect(problems.length).toBeGreaterThan(0);
    const notList = jsonProblems(app.model, { ...indexed, states: { 0: indexed.states![0] } });
    expect(notList.length).toBeGreaterThan(0);
  });
});
