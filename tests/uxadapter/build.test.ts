import { describe, expect, test } from "vitest";

import { buildModel } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { mergeControls, mergeOrder } from "../../scripts/uxadapter/merge";
import type { StateRead } from "../../scripts/uxadapter/types";
import { appRead, area, bound, button, goodDeclarations, modeConditions } from "./fixture";

const state = (name: string, areas: StateRead["areas"]): StateRead => ({
  name,
  areas,
  keymaps: [],
  values : {},
  issues : [],
});

describe("merging controls over states", () => {
  test("a control records the states it was built and shown in, and the areas it was in", () => {
    const states = [
      state("paint", [area("canvas", 1, [button("app.undo()")])]),
      state("shape", [area("canvas", 1, [button("app.undo()"), bound("tools.tool[RECT]", false)])]),
      state("two canvases", [
        area("canvas", 1, [button("app.undo()")]),
        area("canvas", 7, [button("app.undo()")]),
      ]),
    ];
    const merged = new Map(mergeControls(states).map((c) => [`${c.scope}/${c.key}`, c]));

    const undo = merged.get("canvas/cmd:app.undo()")!;
    expect([...undo.builtIn]).toEqual(["paint", "shape", "two canvases"]);
    expect([...undo.areaIds]).toEqual([1, 7]);

    const rect = merged.get("canvas/prop:tools.tool[RECT]")!;
    expect([...rect.builtIn]).toEqual(["shape"]);
    expect([...rect.shownIn]).toEqual([]);
  });

  test("two controls with one key in one area are told apart by number", () => {
    const states = [state("s", [area("panel", 1, [bound("doc.width"), bound("doc.width")])])];
    expect(mergeControls(states).map((c) => c.key)).toEqual(["prop:doc.width", "prop:doc.width#2"]);
  });

  test("a control bound by a member's id is one control over every member", () => {
    const states = [
      state("a", [area("panel", 1, [bound("doc.shapes[3].x1")])]),
      state("b", [area("panel", 1, [bound("doc.shapes[9].x1")])]),
    ];
    const [only, ...rest] = mergeControls(states);
    expect(rest).toEqual([]);
    expect(only.key).toBe("prop:doc.shapes[n].x1");
    expect([...only.datapaths]).toEqual(["doc.shapes[3].x1", "doc.shapes[9].x1"]);
  });

  test("keymap orders merge into one that keeps each", () => {
    const paintThenOwn = ["paint", "own"];
    const shapeThenOwn = ["shape", "own"];
    expect(mergeOrder([paintThenOwn, shapeThenOwn])).toEqual(["paint", "shape", "own"]);
    expect(
      mergeOrder([
        ["a", "c"],
        ["b", "c"],
        ["a", "b"],
      ])
    ).toEqual(["a", "b", "c"]);
  });
});

