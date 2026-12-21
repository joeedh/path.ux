import fs from "fs";
import path from "path";
import { type Page } from "@playwright/test";

import { measuredSizes } from "../../scripts/uxadapter/sizes";
import { type SnapshotRead } from "../../scripts/uxadapter/snapshot";
import { check } from "../../scripts/uxmodel/check";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { DESKTOP } from "../../scripts/uxmodel/machine";
import { nodeId, type Rule, type Snapshot } from "../../scripts/uxmodel/model";
import { and, eq, nonEmpty } from "../../scripts/uxmodel/predicate";
import { expect, nextFrames, screenPasses, test } from "./app";
import {
  canvasInstance,
  canvasViews,
  commandAt,
  pointAtCanvas,
  splitCanvas,
} from "./uxmodel_canvases";
import { brushField, brushFieldAt, drawnPaths, openRows } from "./uxmodel_dom";
import { findingsText, runOnSnapshots, sizesText, type Taken } from "./uxmodel_run";
import { tabBarRects, tabRectLines } from "./tab_geometry";
import {
  BROKEN_BY_LOADING,
  openReader,
  STATES,
  takeStep,
  type ReaderWindow,
  type Step,
} from "./uxmodel_states";

// Snapshots of the paint app in the driven states, then the first run of slice A on them in
// Node, kept as committed views that UPDATE_VIEWS=1 rewrites. Run `pnpm run build` first; the
// snapshots go to UXMODEL_SNAPSHOTS, or paint/artifacts/uxmodel/snapshots

const FINDINGS_VIEW = "tests/uxadapter/views/paint.findings.txt";
const SIZES_VIEW = "tests/uxadapter/views/paint.sizes.txt";
const SNAPSHOT_DIR = process.env.UXMODEL_SNAPSHOTS ?? "paint/artifacts/uxmodel/snapshots";
const MENUS = ["File", "Edit", "Select", "Layer", "View", "Help"];

type SnapshotWindow = Omit<ReaderWindow, "readPaintModel"> & {
  readPaintModel(): Promise<{ schema: SchemaJSON; side: { brokenByLoading: object } }>;
  readSnapshot(schema: SchemaJSON): Promise<SnapshotRead>;
  enterPaintState(i: number): Promise<void>;
};

/** Takes the steps of a driven state, a fresh page included. */
async function drive(page: Page, steps: readonly [Step, string?][], clipboard = true) {
  for (const [step, arg] of steps) {
    if (step === "fresh page") {
      await openReader(page);
      if (clipboard) {
        await page.evaluate(() => (window as unknown as SnapshotWindow).useMemoryClipboard());
      }
    } else {
      await takeStep(page, step, arg);
    }
  }
  await nextFrames(page);
}

/** Opens a menu of the menu bar, pressing its title again if the first press opened nothing. */
async function openMenu(page: Page, name: string) {
  for (let i = 0; i < 3; i++) {
    await page.locator(`dropbox-x[name="${name}"]`).click();
    const opened = await expect
      .poll(async () => (await openRows(page)).length, { timeout: 2000 })
      .toBeGreaterThan(0)
      .then(
        () => true,
        () => false
      );
    if (opened) {
      return;
    }
  }
  throw new Error(`the ${name} menu did not open`);
}

async function closeMenu(page: Page) {
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await openRows(page)).length).toBe(0);
}

/** The aria-disabled of the open paste row, read from the page with no help from the adapter. */
function pasteRowDisabled(page: Page) {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      (Array.from(root.querySelectorAll("li")) as Element[]).concat(
        Array.from(root.querySelectorAll("*")).flatMap((el) =>
          el.shadowRoot ? all(el.shadowRoot) : []
        )
      );
    const row = all(document).find(
      (el) => el.checkVisibility() && el.textContent?.trim().startsWith("Paste")
    );
    return row?.getAttribute("aria-disabled");
  });
}

/** Writes a committed view under UPDATE_VIEWS=1, and otherwise holds the text against it. */
function view(file: string, text: string) {
  if (process.env.UPDATE_VIEWS) {
    fs.writeFileSync(file, text);
  }
  expect(text, `${file} is stale; rerun with UPDATE_VIEWS=1`).toBe(
    fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")
  );
}

