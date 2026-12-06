// Review 6, finding 6: a bound control may write more than one term, as one that keeps an
// invariant between two pieces of state must
import { describe, expect, it } from "vitest";
import { schemaText } from "../../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { type Rule } from "../../../scripts/uxmodel/model";
import { isEmpty, memberOf, or, state } from "../../../scripts/uxmodel/predicate";
import { kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "../probe";

const Layer = kind("R6BLayer");
const layers = state("doc.layers", setOf(ref(Layer)));
const active = state("doc.active", optional(ref(Layer)));

function make() {
  const doc = { layers: new Set(["a", "b"]), active: "b" as string | undefined };
  let id = "";
  const app = appOf(
    doc,
    new Probe<typeof doc>("props", [], (ux) => {
      ux.state(layers, () => new Set(doc.layers)).state(active, () => doc.active);
      id = ux.bound("layers", [layers, active], (value) => {
        doc.layers = new Set(value as string[]);
        if (doc.active !== undefined && !doc.layers.has(doc.active)) {
          doc.active = undefined;
        }
      });
    })
  );
  return { app, id };
}

const rules: Rule[] = [
  {
    kind : "invariant",
    id   : "active-is-a-layer",
    why  : "The active layer exists.",
    holds: or(isEmpty(active), memberOf(active, layers)),
  },
];

describe("review 6: a bound control that writes two terms", () => {
  it("passes a recorded input that changes both", () => {
    const { app, id } = make();
    app.edit(id, ["a"]);
    const findings = run(app, rules, { trace: true });
    expect(listed(findings, "violated")).toEqual([]);
    expect(statusOf(findings, "conformance.declared-change")).toEqual(["observed"]);
  });

  it("is printed and carried by the JSON form with both terms", () => {
    const { app, id } = make();
    expect(schemaText(app.model)).toContain(
      `node ${id} roles bound-control writes doc.layers, doc.active size 24`
    );
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model)));
    const back = schemaFromJSON(json, { protocols: [], terms: [] });
    expect(back.model.nodes.get(id)?.writes).toEqual([
      back.terms.get(layers.path),
      back.terms.get(active.path),
    ]);
  });
});
