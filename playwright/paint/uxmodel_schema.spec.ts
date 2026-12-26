import fs from "fs";
import path from "path";
import { test as unrecorded, type Page } from "@playwright/test";

import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { predText } from "../../scripts/uxmodel/predicate";
import { UNDO_STACK } from "../../paint/ops/written";
import { viewResult } from "../../buildtools/uxmodel/view_file";
import { PLAYWRIGHT_HOST } from "../location";
import { expect, nextFrames, screenPasses, test } from "./app";
import {
  boundAt,
  brushField,
  brushFieldAt,
  menuRowAt,
  openEachMenu,
  otherBrushRowAt,
  settledControls,
  termValues,
} from "./uxmodel_dom";
import { gotoApp } from "./spec_traces";

// The paint app's UX model, read in the page by paint/uxmodel, against what the app shows in
// each driven state, against tables written from the app's source, and against one real input
// on every control that writes. Run `pnpm run build` first. The schema is written to
// paint/artifacts. The type pick with "Undo brush changes" off reaches J90, which only the pins
// spec reads, so it runs in a test of its own that UXMODEL_RECORD_SPECS does not record

const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;
const OUT_FILE = "paint/artifacts/uxmodel/paint.schema.json";
const VIEW_FILE = "tests/uxadapter/views/paint.schema.txt";

type Chrome = { dock: number; dockAdd: number; page: number; panel: number; border: number };
type Side = {
  states: string[];
  presence: Record<string, { drawn: Record<string, number> }>;
  opaque: Record<string, string>;
  claims: { protocol: string; scope: string }[];
  notClaimed: { protocol: string }[];
  brokenByLoading: Record<string, string>;
  tags: Record<string, string>;
  chrome: Record<string, Record<string, Chrome>>;
  chainsByState: Record<string, Record<string, string[]>>;
  invariants: { id: string }[];
  notModelled: { path: string }[];
  issues: string[];
  writeMode: Record<string, { undoable: boolean; runs?: string }>;
  familyCommands: Record<string, { command: string; memberArg: string }>;
  requiresLater: Record<string, string>;
  undescribed: { control: string }[];
  unrouted: { tool: string; sort?: string }[];
};
type Output = { schema: unknown; side: Side; problems: string[] };
type ReaderWindow = {
  readPaintModel(): Promise<Output>;
  enterPaintState(i: number): Promise<void>;
  C: {
    tools: { brush: { type: number } };
    screen: { sareas: { area?: { view?: { canvas: HTMLCanvasElement } } }[] };
  };
};

// written from the app's source, not from the adapter's output

/** Every binding of each keymap, in order: simple/app.ts:261-277, appstate.ts:119, canvas_editor.ts:101-108, paint_mode.ts:17-18, shape_mode.ts:57-71. */
const BINDINGS: Record<string, [string, string][]> = {
  "screen.keymap": [
    ["ctrl+Z", "app.undo()"],
    ["ctrl+shift+Z", "app.redo()"],
    ["ctrl+S", "app.save()"],
    ["ctrl+shift+S", "app.save_as()"],
    ["ctrl+shift+N", "layer.add(type='RASTER')"],
    // the mode keys, and the active mode's tool keys (F5, screen_keys.ts)
    ["B", "toolmode.set(mode='PAINT')"],
    ["V", "toolmode.set(mode='SHAPE')"],
    // the app's Open, which asks first, in place of the library's (F23)
    ["ctrl+O", "paint.open()"],
    ["[", "brush.step_radius(dir=-1)"],
    ["]", "brush.step_radius(dir=1)"],
    ["S", "toolmode.set_shape_tool(tool='SELECT')"],
    ["R", "toolmode.set_shape_tool(tool='RECT')"],
    ["E", "toolmode.set_shape_tool(tool='ELLIPSE')"],
    ["L", "toolmode.set_shape_tool(tool='LINE')"],
  ],
  "paint_canvas.keymap": [
    ["=", "view.zoom(dir=1)"],
    ["-", "view.zoom(dir=-1)"],
    ["Home", "view.fit()"],
    ["Key1", "view.actual_size()"],
  ],
  "toolmode.paint"     : [],
  "toolmode.shape": [
    ["ctrl+A", "shape.select_all()"],
    ["alt+A", "shape.select_none()"],
    ["Delete", "shape.delete()"],
    ["ctrl+D", "shape.duplicate()"],
    ["ctrl+C", "shape.copy()"],
    ["ctrl+X", "shape.cut()"],
    ["ctrl+V", "shape.paste()"],
    ["Left", "shape.translate(dx=-1)"],
    ["Right", "shape.translate(dx=1)"],
    ["Up", "shape.translate(dy=-1)"],
    ["Down", "shape.translate(dy=1)"],
  ],
};

