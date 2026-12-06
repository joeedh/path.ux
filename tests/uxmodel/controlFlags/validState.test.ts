// valid-state on a term the snapshot does not record
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { str } from "../../../scripts/uxmodel/types";

const pick = (out: readonly Finding[]) =>
  out.filter((f) => f.rule === "vs").map((f) => `${f.status} ${f.subject}: ${f.message}`);

const rules: Rule[] = [{ kind: "valid-state", id: "vs", why: "" }];
const empty: Snapshot = {
  values    : new Map(),
  commands  : new Map(),
  nodes     : new Map(),
  openScopes: [],
};

describe("valid-state and a term the snapshot leaves out", () => {
  const name = state("cf.brush.name", str);
  const make = () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addTerm(name);
    return model;
  };

  it("is unverified, saying the snapshot does not record it", () => {
    const model = make();
    expect(pick(check(model, rulesFor(model, "t", rules), { snapshot: empty }))).toEqual([
      "unverified cf.brush.name: the snapshot does not record this state",
    ]);
  });

  it("is unverified for a model read from JSON, which has no bindings", () => {
    const back = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(make()))), {
      protocols: [],
      terms    : [name],
    }).model;
    expect(pick(check(back, rulesFor(back, "t", rules), { snapshot: empty }))).toEqual([
      "unverified cf.brush.name: the snapshot does not record this state",
    ]);
  });

  it("is unverified, naming the missing reader, for a live model that binds other state", () => {
    const model = make();
    const other = state("cf.brush.size", str);
    model.bind(other, () => "big");
    const snapshot: Snapshot = { ...empty, values: new Map([[other, "big"]]) };
    expect(pick(check(model, rulesFor(model, "t", rules), { snapshot }))).toEqual([
      "unverified cf.brush.name: the snapshot does not record this state, and no binding in the model reads it",
      "observed cf.brush.size: fits string",
    ]);
  });
});
