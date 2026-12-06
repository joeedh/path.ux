// A family member's id names the element of the set that the host spelled that way
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { Model, scope, type Snapshot } from "../../../scripts/uxmodel/model";
import { state, type Term } from "../../../scripts/uxmodel/predicate";
import { memberSpelling, spelledBy } from "../../../scripts/uxmodel/presence";
import {
  kind,
  num,
  orderedSet,
  ref,
  setOf,
  str,
  type StateType,
} from "../../../scripts/uxmodel/types";

const presence = (out: readonly Finding[]) =>
  out
    .filter((f) => f.rule === "conformance.presence")
    .map((f) => `${f.status} ${f.subject}: ${f.message}`);

function layers(type: StateType, path: string) {
  const members = state(path, type);
  const model = new Model();
  model.addScope(scope("layers", "Layers"));
  model.addTerm(members);
  model.addFamily({ scope: "layers", pattern: "item:Layer/*", roles: ["row"], members });
  return { model, members };
}

const shot = (members: Term, values: unknown, node: string): Snapshot => ({
  values    : new Map([[members, values]]),
  commands  : new Map(),
  nodes     : new Map([[node, { present: true, enabled: true }]]),
  openScopes: ["layers"],
});

// the model and the snapshot both through their JSON forms
const readBack = (model: Model, terms: Term[], snapshot: Snapshot) => {
  const schema = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), {
    protocols: [],
    terms,
  });
  const json = JSON.parse(JSON.stringify(snapshotToJSON(snapshot))) as SnapshotJSON;
  return { model: schema.model, snapshot: snapshotFromJSON(json, schema) };
};

describe("a member id against recorded values", () => {
  const Layer = kind("CFLayer");
  const cases: [string, StateType, unknown, string][] = [
    ["an ordered set of refs held as numbers", orderedSet(ref(Layer)), [1, 2], "1"],
    ["a set of refs held as text", setOf(ref(Layer)), new Set(["a", "b"]), "a"],
    ["a set of numbers", setOf(num), new Set([1, 2]), "1"],
    ["a set of text", setOf(str), new Set(["x", "y"]), "x"],
  ];
  cases.forEach(([name, type, values, member], i) => {
    const node = `layers/item:Layer/${member}`;
    it(`finds the member in ${name}, live and read back`, () => {
      const { model, members } = layers(type, `cf.spell${i}`);
      const live = presence(
        check(model, rulesFor(model, "t", []), { snapshot: shot(members, values, node) })
      );
      expect(live).toEqual([
        "observed presence: each control's presence matched its condition, 1 time(s)",
      ]);
      const back = readBack(model, [members], shot(members, values, node));
      expect(
        presence(check(back.model, rulesFor(back.model, "t", []), { snapshot: back.snapshot }))
      ).toEqual(live);
    });
  });

  it("finds an absent member absent", () => {
    const { model, members } = layers(orderedSet(ref(Layer)), "cf.absent");
    const out = presence(
      check(model, rulesFor(model, "t", []), {
        snapshot: shot(members, [1, 2], "layers/item:Layer/3"),
      })
    );
    expect(out[0]).toMatch(/^violated layers\/item:Layer\/3: .* fails there/);
  });

  it("answers nothing where two elements are spelled alike", () => {
    const { model, members } = layers(setOf(ref(Layer)), "cf.twice");
    const out = presence(
      check(model, rulesFor(model, "t", []), {
        snapshot: shot(members, new Set([1, "1"]), "layers/item:Layer/1"),
      })
    );
    expect(out).toEqual([
      expect.stringMatching(/^unverified layers\/item:Layer\/1: .*spelled 1 alike/),
    ]);
  });

  it("spells each type as the host does", () => {
    expect([1, -1, 0.5, "a", true, false].map(memberSpelling)).toEqual([
      "1",
      "-1",
      "0.5",
      "a",
      "true",
      "false",
    ]);
    expect(spelledBy([1, 2, "2"], "2")).toEqual([2, "2"]);
    expect(spelledBy([1, 2], "01")).toEqual([]);
  });
});
