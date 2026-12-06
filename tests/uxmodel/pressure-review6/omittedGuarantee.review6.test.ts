// Review 6, finding 5: a guarantee written as code survives a JSON round trip as an unverified
// finding, or as itself when the reader's code supplies it
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { type Model, type Rule } from "../../../scripts/uxmodel/model";
import { appOf, Probe } from "../probe";

const failing: Rule = {
  kind : "custom",
  id   : "r6.code",
  why  : "A rule written as code.",
  text : "require a scope named nowhere",
  reads: {},
  check: (model) => [
    { ok: model.scopes.has("nowhere"), subject: "scopes", message: "no scope named nowhere" },
  ],
};

function model(): Model {
  const app = appOf(null, new Probe<null>("a", [], () => {}));
  app.model.guarantee(failing);
  return app.model;
}

const results = (m: Model) =>
  check(m, rulesFor(m, "test", []))
    .filter((f) => f.rule === failing.id)
    .map((f) => `${f.status}: ${f.message}`);

describe("review 6: a guarantee written as code, read back from JSON", () => {
  it("is violated live", () => {
    expect(results(model())).toEqual(["violated: no scope named nowhere"]);
  });

  it("is reported unverified when the reader's code does not supply it", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(model())));
    const read = schemaFromJSON(json, { protocols: [], terms: [] }).model;
    expect(results(read)).toEqual([
      "unverified: the guarantee is written as code, which the JSON form does not hold; supply it in the reader's code to check it",
    ]);
    // a second round trip keeps the gap
    expect(schemaToJSON(read).omitted).toEqual([failing.id]);
  });

  it("is checked again when the reader's code supplies it", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(model())));
    const read = schemaFromJSON(json, { protocols: [], terms: [], guarantees: [failing] }).model;
    expect(results(read)).toEqual(["violated: no scope named nowhere"]);
  });
});
