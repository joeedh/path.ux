import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import {
  ToolOp,
  UIBase,
  clearPathWatchers,
  flushPathNotifications,
  type ContextLike,
  type DataAPI,
} from "path.ux";

import { setPathValueUndo } from "../../scripts/core/base/ui_base_datapath";
import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import { CanvasEditor } from "../../paint/editors/canvas/canvas_editor";
import { PhoneMainBar } from "../../paint/editors/phone/main_bar";
import { RasterLayer, VectorLayer } from "../../paint/model/layer";
import { makeShape, ShapeTypes } from "../../paint/model/shape";
import { ToolModes } from "../../paint/model/toolsettings";

// For each term of the paint app's model, one write of each kind, and whether a watcher on the
// term heard it through path.ux's own watching (C9). The result is kept as a golden view; set
// UPDATE_VIEWS=1 to rewrite it

const VIEWS = join(process.cwd(), "tests/uxadapter/views");
const VIEW = join(VIEWS, "paint.notification.txt");

type Kind = "widget" | "tool" | "undo" | "raw";
const KINDS: Kind[] = ["widget", "tool", "undo", "raw"];

/** An undoable step that changes and notifies nothing, so the toolstack's own notice is all. */
class StepOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return { toolpath: "notification.step", uiname: "Step", inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {}
  exec() {}
}
if (!ToolOp.isRegistered(StepOp as never)) {
  ToolOp.register(StepOp as never);
}

class Fixture {
  readonly state = new PaintAppState();
  readonly ctx = this.state.ctx as unknown as ContextLike;
  canvas: CanvasEditor | undefined;

  get api() {
    return this.state.api as unknown as DataAPI;
  }
  get doc() {
    return this.state.doc;
  }
  get tools() {
    return this.state.tools;
  }

  async run(path: string) {
    await this.api.execTool(this.ctx as never, path);
  }

  async step() {
    await this.state.toolstack.execTool(this.ctx, new StepOp());
  }

  /** Writes as a bound widget does by default: through `app.prop_set`. */
  async widget(path: string, value: unknown) {
    const widget = { _id: 1, pathUndoGen: 0, ctx: this.ctx, getAttribute: () => null };
    Object.assign(widget, { pathSocketUpdate() {} });
    await setPathValueUndo(widget as unknown as UIBase, this.ctx, path, value);
  }

  /** A raster layer added on top, without making it active. */
  rasterOnTop() {
    const layer = this.doc.makeRasterLayer();
    this.doc.layers.push(layer);
    return layer;
  }

  /** A vector layer on top, active, holding three shapes side by side, in shape mode. */
  vectorWithShapes() {
    this.tools.mode = ToolModes.SHAPE;
    const layer = this.doc.makeVectorLayer();
    this.doc.layers.push(layer);
    this.doc.setActiveLayer(layer.id);
    return [0, 1, 2].map((i) => {
      const shape = makeShape(ShapeTypes.RECT, this.doc.newId(), i * 20, 0, i * 20 + 10, 10);
      layer.insertShape(shape);
      return shape.id;
    });
  }

  /** A canvas editor that is never shown, listed in a screen of its own. */
  withCanvas() {
    const canvas = UIBase.createElement(CanvasEditor.define().tagname) as CanvasEditor;
    this.state.screen = { sareas: [{ editors: [canvas] }] } as unknown as typeof this.state.screen;
    canvas.ctx = this.state.ctx as never;
    this.canvas = canvas;
    return canvas;
  }
}

interface Row {
  term: string;
  /** The datapath a row watches, for a term whose path has an `[n]` to fill in. */
  watch?: (fx: Fixture) => string;
  prep?: (fx: Fixture) => void | Promise<void>;
  widget?: (fx: Fixture) => Promise<void>;
  tool?: (fx: Fixture) => Promise<void>;
  /** Writes that leave the term as it was, and are left out: the tool kept only for its undo. */
  skip?: Kind[];
  raw?: { how: string; run: (fx: Fixture) => void };
}

