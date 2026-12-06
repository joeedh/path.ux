// Step 4.5, B7: the JSON forms of a model and a snapshot that name instances
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaText, snapshotText } from "../../../scripts/uxmodel/emit";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SchemaJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";

const code = { protocols: [Selection], terms: Object.values(Pointer) };

function readBack() {
  const { app } = makeSplitApp();
  app.pressKey("=");
  const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
  const read = schemaFromJSON(json, code);
  const snapshot = app.snapshot();
  const form = JSON.parse(JSON.stringify(snapshotToJSON(snapshot))) as SnapshotJSON;
  return { app, json, read, snapshot, form };
}

describe("instances: the JSON forms", () => {
  it("reads back the schema and a snapshot with the same text and the same findings", () => {
    const { app, json, read, snapshot, form } = readBack();
    expect(json.scopes.find((s) => s.id === "canvas")?.instanced).toBe(true);
    expect(json.terms.find((t) => t.path === "view.zoom")?.instanceOf).toBe("canvas");
    expect(schemaText(read.model)).toBe(schemaText(app.model));
    expect(read.model.scopeProblems()).toEqual(app.model.scopeProblems());
    const back = snapshotFromJSON(form, read);
    expect(snapshotText(read.model, back)).toBe(snapshotText(app.model, snapshot));
    expect(
      check(read.model, rulesFor(read.model, "desktop", houseRules), { snapshot: back })
    ).toEqual(check(app.model, rulesFor(app.model, "desktop", houseRules), { snapshot }));
  });

  // the parsed form, open to change
  interface Loose {
    instances: { id: string; scope: string; values: unknown[][] }[];
    nodes: { instance?: string }[];
    activeInstance?: string;
  }
  const refused: Record<string, [(form: Loose) => void, string]> = {
    "an instance of a scope that is not instanced": [
      (form) => (form.instances[0]!.scope = "outline"),
      "does not declare as instanced",
    ],
    "two instances with one id": [
      (form) => (form.instances[1]!.id = form.instances[0]!.id),
      "records the instance A a second time",
    ],
    "a value of another scope's term in an instance": [
      (form) => form.instances[0]!.values.push(["doc.hasClipboard", false]),
      "the term does not belong to it",
    ],
    "a node of an unknown instance": [
      (form) => (form.nodes.find((n) => n.instance !== undefined)!.instance = "C"),
      "names the instance C, which the snapshot does not list",
    ],
    "a shared node placed in an instance": [
      (form) => (form.nodes.find((n) => n.instance === undefined)!.instance = "A"),
      "and the node is not in it",
    ],
    "an instance in use that is not recorded": [
      (form) => (form.activeInstance = "C"),
      "activeInstance: names the instance",
    ],
  };
  for (const [name, [spoil, why]] of Object.entries(refused)) {
    it(`refuses ${name}`, () => {
      const { read, form } = readBack();
      spoil(form as unknown as Loose);
      expect(() => snapshotFromJSON(form, read)).toThrow(why);
    });
  }

  it("refuses a term that names an undeclared scope as its instance's", () => {
    const { json } = readBack();
    const terms = json.terms as unknown as { path: string; instanceOf?: string }[];
    terms.find((t) => t.path === "view.zoom")!.instanceOf = "nowhere";
    expect(() => schemaFromJSON(json, code)).toThrow("nowhere");
  });
});
