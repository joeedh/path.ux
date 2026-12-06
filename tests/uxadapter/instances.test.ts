import { describe, expect, test } from "vitest";

import { buildModel } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { instanceId, instanceTermPath } from "../../scripts/uxadapter/instances";
import { type TermRead } from "../../scripts/uxadapter/types";
import { state } from "../../scripts/uxmodel/predicate";
import { bool, num } from "../../scripts/uxmodel/types";
import { appRead, goodDeclarations } from "./fixture";

// An editor shown in several areas, each area an instance of its scope with its own terms

const keyed = (path: string, type = num): TermRead => ({
  path,
  prop: "FloatProperty",
  type,
  keyed   : true,
  readOnly: true,
});

describe("instances of an editor", () => {
  const read = () => {
    const base = appRead();
    return {
      ...base,
      terms: [...base.terms, keyed("panels[n].zoom"), keyed("panels[n].pinned", bool)],
    };
  };

  test("a declared editor's scope is instanced, and its fields are terms of each instance", () => {
    const decl = {
      ...goodDeclarations(),
      instances: [{ scope: "layers", list: "panels", fields: ["zoom"], why: "each its own view" }],
    };
    const check = new DeclarationCheck();
    const { model, side } = buildModel(read(), decl, check);
    expect(check.errors).toEqual([]);
    expect(model.scopes.get("layers")?.instanced).toBe(true);
    expect(model.scopes.get("properties")?.instanced).toBeUndefined();
    expect(model.terms.get("panels[n].zoom")?.instanceOf).toBe("layers");
    // a field not declared stays keyed state, which the model leaves out
    expect(model.terms.has("panels[n].pinned")).toBe(false);
    expect(side.keyedTerms.map((t) => t.path)).toEqual(["panels[n].pinned"]);
  });

  test("a declared field the data API lacks, or an editor never read, fails the read", () => {
    const decl = {
      ...goodDeclarations(),
      instances: [
        { scope: "layers", list: "panels", fields: ["scroll"], why: "-" },
        { scope: "canvas", list: "panels", fields: ["zoom"], why: "-" },
      ],
    };
    const check = new DeclarationCheck();
    buildModel(read(), decl, check);
    expect(check.errors).toEqual([
      "the instance state panels[n].scroll of layers is declared, and the data API has no such path",
      "the scope canvas is declared instanced, and no editor of that name was read",
    ]);
  });

  test("an instance is named by its scope and area, and read through the list by area id", () => {
    expect(instanceId("canvas", 3)).toBe("canvas#3");
    expect(instanceTermPath(state("canvases[n].zoom", num), 3)).toBe("canvases[3].zoom");
  });
});
