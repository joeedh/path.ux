import { describe, expect, test } from "vitest";

import * as entry from "../../scripts/uxmodel/index";

// path.ux/uxmodel is a curated list. A name added to it or taken off it fails here, so the change
// is a decision and not a side effect of editing a module behind the entry

const VALUES = [
  "tooltipNamesHotkey",
  "termOf",
  "removalsUndoable",
  "refusalText",
  "refusalClears",
  "quietPress",
  "houseReviewRules",
  "hotkeyText",
  "distinctNames",
  "boundKeysHeld",
  "always",
  "and",
  "atLeast",
  "bool",
  "changedPaths",
  "changedScopes",
  "check",
  "commandWritesId",
  "contains",
  "DeclaredWrites",
  "defineUxRules",
  "DESKTOP",
  "enumOf",
  "eq",
  "evalPred",
  "exclusiveGestureId",
  "fact",
  "handlerClaimsOf",
  "houseRules",
  "implId",
  "is",
  "isEmpty",
  "kind",
  "memberOf",
  "Model",
  "modelTerms",
  "never",
  "nodeId",
  "nonEmpty",
  "not",
  "num",
  "oneOf",
  "optional",
  "or",
  "orderedSet",
  "predText",
  "profileId",
  "QuietPressTrace",
  "QuietRefusal",
  "ref",
  "reportText",
  "RestoringRows",
  "ruleSetOf",
  "rulesFor",
  "rulesText",
  "schemaFromJSON",
  "schemaText",
  "schemaToJSON",
  "scope",
  "Selection",
  "setOf",
  "slotRestored",
  "snapshotFromJSON",
  "state",
  "str",
  "termsOf",
  "toTouch",
  "TOUCH",
  "UNBUILT_RULE",
  "UNDECLARED_RULE",
  "traceFromJSON",
  "transformText",
  "transitionText",
  "unbuiltIn",
  "undeclaredIn",
  "undeclaredText",
  "variant",
  "within",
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
