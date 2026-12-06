import { describe, expect, test } from "vitest";

import { predText } from "../../scripts/uxmodel/predicate";
import { buildModel, type AppRead } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import type {
  ControlRead,
  Declarations,
  PathPreds,
  StateRead,
} from "../../scripts/uxadapter/types";
import { appRead, goodDeclarations } from "./fixture";

// the checks of declarations against the values each driven state recorded

function build(decl: Declarations, read: AppRead = appRead()) {
  const check = new DeclarationCheck();
  const built = buildModel(read, decl, check);
  return { ...built, errors: check.errors };
}

/** The fixture app with a radius slider built only in paint mode. */
function radiusInPaintOnly(): AppRead {
  const read = appRead();
  const states = read.states.map((s): StateRead => {
    if (s.name === "paint") {
      return s;
    }
    const [layers, properties] = s.areas;
    const controls = properties.controls.filter(
      (c: ControlRead) => c.datapath !== "tools.brush.radius"
    );
    return { ...s, areas: [layers, { ...properties, controls }] };
  });
  return { ...read, states };
}

const RADIUS = "properties/prop:tools.brush.radius";

describe("presence conditions", () => {
  const inPaint =
    (mode = "PAINT") =>
    (p: PathPreds) => [{ nodes: [RADIUS], when: p.eq("tools.mode", mode), why: "the paint tab" }];

  test("a control some states do not build needs a condition", () => {
    const { errors } = build(goodDeclarations(), radiusInPaintOnly());
    expect(errors).toEqual([
      `the control ${RADIUS} is present only in paint, and no condition says when`,
    ]);
  });

  test("a condition that agrees with every state is the node's presence", () => {
    const { errors, model, side } = build(
      { ...goodDeclarations(), presenceConditions: inPaint() },
      radiusInPaintOnly()
    );
    expect(errors).toEqual([]);
    const present = model.nodes.get(RADIUS)?.present;
    expect(present && predText(present)).toBe("tools.mode = PAINT");
    expect(model.nodes.get("properties/prop:doc.height")?.present).toBeUndefined();
    expect(side.issues).toEqual([]);
  });

  test("a condition that disagrees with a state fails", () => {
    const { errors } = build(
      { ...goodDeclarations(), presenceConditions: inPaint("SHAPE") },
      radiusInPaintOnly()
    );
    expect(errors).toEqual([
      `the control ${RADIUS} has the presence condition tools.mode = SHAPE, which is false in paint, where the control was present`,
      `the control ${RADIUS} has the presence condition tools.mode = SHAPE, which is true in shape, where the control was absent`,
    ]);
  });

  test("a condition may read only the terms allowed for its sort", () => {
    const decl: Declarations = {
      ...goodDeclarations(),
      presenceConditions: (p) => [
        {
          nodes: [RADIUS],
          when : p.and(p.eq("tools.mode", "PAINT"), p.eq("doc.width", 100)),
          why  : "a stray term",
        },
      ],
    };
    expect(build(decl, radiusInPaintOnly()).errors).toEqual([
      `the presence condition of ${RADIUS} reads doc.width, which is not among the terms allowed in presence conditions (tools.mode)`,
    ]);
  });

  test("controls never present together each keep their own condition, and raise no issue", () => {
    const read = radiusInPaintOnly();
    const states = read.states.map((s): StateRead => {
      if (s.name !== "paint") {
        return s;
      }
      const [layers, properties] = s.areas;
      const controls = properties.controls.filter((c) => c.datapath !== "doc.height");
      return { ...s, areas: [layers, { ...properties, controls }] };
    });
    const decl: Declarations = {
      ...goodDeclarations(),
      presenceConditions: (p) => [
        { nodes: [RADIUS], when: p.eq("tools.mode", "PAINT"), why: "paint" },
        { nodes: ["properties/prop:doc.height"], when: p.eq("tools.mode", "SHAPE"), why: "shape" },
      ],
    };
    const { errors, model, side } = build(decl, { ...read, states });
    expect(errors).toEqual([]);
    expect(side.issues).toEqual([]);
    const height = model.nodes.get("properties/prop:doc.height")?.present;
    expect(height && predText(height)).toBe("tools.mode = SHAPE");
  });

  test("a condition that reads a path the model lacks fails the read", () => {
    const decl: Declarations = {
      ...goodDeclarations(),
      presenceConditions: (p) => [{ nodes: [RADIUS], when: p.eq("tools.gone", 1), why: "" }],
    };
    expect(build(decl, radiusInPaintOnly()).errors).toContain(
      "a presence condition reads tools.gone, which is no term of the model"
    );
  });
});