/** Opens the Properties editor's Document page, paint/editors/properties/properties_editor.ts:52-56. */
async function openDocumentPage(page: Page) {
  await page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    type Tab = { name?: string };
    type TabBar = Element & { tabs: Tab[]; setActive(tab: Tab): void };
    const bar = all(document).find(
      (el) => el.tagName === "TABBAR-X" && (el as TabBar).tabs.some((t) => t.name === "Document")
    ) as TabBar | undefined;
    const tab = bar?.tabs.find((t) => t.name === "Document");
    if (bar === undefined || tab === undefined) {
      throw new Error("no tab bar has a Document tab");
    }
    bar.setActive(tab);
  });
  await nextFrames(page);
}

/** Whether the active shape's panel is drawn, read by its X1 field. */
function shapePanelDrawn(page: Page) {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    return all(document).some(
      (el) =>
        /^doc\.shapes\[\d+\]\.x1$/.test(el.getAttribute("datapath") ?? "") && el.checkVisibility()
    );
  });
}

/** The controls a snapshot records, a canvas's with its instance included. */
function allNodes(snapshot: Snapshot) {
  return [
    ...snapshot.nodes,
    ...(snapshot.instances ?? []).flatMap((record) => [...(record.nodes ?? [])]),
  ];
}

/**
 * Where a snapshot's presence disagrees with the page read by `drawnPaths`: a control recorded
 * present and not drawn, or drawn and recorded absent, or built and hidden and recorded present.
 */
function presenceAgainstPage(snapshot: Snapshot, paths: { shown: string[]; hidden: string[] }) {
  const recorded = new Map<string, boolean>();
  // the page is read across every canvas
  for (const [id, node] of allNodes(snapshot)) {
    if (!id.startsWith("menu") && /^[^/]*\/(prop|list|cmd):/.test(id)) {
      const at = boundPath(id);
      recorded.set(at, (recorded.get(at) ?? false) || node.present);
    }
  }
  const out: string[] = [];
  for (const [at, present] of recorded) {
    if (present !== paths.shown.includes(at)) {
      out.push(`${at}: recorded ${present ? "present" : "absent"}, drawn ${!present}`);
    }
  }
  for (const at of paths.shown) {
    if (!recorded.has(at)) {
      out.push(`${at}: drawn, and the snapshot records nothing`);
    }
  }
  for (const at of paths.hidden) {
    if (recorded.get(at) === true) {
      out.push(`${at}: built and hidden, recorded present`);
    }
  }
  return out;
}

/**
 * The shorter side of a few controls, read by Playwright's `boundingBox`, keyed by the end of
 * the node id: the active layer's row, which is both its rename and its item, the brush list's
 * rows, a mode button and a slider.
 */
async function boxSides(page: Page): Promise<Record<string, number>> {
  const active = await page.evaluate(
    () => (window as unknown as { C: { doc: { activeLayer: number } } }).C.doc.activeLayer
  );
  const row = `paint-layer-list-x [data-layer-id="${active}"]`;
  const found: Record<string, string> = {
    [`name:Layer/${active}`]        : row,
    [`item:Layer/${active}`]        : row,
    "list:tools.brushes"          : 'listbox-x[datapath="tools.brushes"] listitem-x',
    "prop:tools.mode[PAINT]"      : '[datapath="tools.mode[PAINT]"]',
    "prop:tools.brushes[n].radius": `numslider-textbox-x[datapath="${await brushField(page, "radius")}"]`,
  };
  const out: Record<string, number> = {};
  for (const [key, selector] of Object.entries(found)) {
    for (const box of await Promise.all(
      (await page.locator(selector).all()).map((l) => l.boundingBox())
    )) {
      if (box !== null) {
        const side = Math.round(Math.min(box.width, box.height) * 100) / 100;
        out[key] = Math.min(out[key] ?? side, side);
      }
    }
  }
  return out;
}

