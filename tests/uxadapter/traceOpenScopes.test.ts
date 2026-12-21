import { describe, expect, test } from "vitest";

import { stateKey } from "../../scripts/uxadapter/recorder_state";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { traceFromJSON, traceToJSON } from "../../scripts/uxmodel/json_trace";
import { Model, scope } from "../../scripts/uxmodel/model";
import { type TraceEvent, type TraceState } from "../../scripts/uxmodel/trace";
import { changedScopes } from "../../scripts/uxmodel/trace_values";

// which scopes were open around an input, as a trace holds it, writes it and compares it

const model = new Model();
model.addScope(scope("bar", "Bar", "header"));
model.addScope(scope("sheet", "Sheet", "popup", "bar"));

const at = (openScopes?: string[]): TraceState => ({
  values : new Map(),
  enabled: new Map(),
  ...(openScopes === undefined ? {} : { openScopes }),
});
const press = (before: TraceState, after: TraceState): TraceEvent => ({
  input  : "key Enter",
  takenBy: "nothing",
  ran    : false,
  before,
  after,
  notified: [],
});

describe("the open scopes of a trace state", () => {
  test("survive the JSON form, and stay absent where the host kept none", () => {
    const schema = schemaFromJSON(schemaToJSON(model), { protocols: [], terms: [] });
    const trace = [press(at(["bar"]), at(["bar", "sheet"])), press(at(), at())];
    const back = traceFromJSON(JSON.parse(JSON.stringify(traceToJSON(trace))), schema);
    expect(back.map((e) => [e.before.openScopes, e.after.openScopes])).toEqual([
      [["bar"], ["bar", "sheet"]],
      [undefined, undefined],
    ]);
  });

  test("must be scopes the model declares", () => {
    const schema = schemaFromJSON(schemaToJSON(model), { protocols: [], terms: [] });
    const json = traceToJSON([press(at(["bar"]), at(["cellar"]))]);
    expect(() => traceFromJSON(json, schema)).toThrow(
      'names "cellar", which the model does not declare as a scope'
    );
  });

  test("tell what an input opened and closed, or nothing where a side is silent", () => {
    expect(changedScopes(at(["bar"]), at(["bar", "sheet"]))).toEqual({
      opened: ["sheet"],
      closed: [],
    });
    expect(changedScopes(at(["bar", "sheet"]), at(["bar"]))).toEqual({
      opened: [],
      closed: ["sheet"],
    });
    expect(changedScopes(at(), at(["bar"]))).toBeUndefined();
  });

  test("part two states that are otherwise the same", () => {
    expect(stateKey(at(["bar"]))).toBe(stateKey(at(["bar"])));
    expect(stateKey(at(["bar"]))).not.toBe(stateKey(at(["bar", "sheet"])));
  });
});
