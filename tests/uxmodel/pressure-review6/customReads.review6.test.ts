// Review 6, finding 4: a custom rule on a model read from JSON decides nothing unless it
// declares the terms it reads, which the stray guard then checks
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
} from "../../../scripts/uxmodel/json";
import { type Model, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { state, type Term } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, statusOf } from "../probe";

const armed = state("doc.armed", bool);

function armedRule(reads?: readonly Term[]): Rule {
  return {
    kind: "custom",
    id  : "armed",
    why : "The tool is armed.",
    text: "doc.armed is true",
    ...(reads === undefined ? {} : { reads: { terms: reads } }),
    check: (_model, evidence) =>
      evidence.snapshot === undefined
        ? []
        : [
            {
              ok     : evidence.snapshot.values.get(armed) === true,
              subject: armed.path,
              message: "doc.armed is true",
              tier   : "snapshot",
            },
          ],
  };
}

const app = appOf(
  null,
  new Probe<null>("a", [], (ux) => {
    ux.state(armed, () => true);
  })
);

function findings(model: Model, snapshot: Snapshot, rule: Rule) {
  return check(model, rulesFor(model, "test", [rule]), { snapshot });
}

function readBack(terms: readonly Term[]) {
  const json = JSON.parse(JSON.stringify(schemaToJSON(app.model)));
  const read = schemaFromJSON(json, { protocols: [], terms });
  const snapshot = snapshotFromJSON(
    JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))),
    read.terms
  );
  return { model: read.model, snapshot };
}

describe("review 6: a custom rule over a model read from JSON", () => {
  it("is observed live, with or without reads", () => {
    expect(statusOf(findings(app.model, app.snapshot(), armedRule()), "armed")).toEqual([
      "observed",
    ]);
    expect(statusOf(findings(app.model, app.snapshot(), armedRule([armed])), "armed")).toEqual([
      "observed",
    ]);
  });

  it("decides nothing without reads, whichever terms the reader shares", () => {
    for (const terms of [[], [armed]]) {
      const { model, snapshot } = readBack(terms);
      const out = findings(model, snapshot, armedRule());
      expect(statusOf(out, "armed")).toEqual(["unverified"]);
      expect(out.find((f) => f.rule === "armed")?.message).toMatch(/declare `reads`/);
    }
  });

  it("is withdrawn when it declares reads the reader rebuilt", () => {
    const { model, snapshot } = readBack([]);
    const out = findings(model, snapshot, armedRule([armed]));
    expect(statusOf(out, "armed")).toEqual(["unverified"]);
    expect(listed(out, "violated")).toEqual([
      "well-formed: two different terms share the path doc.armed",
    ]);
  });

  it("is observed when it declares reads the reader shares", () => {
    const { model, snapshot } = readBack([armed]);
    expect(statusOf(findings(model, snapshot, armedRule([armed])), "armed")).toEqual(["observed"]);
  });
});
