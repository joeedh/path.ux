// Review 6, finding 8: a malformed JSON form is refused with every problem listed, and a rule
// the checker does not know is reported rather than thrown
import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { Model, type Rule } from "../../../scripts/uxmodel/model";
import { listed } from "../probe";

const good = () =>
  JSON.parse(JSON.stringify(schemaToJSON(makeDiagramApp().app.model))) as SchemaJSON;
const read = (json: unknown) =>
  schemaFromJSON(json as SchemaJSON, {
    protocols: [Selection, Mode],
    terms    : Object.values(Pointer),
  });

function refusal(json: unknown): string {
  try {
    read(json);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "read without a problem";
}

describe("review 6: a malformed JSON form", () => {
  it("is refused when a guarantee has an unknown kind or is custom", () => {
    const json = good();
    const bad = {
      ...json,
      guarantees: [
        ...json.guarantees,
        { kind: "frobnicate", id: "g1", why: "x" },
        { kind: "custom", id: "g2", why: "x", text: "y" },
      ],
    };
    const message = refusal(bad);
    expect(message).toMatch(/^the JSON form is malformed:/);
    expect(message).toContain("guarantees[0]".replace("0", String(json.guarantees.length)));
    expect(message).toContain("frobnicate");
    expect(message).toContain("custom");
  });

  it("lists every problem at once: a missing field, an unknown path, kind, command and node", () => {
    const json = good();
    const bad = {
      ...json,
      bindings: [{ path: "no.such.term", watched: true }],
      terms: [
        ...json.terms,
        { path: "x.ref", type: { t: "ref", kind: "NoSuchKind" }, fact: false },
      ],
      routes  : [{ command: "no.such.command", via: "menu", scope: "nowhere", node: "a/b:c" }],
      scopes  : json.scopes.map(({ title: _title, ...rest }) => rest),
    };
    const message = refusal(bad);
    for (const part of ["no.such.term", "NoSuchKind", "no.such.command", "title"]) {
      expect(message).toContain(part);
    }
    // review 9: the node and scope a route names are judged by the model's routeProblems, as on a
    // live model, so the form is not refused for them
    expect(message).not.toContain("a/b:c");
  });

  it("is refused when it is not an object at all", () => {
    expect(refusal(null)).toMatch(/expected uxmodel.schema/);
  });

  it("reads back the honest form", () => {
    expect(() => read(good())).not.toThrow();
  });
});

describe("review 6: a rule the checker does not know", () => {
  it("is reported as a problem of the rule set, not thrown", () => {
    const rules = [
      { kind: "frobnicate", id: "r1", why: "x" },
      { kind: "custom", id: "r2", why: "x", text: "y" },
    ] as unknown as Rule[];
    const findings = check(new Model(), { name: "probe", rules });
    expect(listed(findings, "violated")).toEqual([
      "well-formed: the rule r1 has the kind frobnicate, which the checker does not know",
      "well-formed: the custom rule r2 has no check function",
    ]);
  });
});
