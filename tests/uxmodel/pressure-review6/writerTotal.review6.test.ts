// Review 6, finding 7: every model that `Model` accepts has a JSON form, and reading it back
// gives the same schema, or withdraws the results where the form cannot tell two objects apart
import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { schemaText } from "../../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { Model, scope } from "../../../scripts/uxmodel/model";
import { atLeast, eq, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, num, ref, setOf } from "../../../scripts/uxmodel/types";

function roundTrip(model: Model): Model {
  const json = JSON.parse(JSON.stringify(schemaToJSON(model)));
  return schemaFromJSON(json, { protocols: [], terms: [] }).model;
}

const decided = (model: Model) =>
  check(model, { name: "probe", rules: [] }).filter(
    (f) => f.status === "proved" || f.status === "observed"
  );

describe("review 6: the JSON writer over every model the model accepts", () => {
  it("writes a key with no kind and a scope that holds a slash", () => {
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addScope(scope("ed/main", "Main"));
    model.addNode({ scope: "ed", key: "save", roles: ["button"] });
    model.addNode({ scope: "ed/main", key: "cmd:file.open", roles: ["button"] });
    model.addNode({ scope: "ed", key: ":odd", roles: [] });
    model.addNode({ scope: "ed", key: "list/row:1", roles: [] });
    const back = roundTrip(model);
    expect(schemaText(back)).toBe(schemaText(model));
    expect([...back.nodes.keys()]).toEqual([...model.nodes.keys()]);
    expect(back.nodes.get("ed/main/cmd:file.open")).toMatchObject({
      scope: "ed/main",
      key  : "cmd:file.open",
    });
    expect(schemaToJSON(back)).toEqual(schemaToJSON(model));
  });

  it("writes a constant that is not a finite number", () => {
    const n = state("probe.n", num);
    const items = state("probe.s", setOf(ref(kind("R6WItem"))));
    const model = new Model();
    model.addCommand({
      id      : "probe.c",
      name    : "C",
      opaque  : false,
      reads   : [n],
      requires: eq(n, Number.NaN),
    });
    model.addCommand({
      id      : "probe.d",
      name    : "D",
      opaque  : false,
      reads   : [items],
      requires: atLeast(items, Infinity),
    });
    const back = roundTrip(model);
    expect(schemaText(back)).toBe(schemaText(model));
    expect(Number.isNaN((back.commands.get("probe.c")?.requires as { value: number }).value)).toBe(
      true
    );
  });

  it("writes two terms of one path and withdraws the read model's results, as live", () => {
    const model = new Model();
    model.addCommand({
      id    : "probe.twin",
      name  : "Twin",
      opaque: true,
      reads : [state("probe.twin", bool), state("probe.twin", num)],
    });
    expect(decided(model)).toEqual([]);
    const back = roundTrip(model);
    expect(decided(back)).toEqual([]);
    expect(
      check(back, { name: "probe", rules: [] })
        .filter((f) => f.rule === "well-formed" && f.status === "violated")
        .map((f) => f.message)
    ).toContain("two different terms share the path probe.twin");
  });
});
