// Review 7, item 5: a snapshot's JSON form is checked as it is read, and refused whole with every
// problem listed
import { describe, expect, it } from "vitest";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { fact, state } from "../../../scripts/uxmodel/predicate";
import { bool, num } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const n = state("r7s.n", num);
const hit = fact("r7s.hit", bool);
const Save = tool({ id: "r7s.save", name: "Save", requires: undefined, run: () => {} });
const app = appOf(
  null,
  new Probe<null>("a", [], (ux) => {
    ux.state(n, () => 1);
    ux.toolbar().tool(Save);
  })
);
app.model.addTerm(hit);
const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
  protocols: [],
  terms    : [n, hit],
});
const good = () => JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))) as SnapshotJSON;

function refusal(json: unknown): string {
  try {
    snapshotFromJSON(json as SnapshotJSON, read);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "read without a problem";
}

describe("review 7 item 5: a malformed snapshot form", () => {
  it("reads the honest form", () => {
    expect(snapshotFromJSON(good(), read).values.get(n)).toBe(1);
  });

  it("refuses a path recorded twice, an undeclared path and a fact, and reads a value of the wrong type", () => {
    const message = refusal({
      ...good(),
      values: [
        ["r7s.n", 1],
        ["r7s.n", 3],
        ["r7s.ghost", 1],
        ["r7s.hit", true],
      ],
    });
    expect(message).toMatch(/^the snapshot's JSON form is malformed:/);
    expect(message).toContain("values[1]: records r7s.n a second time");
    expect(message).toContain("values[2]: records r7s.ghost, which the model does not declare");
    expect(message).toContain("values[3]: records r7s.hit, a fact");
    // review 8: a value outside its type is read, and the valid-state rule reports it
    const wrong = snapshotFromJSON({ ...good(), values: [["r7s.n", "three"]] }, read);
    expect(wrong.values.get(n)).toBe("three");
  });

  it("refuses an undeclared node, command or scope", () => {
    const json = good();
    const message = refusal({
      ...json,
      nodes: [
        ...json.nodes,
        { id: { scope: "a", kind: "cmd", subject: "ghost" }, present: true, enabled: true },
      ],
      commands  : [...json.commands, { id: "r7s.ghost", enabled: true }],
      openScopes: ["nowhere"],
    });
    expect(message).toContain("a/cmd:ghost");
    expect(message).toContain("r7s.ghost");
    expect(message).toContain("nowhere");
  });
});
