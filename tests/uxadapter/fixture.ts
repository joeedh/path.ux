import { eq, type Pred, type Term } from "../../scripts/uxmodel/predicate";
import { enumOf, num, orderedSet, ref } from "../../scripts/uxmodel/types";
import { type AppRead } from "../../scripts/uxadapter/build";
import { buildKinds, DeclarationCheck } from "../../scripts/uxadapter/declare";
import type {
  AreaRead,
  CommandFacts,
  ControlRead,
  Declarations,
} from "../../scripts/uxadapter/types";

// a small app read by hand, for the model builder's tests: a Layers editor whose keymap
// follows a mode, a Properties editor with a read-only field and a brush list

export const button = (command: string): ControlRead => ({
  kind: "tool-button",
  command,
  shown: true,
  tag  : "button-x",
});

export const bound = (datapath: string, shown = true, undoable = false): ControlRead => ({
  kind: "bound",
  datapath,
  shown,
  tag: "numslider-x",
  undoable,
});

export function area(
  scope: string,
  areaId: number,
  controls: ControlRead[],
  extra: Partial<AreaRead> = {}
): AreaRead {
  return {
    scope,
    title: scope,
    areaId,
    keymaps  : [],
    onKeydown: false,
    controls,
    familyMatches: {},
    chrome       : { dock: 0, dockAdd: 0, page: 0, panel: 0, border: 0 },
    ...extra,
  };
}

const TOOLS: Record<string, readonly string[]> = {
  "app.undo"        : [],
  "layer.set_active": ["id"],
  "app.prop_set"    : ["dataPath", "value"],
  "app.unused"      : [],
};

export const facts = (id: string): CommandFacts => {
  const classPath = id.replace(/\(.*$/, "");
  const inputs = TOOLS[classPath];
  return inputs === undefined
    ? { id, classPath, registered: false }
    : {
        id,
        classPath,
        registered: true,
        name      : classPath,
        modal     : false,
        undoable  : true,
        hasCanRun : false,
        inputs,
      };
};

/** The app as two states, paint mode and shape mode, whose mode keymaps differ. */
export function appRead(): AppRead {
  const declared = buildKinds(goodDeclarations().kinds!, new DeclarationCheck());
  const layer = declared.get("Layer")!;
  const brush = declared.get("Brush")!;
  const panel = [
    bound("doc.width"),
    bound("doc.height"),
    bound("tools.brush.radius"),
    { kind: "list-box", datapath: "tools.brushes", shown: true, tag: "listbox-x", undoable: false },
  ] satisfies ControlRead[];
  const state = (name: string, mode: "paint" | "shape", value: number) => ({
    name,
    areas: [
      area("layers", 1, [button("app.undo()")], {
        keymaps      : [`mode.${mode}`, "layers.keymap"],
        familyMatches: { "layers/item:Layer/*": 2 },
      }),
      area("properties", 2, panel),
    ],
    keymaps: [
      { id: `mode.${mode}`, bindings: [{ chord: "B", command: "app.undo()" }] },
      { id: "layers.keymap", bindings: [{ chord: "ctrl+Z", command: "app.undo()" }] },
    ],
    values: {
      "tools.mode"       : value,
      "doc.width"        : 100,
      "doc.height"       : 80,
      "doc.layers"       : [1, 2],
      "doc.activeLayer"  : 2,
      "tools.brushes"    : [1, 2],
      "tools.activeBrush": 1,
    },
    issues : [],
  });
  return {
    states: [state("paint", "paint", 0), state("shape", "shape", 1)],
    menus: [
      {
        title     : "Edit",
        rows      : [{ written: "app.undo()", command: "app.undo()", label: "Undo" }],
        unreadable: [],
      },
    ],
    terms: [
      { path: "doc.width", prop: "IntProperty", type: num, keyed: false, readOnly: true },
      { path: "doc.height", prop: "IntProperty", type: num, keyed: false },
      { path: "doc.activeLayer", prop: "IntProperty", type: num, keyed: false },
      {
        path         : "doc.layers",
        prop         : "list",
        type         : orderedSet(ref(layer)),
        keyed        : false,
        memberStructs: ["RasterLayer"],
      },
      {
        path      : "tools.mode",
        prop      : "EnumProperty",
        type      : enumOf("ToolsMode", "PAINT", "SHAPE"),
        keyed     : false,
        enumValues: { PAINT: 0, SHAPE: 1 },
      },
      { path: "tools.activeBrush", prop: "IntProperty", type: num, keyed: false },
      { path: "tools.brush.radius", prop: "FloatProperty", type: num, keyed: false },
      {
        path         : "tools.brushes",
        prop         : "list",
        type         : orderedSet(ref(brush)),
        keyed        : false,
        memberStructs: ["Brush"],
      },
    ],
    kinds : declared,
    facts,
    registered  : Object.keys(TOOLS).sort(),
    structNames : new Set(["Layer", "RasterLayer", "Brush"]),
    otherEditors: false,
    hostNotes   : [],
  };
}

export function modeConditions(paint = "PAINT", shape = "SHAPE") {
  return (terms: ReadonlyMap<string, Term>): Record<string, Pred> => ({
    "mode.paint": eq(terms.get("tools.mode")!, paint),
    "mode.shape": eq(terms.get("tools.mode")!, shape),
  });
}

/** Declarations that name only what `appRead` has. */
export function goodDeclarations(): Declarations {
  return {
    kinds: [
      { name: "Layer", lists: ["doc.layers"], struct: "Layer" },
      { name: "RasterLayer", parent: "Layer", struct: "RasterLayer" },
      { name: "Brush", lists: ["tools.brushes"], struct: "Brush" },
    ],
    terms: [
      { path: "doc.activeLayer", kind: "Layer", shape: "ref", none: -1, why: "an id" },
      { path: "tools.activeBrush", kind: "Brush", shape: "ref", none: -1, why: "an id" },
    ],
    families: [
      {
        scope    : "layers",
        pattern  : "item:Layer/*",
        roles    : ["list-row"],
        members  : "doc.layers",
        command  : "layer.set_active",
        memberArg: "id",
        selector : "[data-layer-id]",
        note     : "a row",
      },
    ],
    conditionTerms  : { keymap: ["tools.mode"], presence: ["tools.mode"] },
    controlWrites: [
      { node: "properties/list:tools.brushes", writes: ["tools.activeBrush"], note: "setActive" },
    ],
    views: [{ through: "tools.activeBrush", views: ["tools.brush."], note: "the active brush" }],
    toolSorts: [
      { tool: "app.prop_set", sort: "run by bound widgets", why: "undoable widgets" },
      { tool: "app.unused", sort: "library only", why: "nothing runs it" },
    ],
    keymapConditions: modeConditions(),
  };
}
