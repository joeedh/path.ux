// Review 6, finding 3: a kind that code names (one in a protocol's slot type, say) keeps its
// identity through the JSON form, and two kind objects of one name withdraw the results
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { type Model, type ProtocolDef } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { kind, ref } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, statusOf } from "../probe";

const Layer = kind("R6Layer");
const Active: ProtocolDef = {
  name   : "R6Active",
  slots  : { active: { type: () => ref(Layer), required: true } },
  actions: {},
};
const active = state("doc.active", ref(Layer));

function model(): Model {
  return appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.state(active, () => "l1");
      ux.implement(Active, { state: { active }, actions: {} });
    })
  ).model;
}

const findings = (m: Model) => check(m, rulesFor(m, "test", []));
const rule = "protocol:R6Active@a";

describe("review 6: a protocol's slot kind after a JSON round trip", () => {
  it("is proved live", () => {
    expect(statusOf(findings(model()), rule)).toEqual(["proved"]);
  });

  it("is withdrawn, not violated, when the reader is not given the kind", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(model())));
    const read = schemaFromJSON(json, { protocols: [Active], terms: [] }).model;
    const out = findings(read);
    expect(statusOf(out, rule)).toEqual(["unverified"]);
    expect(listed(out, "violated")).toEqual([
      "well-formed: two different kinds share the name R6Layer",
    ]);
  });

  it("is proved again when the reader is given the kind", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(model())));
    const read = schemaFromJSON(json, { protocols: [Active], terms: [], kinds: [Layer] }).model;
    expect(statusOf(findings(read), rule)).toEqual(["proved"]);
  });
});