/** Each mode keymap is returned only in its mode (canvas_editor.ts:225-235, layers_editor.ts:73-79). */
const WHEN: Record<string, string | undefined> = {
  "screen.keymap"      : undefined,
  "paint_canvas.keymap": undefined,
  "toolmode.paint"     : "PAINT",
  "toolmode.shape"     : "SHAPE",
};

/** What each editor's getKeyMaps() returns in each driven state: the mode's, then its own. */
const SHAPE_STATES = ["shape mode", "shape mode, active shape", "two canvases"];
const CHAINS: Record<string, Record<string, string[]>> = {
  paint_canvas: {
    "paint mode": ["toolmode.paint", "paint_canvas.keymap"],
    ...Object.fromEntries(SHAPE_STATES.map((s) => [s, ["toolmode.shape", "paint_canvas.keymap"]])),
  },
  // the canvas in use lends Layers its keymap (F6)
  paint_layers: {
    "paint mode": ["toolmode.paint", "paint_canvas.keymap"],
    ...Object.fromEntries(SHAPE_STATES.map((s) => [s, ["toolmode.shape", "paint_canvas.keymap"]])),
  },
  paint_properties: Object.fromEntries(["paint mode", ...SHAPE_STATES].map((s) => [s, []])),
};

/**
 * undoflag, and whether exec finishes later: absent means unknown, never no. clipboard_ops.ts,
 * file_ops.ts, layer_ops.ts, view_ops.ts, brush_ops.ts, simple/app_ops.ts:242-373.
 */
const COMMANDS: Record<string, { undoable: boolean; asynchronous?: true }> = {
  "shape.copy()"            : { undoable: false, asynchronous: true },
  "shape.paste()"           : { undoable: true, asynchronous: true },
  "paint.export_png()"      : { undoable: false, asynchronous: true },
  "layer.add(type='RASTER')": { undoable: true },
  "view.zoom(dir=1)"        : { undoable: false },
  "brush.delete()"          : { undoable: true },
  "app.undo()"              : { undoable: false, asynchronous: true },
  "app.redo()"              : { undoable: false, asynchronous: true },
  "app.save()"              : { undoable: false, asynchronous: true },
  "app.save_as()"           : { undoable: false, asynchronous: true },
  "paint.open()"            : { undoable: false, asynchronous: true },
  "paint.new()"             : { undoable: false, asynchronous: true },
};

