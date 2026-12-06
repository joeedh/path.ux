// Review 8, item 7: a custom rule that throws yields one unverified finding, and check() goes on
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { type Rule } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const flag = state("r8c.flag", bool);
const show = (out: readonly Finding[]) =>
  out.filter((f) => f.rule === "c").map((f) => `${f.status}: ${f.message}`);

const app = appOf(
  null,
  new Probe<null>("a", [], (ux) => {
    ux.state(flag, () => true);
  })
);

describe("review 8 item 7: a custom rule that throws", () => {
  const throwing: Rule = {
    kind : "custom",
    id   : "c",
    why  : "",
    text : "reads the environment",
    check: (model) => [
      { ok: model.env(flag) === true, subject: flag.path, message: "the flag is set" },
    ],
  };

  it("is one unverified finding carrying the error, on a model read from JSON", () => {
    const form = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    const read = schemaFromJSON(form, { protocols: [], terms: [flag] }).model;
    const out = check(read, rulesFor(read, "t", [{ ...throwing, reads: { terms: [flag] } }]));
    const lines = show(out);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^unverified: the custom rule c threw: .+/);
  });

  it("does not stop the other rules", () => {
    const boom: Rule = {
      kind : "custom",
      id   : "c",
      why  : "",
      text : "throws",
      check: () => {
        throw new Error("boom");
      },
    };
    const out = check(
      app.model,
      rulesFor(app.model, "t", [boom, { kind: "valid-state", id: "vs", why: "" }]),
      { snapshot: app.snapshot() }
    );
    expect(show(out)).toEqual(["unverified: the custom rule c threw: boom"]);
    expect(out.filter((f) => f.rule === "vs").map((f) => f.status)).toEqual(["observed"]);
  });
});