describe("building the model", () => {
  test("every route of a command is in it, and each unrouted tool carries its sort", () => {
    const check = new DeclarationCheck();
    const { model, side } = buildModel(appRead(), goodDeclarations(), check);

    expect(check.errors).toEqual([]);
    expect(model.problems).toEqual([]);
    expect(side.issues).toEqual([]);
    const vias = model.routes.filter((r) => r.command === "app.undo()").map((r) => r.via);
    expect(vias.sort()).toEqual(["button", "hotkey", "hotkey", "hotkey", "menu"]);
    expect(model.commands.has("app.unused()")).toBe(false);
    expect(side.unrouted).toEqual([
      { tool: "app.prop_set", sort: "run by bound widgets", why: "undoable widgets" },
      { tool: "app.unused", sort: "library only", why: "nothing runs it" },
    ]);
  });

  test("an unsorted tool with no route is an issue, unless the library sorts it", () => {
    const decl = { ...goodDeclarations(), toolSorts: [] };
    const { side } = buildModel(appRead(), decl, new DeclarationCheck());
    expect(side.unrouted.map((u) => u.tool)).toEqual(["app.prop_set", "app.unused"]);
    // app.prop_set is one of path.ux's own tools, which the library sorts by default
    expect(side.unrouted[0]).toMatchObject({ tool: "app.prop_set", sort: "run by bound widgets" });
    expect(side.issues).toEqual([
      "the tool app.unused is registered, no route names it, and no sort says why",
    ]);
  });

  test("a sort the caller declares replaces the library's for the same tool", () => {
    const decl = {
      ...goodDeclarations(),
      toolSorts: [
        { tool: "app.prop_set", sort: "library only" as const, why: "this app's own reason" },
        { tool: "app.unused", sort: "library only" as const, why: "nothing runs it" },
      ],
    };
    const { side } = buildModel(appRead(), decl, new DeclarationCheck());
    expect(side.unrouted[0]).toEqual({
      tool: "app.prop_set",
      sort: "library only",
      why : "this app's own reason",
    });
  });

  test("a control on a read-only property writes nothing", () => {
    const { model, side } = buildModel(appRead(), goodDeclarations(), new DeclarationCheck());
    const width = model.nodes.get("properties/prop:doc.width")!;
    expect(width.writes).toEqual([]);
    expect(width.roles).toEqual(["display"]);
    expect(side.readOnlyTerms).toEqual(["doc.width"]);
    expect(side.writeMode["properties/prop:doc.width"]).toBeUndefined();
    expect(model.nodes.get("properties/prop:doc.height")?.writes?.map((t) => t.path)).toEqual([
      "doc.height",
    ]);
  });

  test("a control declared by hand to write nothing keeps its empty list", () => {
    const decl = {
      ...goodDeclarations(),
      controlWrites    : [{ node: "properties/prop:doc.height", writes: [], note: "shows only" }],
      controlSideWrites: { terms: ["doc.width"], note: "a derived flag" },
    };
    const { model } = buildModel(appRead(), decl, new DeclarationCheck());
    expect(model.nodes.get("properties/prop:doc.height")?.writes).toEqual([]);
  });

  test("a keyed or unfit bound control declares no writes, not an empty list", () => {
    const read = appRead();
    const panel = read.states[0].areas[1];
    const more = {
      ...panel,
      controls: [...panel.controls, bound("doc.shapes[3].x1"), bound("doc.nothing")],
    };
    const states = [{ ...read.states[0], areas: [read.states[0].areas[0], more] }];
    const { model, side } = buildModel(
      { ...read, states },
      goodDeclarations(),
      new DeclarationCheck()
    );
    expect(side.unfit.map((u) => u.example)).toEqual([
      "properties/prop:doc.shapes[n].x1 bound to doc.shapes[3].x1",
      "properties/prop:doc.nothing bound to doc.nothing",
    ]);
    expect(model.nodes.get("properties/prop:doc.shapes[n].x1")?.writes).toBeUndefined();
    expect(model.nodes.get("properties/prop:doc.nothing")?.writes).toBeUndefined();
  });

  test("a write of a selecting term also writes the terms read through it", () => {
    const { model, side } = buildModel(appRead(), goodDeclarations(), new DeclarationCheck());
    const list = model.nodes.get("properties/list:tools.brushes")!;
    expect(list.writes?.map((t) => t.path)).toEqual(["tools.activeBrush", "tools.brush.radius"]);
    expect(side.views).toEqual([
      { through: "tools.activeBrush", terms: ["tools.brush.radius"], note: "the active brush" },
    ]);
  });

  test("a side write is added to every control that writes, and to no other", () => {
    const check = new DeclarationCheck();
    const decl = {
      ...goodDeclarations(),
      controlSideWrites: { terms: ["doc.width", "doc.nothing"], note: "a derived flag" },
    };
    const { model } = buildModel(appRead(), decl, check);
    const writes = (id: string) => model.nodes.get(id)?.writes?.map((t) => t.path);
    expect(writes("properties/prop:doc.height")).toEqual(["doc.height", "doc.width"]);
    expect(writes("properties/list:tools.brushes")).toEqual([
      "tools.activeBrush",
      "tools.brush.radius",
      "doc.width",
    ]);
    expect(writes("properties/prop:doc.width")).toEqual([]);
    expect(check.errors).toEqual([
      "every control is declared to write doc.nothing too, which is no term of the model",
    ]);
  });

  test("how each bound control's write reaches the app is recorded", () => {
    const read = appRead();
    const undoable = { ...read.states[0].areas[1], controls: [bound("doc.height", true, true)] };
    const states = [{ ...read.states[0], areas: [read.states[0].areas[0], undoable] }];
    const { side } = buildModel({ ...read, states }, goodDeclarations(), new DeclarationCheck());
    expect(side.writeMode["properties/prop:doc.height"]).toMatchObject({
      undoable: true,
      runs    : "app.prop_set",
    });

    const direct = buildModel(appRead(), goodDeclarations(), new DeclarationCheck()).side;
    expect(direct.writeMode["properties/list:tools.brushes"]).toMatchObject({ undoable: false });
    expect(direct.writeMode["properties/list:tools.brushes"].runs).toBeUndefined();
  });

  test("a family runs its tool by class path, with the member's input beside it", () => {
    const { model, side } = buildModel(appRead(), goodDeclarations(), new DeclarationCheck());
    expect(model.families.map((f) => [f.pattern, f.command])).toEqual([
      ["item:Layer/*", "layer.set_active"],
    ]);
    expect(model.commands.has("layer.set_active")).toBe(true);
    expect(side.familyCommands).toEqual({
      "layers/item:Layer/*": { command: "layer.set_active", memberArg: "id" },
    });
    expect(side.requiresLater).toEqual({});
  });

  test("a family whose press has a condition the model cannot hold gets no command", () => {
    const good = goodDeclarations();
    const decl = {
      ...good,
      families: [{ ...good.families![0], requiresLater: "the active row runs nothing" }],
    };
    const { model, side } = buildModel(appRead(), decl, new DeclarationCheck());
    expect(model.families.map((f) => [f.pattern, f.command])).toEqual([
      ["item:Layer/*", undefined],
    ]);
    expect(model.commands.has("layer.set_active")).toBe(false);
    expect(side.familyCommands).toEqual({
      "layers/item:Layer/*": { command: "layer.set_active", memberArg: "id" },
    });
    expect(side.requiresLater).toEqual({ "layers/item:Layer/*": "the active row runs nothing" });
    expect(side.unrouted.map((u) => u.tool)).toContain("layer.set_active");
  });

  test("an undescribed control stays out of the model and is listed", () => {
    const read = appRead();
    const matched = read.states.map((s) => ({
      ...s,
      areas: s.areas.map((a) => ({
        ...a,
        familyMatches: { ...a.familyMatches, "layers/open:Layer/*": 1 },
      })),
    }));
    const decl = {
      ...goodDeclarations(),
      undescribed: [
        { scope: "layers", name: "open:Layer/*", selector: "[data-open]", why: "only some" },
      ],
    };
    const { model, side } = buildModel({ ...read, states: matched }, decl, new DeclarationCheck());
    expect(model.families.map((f) => f.pattern)).toEqual(["item:Layer/*"]);
    expect(side.undescribed).toEqual([
      { control: "layers/open:Layer/*", selector: "[data-open]", why: "only some" },
    ]);
  });
});