/** What each control may change: document.ts:195-196 (read-only), toolsettings.ts:84-136. */
const BRUSH_VIEW = [
  "tools.brush.colorText",
  "tools.brush.falloffText",
  "tools.brush.name",
  "tools.brush.radius",
  "tools.brush.spacing",
  "tools.brush.strength",
  "tools.brush.type",
];
// every writing control changes what a save writes, so it marks the document unsaved too (F23)
const own = (path: string) => [path, "doc.unsaved"];
const WRITES: Record<string, string[]> = {
  "paint_properties/prop:doc.width"    : [],
  "paint_properties/prop:doc.height"   : [],
  "paint_properties/list:tools.brushes": ["tools.activeBrush", ...BRUSH_VIEW, "doc.unsaved"],
  // a brush's fields are bound by its id and declared by hand, with the undo stack that the
  // switch moves (F19, J81)
  ...Object.fromEntries(
    ["name", "type", "spacing", "strength"].map((field) => [
      `paint_properties/prop:tools.brushes[n].${field}`,
      [...own(`tools.brush.${field}`), ...UNDO_STACK],
    ])
  ),
  "paint_properties/prop:tools.brushes[n].radius": [
    ...own("tools.brush.radius"),
    "brushAtLargest",
    "brushAtSmallest",
    ...UNDO_STACK,
  ],
  "paint_properties/prop:tools.brushes[n].color": [...own("tools.brush.colorText"), ...UNDO_STACK],
  // its press runs the library's curve tools, and each attempt clears the status line's refusal
  "paint_properties/prop:tools.brushes[n].falloff": [
    ...own("tools.brush.falloffText"),
    "lastRefusal",
    ...UNDO_STACK,
  ],
  "paint_properties/prop:settings.brushUndo"      : own("settings.brushUndo"),
  "paint_canvas/prop:tools.mode[PAINT]"           : own("tools.mode"),
  "paint_canvas/prop:tools.mode[SHAPE]"           : own("tools.mode"),
  ...Object.fromEntries(
    ["SELECT", "RECT", "ELLIPSE", "LINE"].map((t) => [
      `paint_canvas/prop:tools.shapeTool[${t}]`,
      own("tools.shapeTool"),
    ])
  ),
  "paint_properties/prop:tools.useFill"    : own("tools.useFill"),
  "paint_properties/prop:tools.useStroke"  : own("tools.useStroke"),
  "paint_properties/prop:tools.strokeWidth": own("tools.strokeWidth"),
};

/** Undoable properties write through app.prop_set; `.noUndo()` ones directly. */
const WRITE_MODES: Record<string, string | undefined> = {
  "paint_properties/prop:doc.shapes[n].x1"       : "app.prop_set",
  "paint_layers/prop:doc.layers[n].opacity"      : "app.prop_set",
  // the switch is off when the controls are read, so a brush field writes directly then (F19)
  "paint_properties/prop:tools.brushes[n].radius": undefined,
  "paint_properties/list:tools.brushes"          : undefined,
};

/** The controls the model leaves out, each listed with its reason. */
const UNDESCRIBED = [
  "paint_layers/disclosure:Layer/*",
  "paint_layers/item:Shape/*",
  "paint_canvas/dock:*",
  "paint_canvas/dockAdd:*",
  "paint_properties/dock:*",
  "paint_properties/dockAdd:*",
  "paint_properties/page:*",
  "paint_properties/panel:*",
  "paint_layers/dock:*",
  "paint_layers/dockAdd:*",
  "screen/border:*",
];

/** What the adapter is expected to report as wrong or missing; kept visible here on purpose. */
/**
 * F23's gap in the language. The adapter reads no route for a command that only another command
 * runs, or for the buttons of a popup the app opens, and no sort covers them. They are left
 * unsorted rather than decided.
 */
const UNSORTED = [
  "app.new",
  "app.open",
  "paint.discard_and_new",
  "paint.discard_and_open",
  "paint.keep_unsaved",
];
const ISSUES: string[] = UNSORTED.map(
  (tool) => `the tool ${tool} is registered, no route names it, and no sort says why`
);

async function openReader(page: Page) {
  await gotoApp(page, READER_PAGE);
  await page.waitForFunction(() =>
    (window as unknown as Partial<ReaderWindow>).C?.screen?.sareas.some(
      (s) => s.area?.view?.canvas.width
    )
  );
  await nextFrames(page);
}

/** The model's drawn controls in one state, counted as `drawnControls` counts the page's. */
function modelControls(side: Side, state: string) {
  const counts: Record<string, number> = {};
  const add = (key: string, n: number) => {
    if (n > 0) {
      counts[key] = (counts[key] ?? 0) + n;
    }
  };
  for (const [id, presence] of Object.entries(side.presence)) {
    add(`${id.slice(0, id.indexOf("/"))} ${side.tags[id]}`, presence.drawn[state] ?? 0);
  }
  // the chrome the adapter counts and lists as undescribed
  for (const [scope, byState] of Object.entries(side.chrome)) {
    const c = byState[state];
    add(`${scope} tab-item-x`, (c?.dock ?? 0) + (c?.dockAdd ?? 0) + (c?.page ?? 0));
    add(`${scope} iconcheck-x`, c?.panel ?? 0);
    add(`${scope} screenborder-x`, c?.border ?? 0);
  }
  return counts;
}