describe("invariants", () => {
  const activeIsLayer = (p: PathPreds) => [
    {
      id   : "active-layer",
      holds: p.memberOf("doc.activeLayer", "doc.layers"),
      why  : "the active layer is a layer",
    },
  ];

  test("an invariant every state keeps is a guarantee of the model", () => {
    const { errors, model, side } = build({ ...goodDeclarations(), invariants: activeIsLayer });
    expect(errors).toEqual([]);
    expect(model.guarantees.map((g) => g.id)).toEqual(["active-layer"]);
    expect(side.invariants).toEqual([
      {
        id  : "active-layer",
        text: "doc.activeLayer in doc.layers",
        why : "the active layer is a layer",
      },
    ]);
  });

  test("an invariant a state breaks fails the build", () => {
    const decl: Declarations = {
      ...goodDeclarations(),
      invariants: (p) => [{ id: "no-layers", holds: p.isEmpty("doc.layers"), why: "false" }],
    };
    expect(build(decl).errors).toEqual([
      "the invariant no-layers, doc.layers is empty, is false in paint",
      "the invariant no-layers, doc.layers is empty, is false in shape",
    ]);
  });
});

describe("id terms and family counts", () => {
  test("an id term must hold a member of its kind's list, or none", () => {
    const decl: Declarations = {
      ...goodDeclarations(),
      terms: [
        ...goodDeclarations().terms!,
        { path: "doc.height", kind: "Layer", shape: "ref", none: -1, why: "not an id" },
      ],
    };
    expect(build(decl).errors).toEqual([
      "the term doc.height is declared an id of Layer, and in paint it holds 80, which is no member of doc.layers",
      "the term doc.height is declared an id of Layer, and in shape it holds 80, which is no member of doc.layers",
    ]);
  });

  test("a family must match once per member in every state", () => {
    const read = appRead();
    const states = read.states.map((s, i): StateRead =>
      i === 0 ? s : { ...s, values: { ...s.values, "doc.layers": [1, 2, 3] } }
    );
    expect(build(goodDeclarations(), { ...read, states }).errors).toEqual([
      "the family layers/item:Layer/* selects [data-layer-id], which matched 2 in shape, where doc.layers has 3 members in 1 areas",
    ]);
  });
});

describe("what the caller leaves out or adds", () => {
  test("a path not modelled stays out of the terms, with its values by state", () => {
    const decl = { ...goodDeclarations(), notModelled: [{ path: "doc.height", why: "derived" }] };
    const { errors, model, side } = build(decl);
    expect(errors).toEqual([]);
    expect(model.terms.has("doc.height")).toBe(false);
    expect(side.notModelled).toEqual([
      { path: "doc.height", why: "derived", values: { paint: 80, shape: 80 } },
    ]);
    expect(build({ ...decl, notModelled: [{ path: "doc.depth", why: "" }] }).errors).toEqual([
      "doc.depth is declared not modelled, and the data API has no such path",
    ]);
  });

  test("a tool declared to finish later is asynchronous, and one not declared is unknown", () => {
    const decl = {
      ...goodDeclarations(),
      finishesLater: [{ tool: "app.undo", why: "queues its work" }],
    };
    const { model, side } = build(decl);
    expect(model.commands.get("app.undo()")?.asynchronous).toBe(true);
    expect(side.finishesLater).toEqual({ "app.undo": "queues its work" });
    expect(
      build(goodDeclarations()).model.commands.get("app.undo()")?.asynchronous
    ).toBeUndefined();
  });

  test("each editor's keymaps are kept by state, in the order it returned them", () => {
    const { side } = build(goodDeclarations());
    expect(side.chainsByState.layers).toEqual({
      paint: ["mode.paint", "layers.keymap"],
      shape: ["mode.shape", "layers.keymap"],
    });
  });

  test("chrome is counted by scope and state, and each sort drawn is listed as undescribed", () => {
    const read = appRead();
    const states = read.states.map((s): StateRead => ({
      ...s,
      areas       : s.areas.map((a) => ({ ...a, chrome: { ...a.chrome, dock: 1, dockAdd: 1 } })),
      screenChrome: { dock: 0, dockAdd: 0, page: 0, panel: 0, border: 3 },
    }));
    const { side } = build(goodDeclarations(), { ...read, states });
    expect(side.chrome.screen.paint.border).toBe(3);
    expect(side.chrome.layers.shape).toEqual({ dock: 1, dockAdd: 1, page: 0, panel: 0, border: 0 });
    expect(side.undescribed.map((u) => u.control)).toEqual([
      "layers/dock:*",
      "layers/dockAdd:*",
      "properties/dock:*",
      "properties/dockAdd:*",
      "screen/border:*",
    ]);
  });

  test("a stray condition term on a keymap is refused too", () => {
    const decl: Declarations = {
      ...goodDeclarations(),
      keymapConditions: (p) => ({
        "mode.paint": p.and(p.eq("tools.mode", "PAINT"), p.nonEmpty("doc.layers")),
        "mode.shape": p.eq("tools.mode", "SHAPE"),
      }),
    };
    expect(build(decl).errors).toEqual([
      "the keymap condition of mode.paint reads doc.layers, which is not among the terms allowed in keymap conditions (tools.mode)",
    ]);
  });
});
