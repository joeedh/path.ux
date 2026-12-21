import { describe, expect, test } from "vitest";

import { buildModel } from "../../scripts/uxadapter/build";
import { buildKinds, DeclarationCheck } from "../../scripts/uxadapter/declare";
import type { Declarations } from "../../scripts/uxadapter/types";
import { appRead, goodDeclarations } from "./fixture";

/** Builds the fixture app with `decl`, and answers every error the check collected. */
function errorsOf(decl: Declarations): string[] {
  const check = new DeclarationCheck();
  const kinds = buildKinds(decl.kinds ?? [], check);
  buildModel({ ...appRead(), kinds }, decl, check);
  return check.errors;
}

describe("the check that hand declarations name real things", () => {
  test("every bad name is listed in one error", () => {
    const good = goodDeclarations();
    const bad: Declarations = {
      ...good,
      kinds: [
        { name: "Layer", lists: ["doc.layerz"], struct: "Layr" },
        { name: "Orphan", parent: "Nobody" },
        { name: "Brush", lists: ["tools.brushes"], struct: "Brush" },
      ],
      terms: [
        { path: "doc.activeLayr", kind: "Layer", shape: "ref", why: "typo" },
        { path: "tools.activeBrush", kind: "Brsh", shape: "ref", why: "no such kind" },
      ],
      families: [
        {
          scope    : "layerz",
          pattern  : "item:Layer/*",
          roles    : [],
          members  : "doc.nothing",
          command  : "layer.set_activ",
          memberArg: "id",
          selector : "[data-nothing]",
          note     : "",
        },
      ],
      handlers     : [{ scope: "layers", keys: ["Space"], note: "" }],
      controlWrites: [{ node: "layers/prop:doc.depth", writes: ["doc.height"], note: "" }],
      toolSorts    : [...good.toolSorts!, { tool: "app.gone", sort: "library only", why: "" }],
    };
    const check = new DeclarationCheck();
    buildModel({ ...appRead(), kinds: buildKinds(bad.kinds!, check) }, bad, check);

    expect(check.errors).toEqual([
      "the kind Orphan names the parent Nobody, which no kind declares",
      "the kind Layer names the struct Layr, which the data API does not map",
      "the kind Layer names the list doc.layerz, which the data API does not have",
      "the term tools.activeBrush names the kind Brsh, which no kind declares",
      "the term doc.activeLayr is declared by hand, and the data API has no such path",
      "keys are declared for the on_keydown of layers, which no editor of that scope has",
      "a view is read through tools.activeBrush, which is no term of the model",
      "writes are declared for the control layers/prop:doc.depth, which the app does not build",
      "the family layerz/item:Layer/* names the scope layerz, which no editor has",
      "the family layerz/item:Layer/* has the members doc.nothing, which is no term of the model",
      "the family layerz/item:Layer/* runs layer.set_activ, which no registry holds",
      "the family layerz/item:Layer/* selects [data-nothing], which matched nothing in any state",
      "the tool app.gone is sorted as library only, and no registry holds it",
    ]);
    expect(() => check.throwIfAny()).toThrow(
      /^the hand-written declarations name things the app does not have:\n- the kind Orphan/
    );
  });

  test("a clean set of declarations throws nothing", () => {
    expect(errorsOf(goodDeclarations())).toEqual([]);
  });
});

describe("the check that hand declarations fit the types they name", () => {
  test("names that exist but do not fit are refused, all in one list", () => {
    const good = goodDeclarations();
    const bad: Declarations = {
      ...good,
      // a list whose members are layers, declared as brushes
      kinds: [
        { name: "Layer", struct: "Layer" },
        { name: "RasterLayer", parent: "Layer", struct: "RasterLayer" },
        { name: "Brush", lists: ["tools.brushes", "doc.layers"], struct: "Brush" },
      ],
      terms: [
        ...good.terms!,
        { path: "tools.mode", kind: "Layer", shape: "ref", none: -1, why: "an enum" },
        { path: "doc.height", kind: "Layer", shape: "ordered-set", why: "a number" },
        { path: "doc.width", kind: "Layer", why: "a kind with no shape" },
      ],
      families: [
        { ...good.families![0], members: "doc.activeLayer", memberArg: "bogus" },
        { ...good.families![0], pattern: "row:Layer/*", command: "layer.set_active(id=*)" },
        {
          ...good.families![0],
          pattern: "brush:Layer/*",
          members: "tools.brushes",
          command: undefined,
        },
      ],
      controlWrites: [
        { node: "properties/prop:doc.height", writes: ["doc.width"], note: "read-only" },
        { node: "layers/cmd:app.undo()", writes: ["doc.height"], note: "a button" },
      ],
      keymapConditions: undefined,
    };
    const errors = errorsOf(bad);

    expect(errors).toEqual(
      expect.arrayContaining([
        "the kind Brush names the list doc.layers, whose members can be RasterLayer, which no kind under Brush stands for",
        "the term tools.mode is declared as an id, and its property is a EnumProperty, not an int",
        "the term doc.height is declared as a set, and its property is a IntProperty, not a list",
        "the term doc.width names a kind and no shape",
        "the family layers/item:Layer/* names the kind Layer, and its members doc.activeLayer are not a list of references",
        "the family layers/item:Layer/* passes the member as bogus, which layer.set_active has no input for",
        "the family layers/row:Layer/* runs layer.set_active(id=*); a family's command is a tool class path with no arguments",
        "the family layers/brush:Layer/* names the kind Layer, and its members tools.brushes are of the kind Brush",
        "the control properties/prop:doc.height is declared to write doc.width, which is read-only",
        "writes are declared for the control layers/cmd:app.undo(), which is neither a bound control nor an opener (a button)",
      ])
    );
  });
});