async function click(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

async function drag(page: Page, datapath: string, distance = 40) {
  const at = await boundAt(page, datapath, "numslider-x");
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  // to the left, since a strength of 1 is already the most there is
  await page.mouse.move(at.x - distance, at.y, { steps: 8 });
  await page.mouse.up();
}

type Driver = [string, (page: Page) => Promise<void>];

const brushType = (page: Page) =>
  page.evaluate(() => (window as unknown as ReaderWindow).C.tools.brush.type);

const BRUSH = (field: string) => `paint_properties/prop:tools.brushes[n].${field}`;

/** One real input on each of the brush's fields, the active brush's. */
const BRUSH_DRIVERS: Driver[] = [
  [
    BRUSH("name"),
    async (page) => {
      await click(page, await brushFieldAt(page, "name"));
      await page.keyboard.press("Control+A");
      await page.keyboard.type(`Probe${Date.now() % 1000}`);
      await page.keyboard.press("Enter");
    },
  ],
  // before the type, which makes this a blur brush, and that has no Color
  [
    BRUSH("color"),
    async (page) => {
      // a drag in the popup picker's saturation field, then Escape closes the popup
      await click(page, await brushFieldAt(page, "color"));
      await nextFrames(page);
      const at = await page.evaluate(() => {
        const all = (root: ParentNode): Element[] =>
          Array.from(root.querySelectorAll("*")).flatMap((el) => [
            el,
            ...(el.shadowRoot ? all(el.shadowRoot) : []),
          ]);
        const field = all(document).find(
          (el) => el.tagName === "SATVALFIELD-X" && el.checkVisibility()
        )!;
        const r = field.getBoundingClientRect();
        return { x: r.left + r.width / 3, y: r.top + r.height / 3 };
      });
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 20, at.y + 20, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.press("Escape");
    },
  ],
  [
    BRUSH("type"),
    async (page) => {
      const other = (await brushType(page)) === 0 ? "blur" : "draw";
      await click(page, await brushFieldAt(page, "type"));
      await click(page, await menuRowAt(page, other));
    },
  ],
  ...["radius", "spacing", "strength"].map((field): Driver => [
    BRUSH(field),
    // the slider writes values rounded to two places for spacing (J101), which a 40 pixel
    // drag does not change
    async (page) => drag(page, await brushField(page, field), field === "spacing" ? 120 : 40),
  ]),
  [
    BRUSH("falloff"),
    async (page) => {
      // a press on the curve adds a point, and the drag moves it
      const at = await brushFieldAt(page, "falloff");
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 10, at.y - 10, { steps: 4 });
      await page.mouse.up();
    },
  ],
];

/**
 * One real input on each control that writes, in an order that leaves each a change to make. The
 * brush's fields run with the switch off and again with it on, when each moves the undo stack.
 * The type pick with the switch off is left to its own test, which is not recorded (J90).
 */
const DRIVERS: Driver[] = [
  // the blur brush, and then the draw brush again, which has a Color
  ["paint_properties/list:tools.brushes", async (page) => click(page, await otherBrushRowAt(page))],
  ["paint_properties/list:tools.brushes", async (page) => click(page, await otherBrushRowAt(page))],
  ...BRUSH_DRIVERS.filter(([id]) => id !== BRUSH("type")),
  [
    "paint_canvas/prop:tools.mode[SHAPE]",
    async (page) => click(page, await boundAt(page, "tools.mode[SHAPE]")),
  ],
  // the shape tool on at the start goes last, so each press changes it
  ...["RECT", "ELLIPSE", "LINE", "SELECT"].map((tool): [string, (page: Page) => Promise<void>] => [
    `paint_canvas/prop:tools.shapeTool[${tool}]`,
    async (page) => click(page, await boundAt(page, `tools.shapeTool[${tool}]`)),
  ]),
  ...["useFill", "useStroke"].map((field): [string, (page: Page) => Promise<void>] => [
    `paint_properties/prop:tools.${field}`,
    async (page) => click(page, await boundAt(page, `tools.${field}`)),
  ]),
  ["paint_properties/prop:tools.strokeWidth", (page) => drag(page, "tools.strokeWidth")],
  [
    "paint_canvas/prop:tools.mode[PAINT]",
    async (page) => click(page, await boundAt(page, "tools.mode[PAINT]")),
  ],
  // the switch it turns on lasts for the rest of the page
  [
    "paint_properties/prop:settings.brushUndo",
    async (page) => click(page, await boundAt(page, "settings.brushUndo")),
  ],
  ...BRUSH_DRIVERS,
];