/** A node id as `<scope> <path>`: a bound control's datapath, or a tool button's command. */
function boundPath(id: string): string {
  const slash = id.indexOf("/");
  const key = id
    .slice(slash + 1)
    .replace(/^(prop|list|cmd):/, "")
    .replace(/#\d+$/, "");
  return `${id.slice(0, slash)} ${key}`;
}

/** The rules over raster and over vector layers that acceptance check 3 asks for. */
function layerRules(model: Parameters<typeof check>[0]): Rule[] {
  const term = (path: string) => model.terms.get(path)!;
  return [
    {
      kind   : "enabled",
      id     : "paint.no-shape-edits-on-a-raster-layer",
      why    : "A raster layer holds no shapes, so Delete has nothing to delete.",
      command: "shape.delete()",
      when   : eq(term("activeLayer.isVector"), false),
      expect : false,
    },
    {
      kind   : "enabled",
      id     : "paint.select-all-on-an-editable-vector-layer",
      why    : "An editable vector layer with shapes offers Select All in shape mode.",
      command: "shape.select_all()",
      when: and(
        eq(term("tools.mode"), "SHAPE"),
        eq(term("activeLayer.isVector"), true),
        eq(term("activeLayer.visible"), true),
        eq(term("activeLayer.locked"), false),
        nonEmpty(term("activeLayer.shapes"))
      ),
      expect : true,
    },
  ];
}

test("snapshots of the paint app, and the first run of slice A on them", async ({ page }) => {
  test.setTimeout(600_000);
  await openReader(page);
  const output = await page.evaluate(() => (window as unknown as SnapshotWindow).readPaintModel());
  const schema = output.schema;
  const taken: Taken[] = [];
  const dom: Record<string, Awaited<ReturnType<typeof drawnPaths>>> = {};
  const take = async (name: string) => {
    // each take follows a change, which the editors show only once an update pass reaches them
    await screenPasses(page);
    const read = await page.evaluate(
      (s) => (window as unknown as SnapshotWindow).readSnapshot(s),
      schema
    );
    taken.push({ name, read });
    dom[name] = await drawnPaths(page);
    return read;
  };

  // the adapter's own four states, entered in order from a fresh page
  await openReader(page);
  await nextFrames(page);
  const tabs = tabRectLines(await tabBarRects(page));
  const ADAPTER = ["paint mode", "shape mode", "shape mode, active shape", "two canvases"];
  for (const [i, name] of ADAPTER.entries()) {
    await page.evaluate((i) => (window as unknown as SnapshotWindow).enterPaintState(i), i);
    await nextFrames(page);
    await take(`adapter: ${name}`);
  }

  // the requires spec's states; on the first, a few sizes are read by Playwright as well
  await drive(page, [["fresh page"]]);
  let boxes: Record<string, number> = {};
  let boxed: SnapshotRead | undefined;
  for (const state of STATES) {
    await drive(page, state.steps);
    const read = await take(`requires: ${state.name}`);
    if (boxed === undefined) {
      boxed = read;
      boxes = await boxSides(page);
    }
  }

  // a state for each invariant a loaded file can break
  expect(Object.keys(output.side.brokenByLoading).sort()).toEqual(
    Object.keys(BROKEN_BY_LOADING).sort()
  );
  for (const [id, state] of Object.entries(BROKEN_BY_LOADING)) {
    await drive(page, state.steps);
    await take(`broken by loading (${id}): ${state.name}`);
  }

  // the Properties editor's Document page, which no other state opens
  await drive(page, [["fresh page"]]);
  await openDocumentPage(page);
  await take("the Document page open");

  // the shape panel built for an active shape and hidden once none is active, with the page
  // that holds it closed
  await drive(page, [
    ["fresh page"],
    ["shape mode"],
    ["exec", "layer.add(type='VECTOR')"],
    ["exec", "shape.add(x1=10 y1=10 x2=60 y2=60)"],
  ]);
  await expect.poll(() => shapePanelDrawn(page)).toBe(true);
  await drive(page, [["exec", "shape.select_none()"]]);
  await expect.poll(() => shapePanelDrawn(page)).toBe(false);
  await openDocumentPage(page);
  const closedPage = await take("the shape panel built and hidden, the Document page open");

  // a layer rename in progress: the name is an input until Enter, Escape or a blur
  await drive(page, [["fresh page"]]);
  const activeId = await page.evaluate(
    () => (window as unknown as { C: { doc: { activeLayer: number } } }).C.doc.activeLayer
  );
  await page.locator(`paint-layer-list-x [data-layer-id="${activeId}"] [data-name]`).dblclick();
  await expect(page.locator("paint-layer-list-x input")).toBeFocused();
  const renaming = await take("a layer rename in progress");
  await expect(page.locator("paint-layer-list-x input")).toBeFocused();
  await page.keyboard.press("Escape");

  // a collapsed panel: a press on a panel's title collapses it (ui_panel.ts:330-345)
  await drive(page, [["fresh page"], ["shape mode"]]);
  // the editor builds the panel a frame or two after the mode changes
  let title: { x: number; y: number } | undefined;
  const findTitle = () =>
    page.evaluate(() => {
      const all = (root: ParentNode): Element[] =>
        Array.from(root.querySelectorAll("*")).flatMap((el) => [
          el,
          ...(el.shadowRoot ? all(el.shadowRoot) : []),
        ]);
      type Frame = Element & { headerLabel: string; __label: Element };
      const frame = all(document).find(
        (el) => el.tagName === "PANELFRAME-X" && (el as Frame).headerLabel === "New Shape"
      ) as Frame | undefined;
      const rect = frame?.__label.getBoundingClientRect();
      return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
  await expect
    .poll(async () => (title = await findTitle()) !== undefined, {
      message: "the New Shape panel's title",
    })
    .toBe(true);
  await page.mouse.click(title!.x, title!.y);
  await nextFrames(page);
  const collapsed = await take("the New Shape panel collapsed");

  // two canvases on one document, each in use in turn: a key the screen sends to a canvas makes
  // it the one in use. The second is zoomed by its own key, then the first is put in use and
  // the View menu's Zoom In run
  await drive(page, [["fresh page"]]);
  await splitCanvas(page);
  const second = await pointAtCanvas(page, 1);
  await page.keyboard.press("=");
  const ownKey = await take("two canvases, the second zoomed by its own key");
  const ownKeyViews = await canvasViews(page);
  // a key the first canvas's own keymap takes puts it in use; a modifier alone would not
  const first = await pointAtCanvas(page, 0);
  await page.keyboard.press("Home");
  await openMenu(page, "View");
  const zoomIn = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(zoomIn.x, zoomIn.y);
  await expect.poll(async () => (await openRows(page)).length).toBe(0);
  const fromMenu = await take("two canvases, the first in use, zoomed from the View menu");
  const fromMenuViews = await canvasViews(page);
  // the first still in use while the pointer rests on the second, whose hover pushes its context,
  // and then with the brush name focused; a read must name the first in use in both
  await pointAtCanvas(page, 1);
  const hovered = await take("two canvases, the first in use, the pointer on the second");
  const hoveredViews = await canvasViews(page);
  const nameField = await brushFieldAt(page, "name");
  await page.mouse.click(nameField.x, nameField.y);
  const focused = await take("two canvases, the first in use, the brush name focused");
  const focusedViews = await canvasViews(page);
  await page.keyboard.press("Escape");

  // each menu open, before any edit and after some, the clipboard answering at once
  await drive(page, [["fresh page"]]);
  for (const menu of MENUS) {
    await openMenu(page, menu);
    await take(`menu ${menu} open, fresh`);
    await closeMenu(page);
  }
  await drive(page, [
    ["shape mode"],
    ["exec", "layer.add(type='VECTOR')"],
    ["exec", "shape.add(x1=10 y1=10 x2=60 y2=60)"],
    ["exec", "shape.add(x1=80 y1=10 x2=130 y2=60)"],
    // the thinnest shape there is: a line with no stroke width
    ["exec", "shape.add(type='LINE' x1=10 y1=120 x2=200 y2=120 strokeWidth=0)"],
    ["exec", "shape.select_all()"],
    ["exec", "shape.copy()"],
  ]);
  for (const menu of MENUS) {
    await openMenu(page, menu);
    await take(`menu ${menu} open, after edits`);
    await closeMenu(page);
  }
  await drive(page, [["undo"]]);
  await openMenu(page, "Edit");
  await take("menu Edit open, after an undo");
  await closeMenu(page);

  // a clipboard that answers two seconds late, read while the Edit menu waits on it and after
  await page.evaluate(() => (window as unknown as SnapshotWindow).useMemoryClipboard(2000));
  await drive(page, [["exec", "shape.copy()"]]);
  await openMenu(page, "Edit");
  const rowWhileWaiting = await pasteRowDisabled(page);
  const waiting = await take("menu Edit open, clipboard answering late");
  await expect.poll(() => pasteRowDisabled(page), { timeout: 10_000 }).toBe("false");
  const answered = await take("menu Edit open, clipboard answered");
  await closeMenu(page);

  // the snapshots are large, so they stay out of the repository
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  let bytes = 0;
  taken.forEach((t, i) => {
    const text = JSON.stringify(t, null, 1);
    bytes += text.length;
    fs.writeFileSync(path.join(SNAPSHOT_DIR, `s${String(i + 1).padStart(2, "0")}.json`), text);
  });
  fs.writeFileSync(path.join(SNAPSHOT_DIR, "schema.json"), JSON.stringify(schema, null, 1));
  console.log(`${taken.length} snapshots, ${bytes} bytes`);

  // measured sizes, placed in the schema the run reads; each snapshot is read back from JSON
  const sized = measuredSizes(
    schema,
    taken.map((t) => ({ state: t.name, sizes: t.read.sizes }))
  );
  fs.writeFileSync(path.join(SNAPSHOT_DIR, "schema.sized.json"), JSON.stringify(sized, null, 1));
  const { model, runs } = runOnSnapshots(sized.schema, taken);
  const run = (name: string) => runs.find((r) => r.name === name)!;

  // activeLayer.isEmpty for each kind of layer, empty and not, with Clear Layer following it (F17)
  const isEmpty = model.terms.get("activeLayer.isEmpty")!;
  const emptiness = (name: string) => {
    const r = run(`requires: ${name}`);
    return [r.snapshot.values.get(isEmpty), r.snapshot.commands.get("layer.clear()")?.enabled];
  };
  expect(emptiness("fresh, paint mode")).toEqual([true, false]);
  expect(emptiness("a painted raster layer")).toEqual([false, true]);
  expect(emptiness("a vector layer on top")).toEqual([true, false]);
  expect(emptiness("three shapes, the top one selected")).toEqual([false, true]);

  // in every state, each control's presence agrees with the page read without the adapter,
  // and a few sizes agree with Playwright's boundingBox
  for (const r of runs) {
    expect(presenceAgainstPage(r.snapshot, dom[r.name]), r.name).toEqual([]);
  }
  expect(Object.keys(boxes).length).toBe(5);
  for (const [key, side] of Object.entries(boxes)) {
    const id = Object.keys(boxed!.sizes).find((n) => n.endsWith(`/${key}`));
    expect(id, key).toBeDefined();
    expect(boxed!.sizes[id!], key).toBeCloseTo(side, 1);
  }

  // the new states: what a closed page holds is left out, and so is a collapsed panel's
  // contents; a rename in progress keeps the layer's rename control, which is its row (F26)
  const leftOutOn = (read: SnapshotRead, why: string) =>
    read.leftOut.filter((l) => l.endsWith(`: ${why}`)).map((l) => l.slice(5, l.indexOf(": ")));
  expect(leftOutOn(closedPage, "on a tab page that is not open")).toContain(
    "paint_properties/cmd:shape.order(dir=1)"
  );
  expect(
    closedPage.snapshot.nodes.filter((n) => /shape\.order|doc\.shapes/.test(n.id.subject))
  ).toEqual([]);
  expect(leftOutOn(collapsed, "in a collapsed panel")).toContain(
    "paint_properties/prop:tools.useFill"
  );
  expect(
    renaming.snapshot.nodes.some(
      (n) => n.id.kind === "name" && n.id.subject === `Layer/${activeId}`
    )
  ).toBe(true);

  // the two-canvas states: one instance for each canvas, holding what the editor itself holds,
  // and the one in use the canvas the key was sent to
  for (const [read, views, inUse] of [
    [ownKey, ownKeyViews, second.areaId],
    [fromMenu, fromMenuViews, first.areaId],
    [hovered, hoveredViews, first.areaId],
    [focused, focusedViews, first.areaId],
  ] as const) {
    expect(read.snapshot.activeInstance).toBe(canvasInstance(inUse));
    const recorded = (read.snapshot.instances ?? []).map((record) => ({
      id  : record.id,
      zoom: record.values.find(([path]) => path === "canvases[n].zoom")?.[1],
    }));
    expect(recorded).toEqual(views.map((v) => ({ id: canvasInstance(v.areaId), zoom: v.zoom })));
  }
  console.log(JSON.stringify({ ownKeyViews, fromMenuViews, hoveredViews, focusedViews }));

  // 1. Undo, Redo and New Raster Layer each have a button, a menu row and a hotkey
  const THREE = ["app.undo()", "app.redo()", "layer.add(type='RASTER')"];
  for (const command of THREE) {
    const vias = model.routes.filter((r) => r.command === command).map((r) => r.via);
    expect(vias.sort(), command).toEqual(["button", "hotkey", "menu"]);
  }
  // house.controls-follow-commands compares the button and the menu row with the command's
  // answer, in a snapshot where the command refuses and one where it may run
  const follows = (name: string, command: string, popup: string, scope: string) => {
    const r = run(name);
    const status = (id: string) =>
      r.findings.find((f) => f.rule === "house.controls-follow-commands" && f.subject === id)
        ?.status;
    return [
      r.snapshot.commands.get(command)?.enabled,
      status(nodeId({ scope: popup, key: `cmd:${command}` })),
      status(nodeId({ scope, key: `cmd:${command}` })),
    ];
  };
  // the button follows the command as the menu row does (F1)
  const REFUSES = [false, "observed", "observed"];
  const RUNS = [true, "observed", "observed"];
  expect(follows("menu Edit open, fresh", "app.undo()", "menu.Edit", "paint_canvas")).toEqual(
    REFUSES
  );
  expect(follows("menu Edit open, after edits", "app.undo()", "menu.Edit", "paint_canvas")).toEqual(
    RUNS
  );
  expect(follows("menu Edit open, fresh", "app.redo()", "menu.Edit", "paint_canvas")).toEqual(
    REFUSES
  );
  expect(
    follows("menu Edit open, after an undo", "app.redo()", "menu.Edit", "paint_canvas")
  ).toEqual(RUNS);
  const raster = "layer.add(type='RASTER')";
  expect(follows("menu Layer open, fresh", raster, "menu.Layer", "paint_layers")).toEqual(RUNS);
  // New Raster Layer refuses in no snapshot, so its refused side is never seen
  expect(runs.filter((r) => r.snapshot.commands.get(raster)?.enabled === false)).toEqual([]);

  // every scope a snapshot records a control in is listed open, and the only open scopes with
  // no control recorded are header scopes, whose keymaps are live while the app runs
  for (const r of runs) {
    const recorded = new Set(
      [...r.snapshot.nodes.keys()].map((id) => id.slice(0, id.indexOf("/")))
    );
    expect(
      [...recorded].filter((scope) => !r.snapshot.openScopes.includes(scope)),
      r.name
    ).toEqual([]);
    expect(
      r.snapshot.openScopes.filter(
        (scope) => !recorded.has(scope) && model.scopes.get(scope)?.kind !== "header"
      ),
      r.name
    ).toEqual([]);
  }

  // 2. what the paint mode snapshot marks absent is what only the shape mode page draws, and
  // the other way round; the pages are compared with no help from the adapter
  // the canvas's surface is recorded present in each canvas, in every state, since every state
  // shows each canvas (uxmodel_surfaces.spec.ts compares it with the page)
  const surfaces = [...model.nodes].filter(([, n]) => n.roles.includes("pointer-surface"));
  expect(surfaces.map(([id]) => id)).toEqual(["paint_canvas/surface:view"]);
  for (const t of taken) {
    const recorded = (t.read.snapshot.instances ?? []).map(
      (record) =>
        t.read.snapshot.nodes.find(
          (node) =>
            node.instance === record.id &&
            `${node.id.scope}/${node.id.kind}:${node.id.subject}` === "paint_canvas/surface:view"
        )?.present
    );
    expect(recorded.length, t.name).toBeGreaterThan(0);
    expect(recorded, t.name).toEqual(recorded.map(() => true));
  }
  const absent = (name: string) =>
    allNodes(run(name).snapshot)
      .filter(([id, s]) => !s.present && !id.startsWith("menu"))
      .map(([id]) => boundPath(id));
  const only = (a: string, b: string) =>
    dom[a].shown.filter((entry) => !dom[b].shown.includes(entry));
  const PAINT = "adapter: paint mode";
  const SHAPE = "adapter: shape mode, active shape";
  expect(run(PAINT).name).toBe(PAINT);
  expect([...new Set(absent(PAINT))].sort()).toEqual(only(SHAPE, PAINT));
  expect([...new Set(absent(SHAPE))].sort()).toEqual(only(PAINT, SHAPE));
  // the Document page's controls are left out, and nothing else
  for (const name of [PAINT, SHAPE]) {
    const leftOut = taken.find((t) => t.name === name)!.read.leftOut;
    expect(leftOut.filter((l) => !l.endsWith(": on a tab page that is not open"))).toEqual([]);
  }

  // 3. a rule over raster layers and one over vector layers, each decided
  const layered = check(model, { name: "layers", rules: layerRules(model), profile: DESKTOP });
  expect(
    layered
      .filter((f) => f.rule.startsWith("paint."))
      .map((f) => `${f.status} ${f.rule} ${f.given ?? ""}`)
  ).toEqual([
    "proved paint.no-shape-edits-on-a-raster-layer ",
    "proved paint.select-all-on-an-editable-vector-layer ",
  ]);

  // 4. with a clipboard that answers late, paste is pending, and its menu row disabled until
  // the menu's own question settles; the reader's own question is still pending after that
  const PENDING = { id: "shape.paste()", enabled: false, pending: true };
  expect(rowWhileWaiting).toBe("true");
  expect(waiting.snapshot.commands.find((c) => c.id === "shape.paste()")).toEqual(PENDING);
  expect(waiting.pendingRows).toEqual({ "shape.paste()": "true" });
  expect(answered.snapshot.commands.find((c) => c.id === "shape.paste()")).toEqual(PENDING);
  expect(answered.pendingRows).toEqual({ "shape.paste()": "false" });

  // 5. a shape's measured press target is in the evidence; min-target reads nodes only
  const targets = taken.flatMap(
    (t) => (t.read.extras?.shapeTargets ?? []) as { run: number; zoom: number }[]
  );
  expect(targets.length).toBeGreaterThan(0);
  // a press within the theme's PickTolerance (6 CSS pixels) of the line picks it, at any zoom
  // (canvas_editor.ts; LineShape.hitTest in shape.ts), so its target is 12 pixels across
  expect(Math.min(...targets.map((t) => t.run))).toBeCloseTo(12, 0);
  const minTarget = runs.flatMap((r) => r.findings).filter((f) => f.rule === "house.min-target");
  expect(minTarget.filter((f) => /shape/i.test(f.subject))).toEqual([]);

  // the committed views last, so a check above that can fail is not hidden behind a stale view
  view(SIZES_VIEW, sizesText(sized, taken, tabs));
  view(FINDINGS_VIEW, findingsText(runs));
  console.log(
    JSON.stringify({
      smallestShapeTarget: Math.min(...targets.map((t) => t.run)),
      leftOut            : taken.flatMap((t) => t.read.leftOut.map((l) => `${t.name}: ${l}`)),
    })
  );
});