const activeId = (fx: Fixture) => fx.doc.activeLayer;
/** The stand-in sheets of each fixture the phone.sheet row builds. */
const phoneSheets = new WeakMap<Fixture, { open: string | undefined }>();
const BRUSH = "tools.brush.";

const ROWS: Row[] = [
  {
    term: "activeLayer.isBottom",
    prep: (fx) => void fx.rasterOnTop(),
    tool: (fx) => fx.run("layer.move(dir=1)"),
    raw : { how: "doc.setActiveLayer", run: (fx) => fx.doc.setActiveLayer(fx.doc.layers[1].id) },
  },
  {
    term: "activeLayer.isTop",
    prep: (fx) => void fx.rasterOnTop(),
    tool: (fx) => fx.run("layer.move(dir=1)"),
    raw : { how: "doc.setActiveLayer", run: (fx) => fx.doc.setActiveLayer(fx.doc.layers[1].id) },
  },
  {
    term: "activeLayer.isVector",
    tool: (fx) => fx.run("layer.add(type='VECTOR')"),
    raw: {
      how: "doc.setActiveLayer",
      run: (fx) => {
        const layer = fx.doc.makeVectorLayer();
        fx.doc.layers.push(layer);
        fx.doc.setActiveLayer(layer.id);
      },
    },
  },
  {
    term  : "activeLayer.locked",
    widget: (fx) => fx.widget(`doc.layers[${activeId(fx)}].locked`, true),
    raw   : { how: "layer.locked =", run: (fx) => void (fx.doc.active!.locked = true) },
  },
  {
    term: "activeLayer.isEmpty",
    prep: (fx) => {
      const layer = fx.doc.active as RasterLayer;
      layer.pixels[3] = 255;
      layer.markDirty({ x1: 0, y1: 0, x2: 1, y2: 1 });
    },
    tool: (fx) => fx.run("layer.clear()"),
    raw: {
      how: "layer.pixels.fill (then markAllDirty)",
      run: (fx) => {
        const layer = fx.doc.active as RasterLayer;
        layer.pixels.fill(0);
        layer.markAllDirty(fx.doc.width, fx.doc.height);
      },
    },
  },
  {
    term  : "activeLayer.visible",
    widget: (fx) => fx.widget(`doc.layers[${activeId(fx)}].visible`, false),
    raw   : { how: "layer.visible =", run: (fx) => void (fx.doc.active!.visible = false) },
  },
  {
    term: "activeLayer.selectionAtTop",
    prep: (fx) => {
      const ids = fx.vectorWithShapes();
      fx.doc.setSelection([ids[2]], ids[2]);
    },
    tool: (fx) => fx.run("shape.order(dir=-1)"),
    raw : { how: "doc.setSelection", run: (fx) => fx.doc.setSelection([fx.doc.allShapes[0].id]) },
  },
  {
    term: "activeLayer.selectionAtBottom",
    prep: (fx) => {
      const ids = fx.vectorWithShapes();
      fx.doc.setSelection([ids[0]], ids[0]);
    },
    tool: (fx) => fx.run("shape.order(dir=1)"),
    raw : { how: "doc.setSelection", run: (fx) => fx.doc.setSelection([fx.doc.allShapes[2].id]) },
  },
  {
    term: "activeLayer.shapes",
    prep: (fx) => void fx.vectorWithShapes(),
    tool: (fx) => fx.run("shape.add(x1=100 y1=100 x2=150 y2=150)"),
    raw: {
      how: "layer.insertShape",
      run: (fx) =>
        (fx.doc.active as VectorLayer).insertShape(
          makeShape(ShapeTypes.RECT, fx.doc.newId(), 0, 0, 5, 5)
        ),
    },
  },
  {
    term  : "brushAtLargest",
    prep  : (fx) => void (fx.tools.brush.radius = 250),
    widget: (fx) => fx.widget(`${BRUSH}radius`, 256),
    tool  : (fx) => fx.run("brush.step_radius(dir=1)"),
    raw   : { how: "brush.radius =", run: (fx) => void (fx.tools.brush.radius = 256) },
  },
  {
    term  : "brushAtSmallest",
    prep  : (fx) => void (fx.tools.brush.radius = 2),
    widget: (fx) => fx.widget(`${BRUSH}radius`, 1),
    tool  : (fx) => fx.run("brush.step_radius(dir=-1)"),
    raw   : { how: "brush.radius =", run: (fx) => void (fx.tools.brush.radius = 1) },
  },
  {
    term: "doc.activeLayer",
    prep: (fx) => void fx.rasterOnTop(),
    tool: (fx) => fx.run(`layer.set_active(id=${fx.doc.layers[1].id})`),
    raw : { how: "doc.setActiveLayer", run: (fx) => fx.doc.setActiveLayer(fx.doc.layers[1].id) },
  },
  {
    term: "doc.activeShape",
    prep: (fx) => void fx.vectorWithShapes(),
    tool: (fx) => fx.run("shape.add(x1=100 y1=100 x2=150 y2=150)"),
    raw: {
      how: "doc.setSelection",
      run: (fx) => fx.doc.setSelection([fx.doc.allShapes[1].id], fx.doc.allShapes[1].id),
    },
  },
  {
    term: "doc.height",
    raw : { how: "doc.height = (no write in the app)", run: (fx) => void (fx.doc.height = 300) },
  },
  {
    term: "doc.width",
    raw : { how: "doc.width = (no write in the app)", run: (fx) => void (fx.doc.width = 300) },
  },
  {
    term: "doc.layers",
    tool: (fx) => fx.run("layer.add(type='RASTER')"),
    raw : { how: "doc.layers.push", run: (fx) => void fx.rasterOnTop() },
  },
  {
    term: "doc.selection",
    prep: (fx) => void fx.vectorWithShapes(),
    tool: (fx) => fx.run("shape.select_all()"),
    raw : { how: "doc.setSelection", run: (fx) => fx.doc.setSelection([fx.doc.allShapes[0].id]) },
  },
  {
    term: "doc.shapes",
    prep: (fx) => void fx.vectorWithShapes(),
    tool: (fx) => fx.run("shape.add(x1=100 y1=100 x2=150 y2=150)"),
    raw: {
      how: "layer.insertShape",
      run: (fx) =>
        (fx.doc.active as VectorLayer).insertShape(
          makeShape(ShapeTypes.RECT, fx.doc.newId(), 0, 0, 5, 5)
        ),
    },
  },
  {
    term: "doc.unsaved",
    tool: (fx) => fx.run("layer.add(type='RASTER')"),
    // an undo marks the document too, so it leaves the flag set
    skip: ["undo"],
    raw : { how: "doc.edited =", run: (fx) => void (fx.doc.edited = true) },
  },
  {
    term: "lastRefusal",
    raw : { how: "state.showRefusal", run: (fx) => fx.state.showRefusal("nothing is selected") },
  },
  {
    term: "phone.sheet",
    prep: (fx) => {
      // a main bar never shown, whose sheets are only their open name
      const sheets = { open: undefined as string | undefined };
      phoneSheets.set(fx, sheets);
      const bar = Object.assign(Object.create(PhoneMainBar.prototype) as PhoneMainBar, {
        _sheets: sheets,
      });
      fx.state.screen = { sareas: [{ editors: [bar] }] } as unknown as typeof fx.state.screen;
    },
    raw: {
      how: "a sheet opened (PhoneSheets)",
      run: (fx) => void (phoneSheets.get(fx)!.open = "layers"),
    },
  },
  {
    term: "saveRunning",
    raw: {
      how: "state.saveRunning = (as app.save does)",
      run: (fx) => void (fx.state.saveRunning = true),
    },
  },
  {
    term  : "tools.activeBrush",
    widget: (fx) => fx.widget("tools.activeBrush", fx.tools.brushes[1].id),
    tool  : (fx) => fx.run("brush.add()"),
    raw: {
      how: "tools.activeBrush =",
      run: (fx) => void (fx.tools.activeBrush = fx.tools.brushes[1].id),
    },
  },
  ...(
    [
      ["name", "Soft"],
      ["radius", 40],
      ["spacing", 0.5],
      ["strength", 0.25],
      ["type", 1],
    ] as const
  ).map(([field, value]): Row => ({
    term  : `${BRUSH}${field}`,
    // the panel binds the active brush's fields by its id (F19)
    widget: (fx) => fx.widget(`tools.brushes[${fx.tools.activeBrush}].${field}`, value),
    ...(field === "radius" && { tool: (fx: Fixture) => fx.run("brush.step_radius(dir=1)") }),
    raw: {
      how: `brush.${field} =`,
      run: (fx) => void Object.assign(fx.tools.brush, { [field]: value }),
    },
  })),
  {
    term: "tools.brushes",
    tool: (fx) => fx.run("brush.add()"),
    raw : { how: "tools.addBrush", run: (fx) => void fx.tools.addBrush("Extra", 0) },
  },
  {
    term  : "tools.mode",
    widget: (fx) => fx.widget("tools.mode", ToolModes.SHAPE),
    tool  : (fx) => fx.run("toolmode.set(mode='SHAPE')"),
    raw   : { how: "tools.mode =", run: (fx) => void (fx.tools.mode = ToolModes.SHAPE) },
  },
  {
    term  : "tools.shapeTool",
    widget: (fx) => fx.widget("tools.shapeTool", 1),
    tool  : (fx) => fx.run("toolmode.set_shape_tool(tool='RECT')"),
    raw   : { how: "tools.shapeTool =", run: (fx) => void (fx.tools.shapeTool = 1) },
  },
  {
    term  : "tools.strokeWidth",
    widget: (fx) => fx.widget("tools.strokeWidth", 7),
    raw   : { how: "tools.strokeWidth =", run: (fx) => void (fx.tools.strokeWidth = 7) },
  },
  {
    term  : "tools.useFill",
    widget: (fx) => fx.widget("tools.useFill", false),
    raw   : { how: "tools.useFill =", run: (fx) => void (fx.tools.useFill = false) },
  },
  {
    term  : "tools.useStroke",
    widget: (fx) => fx.widget("tools.useStroke", false),
    raw   : { how: "tools.useStroke =", run: (fx) => void (fx.tools.useStroke = false) },
  },
  {
    term  : "settings.brushUndo",
    widget: (fx) => fx.widget("settings.brushUndo", true),
    raw   : { how: "settings.brushUndo =", run: (fx) => void (fx.state.settings.brushUndo = true) },
  },
  {
    term  : `${BRUSH}colorText`,
    widget: (fx) => fx.widget(`tools.brushes[${fx.tools.activeBrush}].color`, [1, 0, 0, 1]),
    raw: {
      how: "brush.color.load",
      run: (fx) => void fx.tools.brush.color.loadXYZW(1, 0, 0, 1),
    },
  },
  {
    term  : `${BRUSH}falloffText`,
    widget: (fx) => {
      const curve = fx.tools.brush.falloff.copy();
      curve.setGenerator("guassian");
      return fx.widget(`tools.brushes[${fx.tools.activeBrush}].falloff`, curve);
    },
    raw: {
      how: "brush.falloff.setGenerator",
      run: (fx) => void fx.tools.brush.falloff.setGenerator("guassian"),
    },
  },
  // driven by a step that notifies nothing itself, since the toolstack never notifies
  ...["canRedo", "canUndo", "cur", "length"].map((field): Row => ({
    term: `toolstack.${field}`,
    // a step undone leaves canRedo true, so the next step turns it false
    ...(field === "canRedo" && {
      prep: async (fx: Fixture) => {
        await fx.step();
        await fx.state.toolstack.undo();
      },
    }),
    // an undoable widget write is a step on the toolstack too
    widget: (fx) => fx.widget("tools.strokeWidth", 7),
    tool  : (fx) => fx.step(),
    // an undo keeps the length
    skip  : field === "length" ? ["undo"] : [],
  })),
  // a step past the memory limit drops the oldest; a limit below 0 drops one at each step once
  // cur is past 2
  {
    term  : "toolstack.dropped",
    prep: async (fx: Fixture) => {
      fx.state.toolstack.memLimit = -1;
      for (let i = 0; i < 4; i++) {
        await fx.step();
      }
    },
    widget: (fx) => fx.widget("tools.strokeWidth", 7),
    tool  : (fx) => fx.step(),
    skip  : ["undo"],
  },
  // each canvas's own view, a term of each instance of the canvas
  ...(["zoom", "panX", "panY"] as const).map((field): Row => ({
    term : `canvases[n].${field}`,
    watch: (fx) => `canvases[${fx.canvas!._area_id}].${field}`,
    prep : (fx) => void fx.withCanvas(),
    // a canvas never shown has no size, so a zoom about its middle keeps its pan
    skip : field === "zoom" ? [] : ["tool"],
    tool: async (fx) => {
      const op = fx.api.createTool(fx.ctx as never, "view.zoom(dir=1)") as ToolOp & {
        host?: CanvasEditor;
      };
      op.host = fx.canvas;
      await fx.state.toolstack.execTool(fx.ctx, op);
    },
    raw: {
      how: "canvas.setView",
      run: (fx) =>
        fx.canvas!.setView(fx.canvas!.panX + 5, fx.canvas!.panY + 5, fx.canvas!.zoom * 2),
    },
  })),
  {
    term : "canvases[n].spaceDown",
    watch: (fx) => `canvases[${fx.canvas!._area_id}].spaceDown`,
    prep : (fx) => void fx.withCanvas(),
    raw: {
      how: "canvas._setSpace (the canvas's Space press and release)",
      run: (fx) => (fx.canvas as unknown as { _setSpace(down: boolean): void })._setSpace(true),
    },
  },
  {
    term : "doc.layers[n].revision",
    watch: (fx) => `doc.layers[${activeId(fx)}].revision`,
    // a painted pixel, since layer.clear refuses an empty layer (F17)
    prep: (fx) => {
      const layer = fx.doc.active as RasterLayer;
      layer.pixels[3] = 255;
      layer.markDirty({ x1: 0, y1: 0, x2: 1, y2: 1 });
    },
    tool : (fx) => fx.run("layer.clear()"),
    raw: {
      how: "layer.markDirty (as a stroke's apply does)",
      run: (fx) => (fx.doc.active as RasterLayer).markDirty({ x1: 0, y1: 0, x2: 1, y2: 1 }),
    },
  },
];