test("the paint app's UX model holds what the app shows and its source says", async ({ page }) => {
  test.setTimeout(120_000);
  await openReader(page);

  // what the app shows in each driven state, counted with no help from the adapter
  const menus = await openEachMenu(page);
  const dom: Record<string, Record<string, number>> = {};
  const states = ["paint mode", ...SHAPE_STATES];
  for (const [i, state] of states.entries()) {
    await page.evaluate((i) => (window as unknown as ReaderWindow).enterPaintState(i), i);
    await nextFrames(page);
    const found = await settledControls(page);
    expect(found.unknown, `tags the count does not sort, in ${state}`).toEqual([]);
    dom[state] = found.counts;
  }

  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as ReaderWindow).readPaintModel());
  const written = JSON.stringify(output, null, 1);
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, written);
  // a copy for a run outside the browser, such as the static rules in Node
  if (process.env.UXMODEL_SCHEMA_COPY) {
    fs.writeFileSync(process.env.UXMODEL_SCHEMA_COPY, written);
  }
  // the text this run wrote, not the file, which a run in another worker may be rewriting
  const saved = JSON.parse(written) as Output;
  const side = saved.side;
  const { model } = schemaFromJSON(saved.schema as never, {
    protocols: [Selection],
    terms    : [],
  });
  expect(side.states).toEqual(states);

  // every menu row is in the schema, with its command and arguments
  let opened = 0;
  for (const [title, rows] of Object.entries(menus)) {
    opened += rows.length;
    const nodes = [...model.nodes.values()].filter((n) => n.scope === `menu.${title}`);
    expect(nodes.map((n) => n.command).sort(), title).toEqual([...rows].sort());
  }
  expect([...model.nodes.values()].filter((n) => n.roles.includes("menu-row")).length).toBe(opened);

  // the drawn controls of each state, counted from the page, are the model's plus its chrome
  for (const state of states) {
    expect(modelControls(side, state), state).toEqual(dom[state]);
  }

  // a control some states do not build has a presence condition, checked against each state
  const present = (id: string) => {
    const when = model.nodes.get(id)?.present;
    return when && predText(when);
  };
  expect(present("paint_properties/prop:tools.brushes[n].radius")).toBe("tools.mode = PAINT");
  expect(present("paint_properties/prop:settings.brushUndo")).toBe("tools.mode = PAINT");
  expect(present("paint_canvas/prop:tools.shapeTool[RECT]")).toBe("tools.mode = SHAPE");
  expect(present("paint_properties/prop:doc.shapes[n].x1")).toContain("doc.activeShape");
  expect(present("paint_properties/prop:doc.width")).toBeUndefined();

  // keys: every binding, the conditions, and each editor's keymaps in each state
  for (const [id, bindings] of Object.entries(BINDINGS)) {
    const keymap = model.keymaps.get(id);
    expect(
      keymap?.bindings.filter((b) => !b.inert).map((b) => [b.chord, b.command]),
      id
    ).toEqual(bindings);
    const when = keymap!.when;
    const mode = WHEN[id];
    if (mode === undefined) {
      expect(when, `${id} is always live`).toBeUndefined();
    } else {
      expect(when, `${id} is live only in its mode`).toMatchObject({ op: "eq", value: mode });
      expect(when?.op === "eq" && when.term.path).toBe("tools.mode");
    }
  }
  expect(Object.values(BINDINGS).flat().length).toBe(29);
  // a tool key is in the screen keymap only in its mode
  const toolKeyModes = model.keymaps
    .get("screen.keymap")!
    .bindings.flatMap((b) => (b.when === undefined ? [] : [[b.chord, predText(b.when)]]));
  expect(toolKeyModes).toEqual([
    ...["[", "]"].map((chord) => [chord, "tools.mode = PAINT"]),
    ...["S", "R", "E", "L"].map((chord) => [chord, "tools.mode = SHAPE"]),
  ]);
  // last, the inert keys: each chord another app keymap binds, in every mode (F7)
  const screenBindings = model.keymaps.get("screen.keymap")!.bindings;
  const inert = screenBindings.filter((b) => b.inert).map((b) => b.chord);
  expect(screenBindings.slice(-inert.length).every((b) => b.inert)).toBe(true);
  const bound = [...BINDINGS["paint_canvas.keymap"], ...BINDINGS["toolmode.shape"]];
  const toolKeys = ["[", "]", "S", "R", "E", "L"];
  expect(inert.sort()).toEqual([...bound.map(([chord]) => chord), ...toolKeys].sort());
  expect(side.chainsByState).toEqual(CHAINS);
  expect(model.chains.get("paint_canvas")?.handler).toBe("paint_canvas.on_keydown");
  expect(model.chains.has("paint_properties")).toBe(false);

  // commands: undo steps, and finishing later where the source says so
  for (const [id, facts] of Object.entries(COMMANDS)) {
    const command = model.commands.get(id);
    expect(command, id).toBeDefined();
    expect(command?.undoable, `${id} undoable`).toBe(facts.undoable);
    expect(command?.asynchronous, `${id} finishes later`).toBe(facts.asynchronous);
  }

  // writes: a read-only property is only shown, and the brush list writes its views too
  const writing = [...model.nodes.values()].filter((n) => (n.writes ?? []).length > 0);
  expect(writing.length).toBe(18);
  for (const [id, writes] of Object.entries(WRITES)) {
    expect((model.nodes.get(id)?.writes ?? []).map((t) => t.path).sort(), id).toEqual(
      [...writes].sort()
    );
  }
  for (const [id, runs] of Object.entries(WRITE_MODES)) {
    expect(side.writeMode[id]?.runs, id).toBe(runs);
  }

  // terms another decides, or that have one value per canvas, are out; the ties are invariants
  for (const gone of ["doc.selectionCount", "tools.brush.id", "canvas.zoom", "canvas.panX"]) {
    expect(model.terms.has(gone), gone).toBe(false);
    expect(side.notModelled.map((n) => n.path)).toContain(gone);
  }
  expect(side.invariants.map((i) => i.id)).toEqual(["selection-on-active-layer", "has-a-brush"]);
  expect(model.guarantees.filter((g) => g.kind === "invariant").length).toBe(2);
  // a loaded file is repaired to hold a brush (F2), so no invariant is broken by loading
  expect(Object.keys(side.brokenByLoading)).toEqual([]);

  // when each command may run, and the claims, which the static rules check
  const commands = [...model.commands.values()];
  // 24 from the declarations, and paint.stroke and shape.add from the gesture tables
  expect(commands.filter((c) => c.requires !== undefined).length).toBe(26);
  expect(Object.keys(side.opaque).sort()).toEqual([
    "shape.paste()",
    "shape.select",
    "shape.translate",
    "view.actual_size()",
    "view.fit()",
    "view.zoom(dir=-1)",
    "view.zoom(dir=1)",
  ]);
  expect(side.claims.map((c) => `${c.protocol}@${c.scope}`)).toEqual([
    "Selection@paint_canvas",
    "Selection@paint_layers",
  ]);
  expect(model.implementations.length).toBe(2);
  expect(side.notClaimed.map((n) => n.protocol)).toEqual(["Clipboard", "Mode"]);

  // the layer rows run layer.set_active except on the active row, which the model cannot say
  const layerRows = model.families.find((f) => f.pattern === "item:Layer/*");
  expect(layerRows?.command).toBeUndefined();
  expect(model.commands.has("layer.set_active")).toBe(false);
  expect(side.familyCommands["paint_layers/item:Layer/*"]).toEqual({
    command  : "layer.set_active",
    memberArg: "id",
  });
  expect(side.requiresLater["paint_layers/item:Layer/*"]).toContain("already active");
  expect(side.undescribed.map((u) => u.control)).toEqual(UNDESCRIBED);

  // every registered tool no route names is sorted
  const sorts = new Map(side.unrouted.map((u) => [u.tool, u.sort]));
  expect(side.unrouted.filter((u) => u.sort === undefined)).toEqual(
    UNSORTED.map((tool) => ({ tool }))
  );
  // the commands the canvas's machines run are routed by gesture, and sorted no longer
  for (const tool of ["paint.stroke", "shape.add", "shape.select", "shape.translate"]) {
    expect(sorts.has(tool), tool).toBe(false);
    expect(
      model.routes.some((r) => r.command === tool && r.via === "gesture"),
      tool
    ).toBe(true);
  }
  expect(sorts.get("shape.pick_drag")).toBe("gesture");
  expect(sorts.get("shape.corner_drag")).toBe("gesture");
  expect(sorts.get("panzoom.pinch")).toBe("gesture");
  expect(sorts.get("layer.set_active")).toBe("raw handler");
  expect(sorts.get("app.prop_set")).toBe("run by bound widgets");
  expect(sorts.get("graph.add_node")).toBe("library only");

  expect(side.issues).toEqual(ISSUES);
  expect(model.problems).toEqual([]);
  expect(saved.problems).toEqual([]);

  // the text view is committed; UPDATE_VIEWS=1 rewrites it after a change to the app. Soft, so
  // the drivers below still run and report against a changed schema
  const held = viewResult(VIEW_FILE, schemaText(model));
  expect.soft(held.fresh, held.message).toBe(held.committed);

  // one real input on every control that writes changes some term, and only terms it writes
  await openReader(page);
  const paths = [...model.terms.keys()];
  const differ = (a: Record<string, string>, b: Record<string, string>) =>
    paths.filter((p) => a[p] !== b[p]);
  expect([...new Set(DRIVERS.map(([id]) => id))].sort()).toEqual(
    writing.map((n) => `${n.scope}/${n.key}`).sort()
  );
  for (const [id, drive] of DRIVERS) {
    const writes = (model.nodes.get(id)?.writes ?? []).map((t) => t.path);
    // the last driver's change can still be rebuilding the panel, so the next control is found
    // once the screen's update passes have run
    await screenPasses(page);
    const before = await termValues(page, paths);
    await drive(page);
    await expect
      .poll(async () => differ(before, await termValues(page, paths)).length, {
        message: `${id} changed no term`,
      })
      .toBeGreaterThan(0);
    await nextFrames(page);
    const changed = differ(before, await termValues(page, paths));
    expect(
      changed.filter((p) => !writes.includes(p)),
      `${id} changed terms it does not write`
    ).toEqual([]);
  }
});

/** The model's terms, read from the app on a fresh page, and the writes of the node `id`. */
async function termsAndWrites(page: Page, id: string) {
  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as ReaderWindow).readPaintModel());
  const { model } = schemaFromJSON((output as Output).schema as never, {
    protocols: [Selection],
    terms    : [],
  });
  await openReader(page);
  return {
    paths : [...model.terms.keys()],
    writes: (model.nodes.get(id)?.writes ?? []).map((t) => t.path),
  };
}

unrecorded(
  "a type pick with Undo brush changes off changes only the terms it writes (J90 kept unrecorded)",
  async ({ page }) => {
    const [id, drive] = BRUSH_DRIVERS.find(([id]) => id === BRUSH("type"))!;
    const { paths, writes } = await termsAndWrites(page, id);
    const before = await termValues(page, paths);
    await drive(page);
    const differ = async () => {
      const after = await termValues(page, paths);
      return paths.filter((p) => before[p] !== after[p]);
    };
    await expect.poll(async () => (await differ()).length).toBeGreaterThan(0);
    await nextFrames(page);
    expect((await differ()).filter((p) => !writes.includes(p))).toEqual([]);
  }
);
