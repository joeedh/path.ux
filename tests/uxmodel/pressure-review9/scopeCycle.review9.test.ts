// Review 9, item 8: a cycle of scope parents is reported, live and read back, and checking ends
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  type SchemaCode,
  type SchemaJSON,
} from "../../../scripts/uxmodel/json";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";

const code: SchemaCode = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};

describe("review 9 item 8: scope parents that form a cycle", () => {
  it("are one problem, the same live and read back", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(makeDiagramApp().app.model))) as {
      scopes: { id: string; parent?: string }[];
    };
    const child = json.scopes.find((scope) => scope.parent !== undefined)!;
    const parent = json.scopes.find((scope) => scope.id === child.parent)!;
    parent.parent = child.id;
    const model = schemaFromJSON(json as unknown as SchemaJSON, code).model;
    const problems = model.scopeProblems();
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("is its own ancestor");
    expect(model.reaches("nowhere", child.id)).toBe(false);
    const findings = check(model, rulesFor(model, "desktop", houseRules));
    const reported = findings.filter((f) => f.message.includes("is its own ancestor"));
    expect(reported.length).toBeGreaterThan(0);
    const again = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), code).model;
    expect(again.scopeProblems()).toEqual(problems);
  });
});
