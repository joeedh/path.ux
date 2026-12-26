import { describe, expect, test } from "vitest";

import * as entry from "../../scripts/uxmodel/index";

// path.ux/uxmodel is a curated list. A name added to it or taken off it fails here, so the change
// is a decision and not a side effect of editing a module behind the entry

const VALUES = [
  "DESKTOP",
  "DeclaredWrites",
  "QuietPressTrace",
  "QuietRefusal",
  "RestoringRows",
  "Selection",
  "TOUCH",
  "and",
  "changedPaths",
  "changedScopes",
  "check",
  "defineUxRules",
  "commandWritesId",
  "eq",
  "evalPred",
  "exclusiveGestureId",
  "handlerClaimsOf",
  "houseRules",
  "implId",
  "modelTerms",
  "nodeId",
  "nonEmpty",
  "predText",
  "profileId",
  "reportText",
  "rulesFor",
  "ruleSetOf",
  "rulesText",
  "schemaFromJSON",
  "schemaText",
  "slotRestored",
  "snapshotFromJSON",
  "termsOf",
  "toTouch",
  "traceFromJSON",
  "transformText",
  "transitionText",
];

describe("the path.ux/uxmodel entry", () => {
  test("holds exactly the listed values", () => {
    expect(Object.keys(entry).sort()).toEqual([...VALUES].sort());
  });

  test("gives the house rules and the protocols a consumer builds its rule set from", () => {
    expect(entry.houseRules.length).toBeGreaterThan(0);
    expect(typeof entry.rulesFor).toBe("function");
    expect(typeof entry.check).toBe("function");
  });
});