/** A term's value, made comparable: a list reads as its members' keys, as the adapter reads it. */
function valueOf(fx: Fixture, path: string): string {
  type ListPath = {
    getIter?(api: unknown, owner: unknown): Iterable<unknown>;
    getKey(api: unknown, owner: unknown, item: unknown): unknown;
  };
  try {
    const found = fx.api.resolvePath(fx.ctx as never, path)!;
    const list = found.dpath?.data as unknown as ListPath | undefined;
    if (typeof list?.getIter === "function") {
      const owner = found.value;
      return JSON.stringify(
        Array.from(list.getIter(fx.api, owner), (item) => list.getKey(fx.api, owner, item))
      );
    }
    return JSON.stringify(fx.api.getValue(fx.ctx as never, path));
  } catch (error) {
    return `throws ${(error as Error).message}`;
  }
}

type Outcome = "notified" | "polled" | "unchanged" | "none";

/** Does one write of `kind` and reports whether a watcher on the term heard it. */
async function outcome(row: Row, kind: Kind): Promise<Outcome> {
  const write = kind === "undo" ? row.tool : kind === "raw" ? row.raw?.run : row[kind];
  if (!write || row.skip?.includes(kind)) {
    return "none";
  }
  clearPathWatchers();
  const fx = new Fixture();
  await row.prep?.(fx);
  const path = row.watch?.(fx) ?? row.term;
  if (kind === "undo") {
    await row.tool!(fx);
    if (fx.state.toolstack.cur < 0) {
      return "none";
    }
  }

  let heard = 0;
  const watcher = fx.api.watch(fx.ctx as never, path, () => heard++);
  flushPathNotifications();
  heard = 0;
  const before = valueOf(fx, path);

  if (kind === "undo") {
    await fx.state.toolstack.undo();
  } else {
    await write(fx);
  }
  await fx.state.toolstack.idle();
  flushPathNotifications();

  const after = valueOf(fx, path);
  watcher.remove();
  if (before === after) {
    return "unchanged";
  }
  return heard > 0 ? "notified" : "polled";
}