describe("keymaps returned in only some states", () => {
  test("a condition that agrees with every state is the keymap's when", () => {
    const check = new DeclarationCheck();
    const { model } = buildModel(appRead(), goodDeclarations(), check);
    expect(check.errors).toEqual([]);
    expect(model.keymaps.get("mode.paint")?.when).toMatchObject({ op: "eq", value: "PAINT" });
    expect(model.keymaps.get("layers.keymap")?.when).toBeUndefined();
  });

  test("a condition that disagrees with what a state returned fails", () => {
    const check = new DeclarationCheck();
    const decl = { ...goodDeclarations(), keymapConditions: modeConditions("SHAPE", "PAINT") };
    buildModel(appRead(), decl, check);
    expect(check.errors).toEqual([
      "the keymap mode.paint has the condition tools.mode = SHAPE, which is false in paint, and layers returned it",
      "the keymap mode.paint has the condition tools.mode = SHAPE, which is true in shape, and layers did not return it",
      "the keymap mode.shape has the condition tools.mode = PAINT, which is true in paint, and layers did not return it",
      "the keymap mode.shape has the condition tools.mode = PAINT, which is false in shape, and layers returned it",
    ]);
  });

  test("a condition for a keymap no editor returned fails", () => {
    const check = new DeclarationCheck();
    const conditions = modeConditions();
    const decl = {
      ...goodDeclarations(),
      keymapConditions: (p: Parameters<typeof conditions>[0]) => ({
        ...conditions(p),
        "mode.gone": conditions(p)["mode.paint"],
      }),
    };
    buildModel(appRead(), decl, check);
    expect(check.errors).toEqual([
      "a keymap condition names the keymap mode.gone, which the app does not have",
    ]);
  });

  test("a keymap with no condition fails rather than reading as always live", () => {
    const check = new DeclarationCheck();
    const decl = { ...goodDeclarations(), keymapConditions: undefined };
    buildModel(appRead(), decl, check);
    expect(check.errors).toEqual([
      "layers returns the keymap mode.paint only in paint, and no condition says when",
      "layers returns the keymap mode.shape only in shape, and no condition says when",
    ]);
  });
});

describe("a machine's unreadable notes", () => {
  test("go to the side table, each named by its machine", () => {
    const decl = {
      ...goodDeclarations(),
      machines: [
        { id: "drag", initial: "idle", transitions: () => [], unreadable: ["a second finger"] },
      ],
    };
    const { side } = buildModel(appRead(), decl, new DeclarationCheck());
    expect(side.unreadable).toContainEqual({ where: "the machine drag", why: "a second finger" });
  });
});