function table(results: Map<string, Record<Kind, Outcome>>): string {
  const width = Math.max(...[...results.keys()].map((t) => t.length));
  const lines = [
    "# Each term, and the kinds of write a watcher on it hears (notified by) or does not",
    "# (has to be polled). A kind with no write for the term is left out.",
    "# widget: a bound widget's write, through app.prop_set. tool: the tool named in",
    "# tests/paint/notification.test.ts; for a toolstack term, a step that notifies nothing itself.",
    "# undo: that tool undone. raw: the app's own write outside a tool, or a plain assignment where",
    "# the app has none (named below).",
    "",
  ];
  for (const [term, out] of results) {
    const by = KINDS.filter((k) => out[k] === "notified");
    const polled = KINDS.filter((k) => out[k] === "polled");
    lines.push(
      `${term.padEnd(width)}  notified by: ${by.join(", ") || "-"}; has to be polled: ${polled.join(", ") || "-"}`
    );
  }
  lines.push("", "# raw writes");
  for (const row of ROWS) {
    if (row.raw) {
      lines.push(`${row.term.padEnd(width)}  ${row.raw.how}`);
    }
  }
  return lines.join("\n") + "\n";
}

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

describe("change notification for each term of the model", () => {
  test("covers every state term of the schema", () => {
    const schema = readFileSync(join(VIEWS, "paint.schema.txt"), "utf8");
    const terms = schema
      .split("\n")
      .filter((l) => l.startsWith("state "))
      .map((l) => l.slice(6, l.indexOf(":")));
    expect(terms.filter((t) => !ROWS.some((r) => r.term === t))).toEqual([]);
  });

  test("the table of who notifies whom matches the golden view", async () => {
    const results = new Map<string, Record<Kind, Outcome>>();
    for (const row of ROWS) {
      const out = {} as Record<Kind, Outcome>;
      for (const kind of KINDS) {
        out[kind] = await outcome(row, kind);
      }
      results.set(row.term, out);
    }

    // a write that leaves the term as it was says nothing; each scenario has to change it
    const unchanged = [...results].flatMap(([term, out]) =>
      KINDS.filter((k) => out[k] === "unchanged").map((k) => `${term} ${k}`)
    );
    expect(unchanged).toEqual([]);

    const text = table(results);
    if (process.env.UPDATE_VIEWS || !existsSync(VIEW)) {
      writeFileSync(VIEW, text);
    }
    expect(text, `${VIEW} is stale; rerun with UPDATE_VIEWS=1`).toBe(
      readFileSync(VIEW, "utf8").replace(/\r\n/g, "\n")
    );
  });
});
