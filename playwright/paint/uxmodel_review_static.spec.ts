import { expect, test } from "@playwright/test";

import { KEY_WAIVERS, ROUTE_WAIVERS } from "../../paint/uxmodel/rules";
import { openReader } from "./uxmodel_states";
import { waivedLines } from "./uxmodel_trace_view";
import {
  readApp,
  snapshotFindings,
  staticFindings,
  subjects,
  type AppRead,
} from "./uxmodel_review_session";

// The findings of the UX review that the paint app's desktop rule set reports from the model
// alone, or from one snapshot, pinned as known faults of the app. The step that fixes one flips
// its test. Run `pnpm run build` first

let app: AppRead;
let found: ReturnType<typeof staticFindings>;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  app = await readApp(page);
  found = staticFindings(app);
  await page.close();
});

test("U3: the menu labels (F10) and the Layers tooltips (F11) of Move Layer differ", () => {
  expect(subjects(found, "paint.distinct-names")).toEqual([]);
  expect(subjects(found, "paint.distinct-names", "proved")).toEqual(
    expect.arrayContaining([
      'menu.Layer label "Move Layer Up"',
      'paint_layers tooltip "Move the active layer up"',
      'paint_layers tooltip "Add a raster layer above the active one"',
    ])
  );
});

test("U4: the View menu names Zoom In and Zoom Out, and shows Actual Size's key as 1 (F10)", () => {
  expect(subjects(found, "paint.distinct-names")).not.toContain('menu.View label "Zoom"');
  expect(subjects(found, "paint.hotkey-text")).not.toContain("menu.View/cmd:view.actual_size()");
});

test("U5: every hotkey text is written one way (F10)", () => {
  expect(subjects(found, "paint.hotkey-text")).toEqual([]);
  expect(subjects(found, "paint.hotkey-text", "proved")).toEqual(
    expect.arrayContaining([
      "menu.Edit/cmd:app.redo()",
      "menu.File/cmd:app.save_as()",
      "menu.Layer/cmd:layer.add(type='RASTER')",
      "menu.View/cmd:view.actual_size()",
      "paint_canvas/cmd:app.redo()",
    ])
  );
});

test("every command with no menu or button route is waived, each with its reason (F14)", () => {
  const rule = "house.every-command-is-visible";
  expect(subjects(found, rule)).toEqual([]);
  expect(subjects(found, rule, "waived")).toEqual(ROUTE_WAIVERS.map((w) => w.subject).sort());
  // a waiver that excuses nothing is reported stale, as a violation of its rule
  expect(found.filter((f) => f.message.includes("does not report it"))).toEqual([]);
});

test("the views list each waived result with its waiver's reason", () => {
  const lines = waivedLines([{ findings: found }]);
  expect(lines).toHaveLength(ROUTE_WAIVERS.length + KEY_WAIVERS.length);
  expect(lines).toContain(
    `house.every-command-is-visible | paint.stroke | ${ROUTE_WAIVERS.find((w) => w.subject === "paint.stroke")!.why}`
  );
});

test("U6: Raise and Lower have Edit menu rows (F12)", () => {
  expect(subjects(found, "paint.shape-commands-in-menus")).toEqual([]);
  expect(subjects(found, "paint.shape-commands-in-menus", "proved")).toEqual(
    expect.arrayContaining(["shape.order(dir=-1)", "shape.order(dir=1)"])
  );
});

test("U7: the mode and tool buttons' tooltips name their hotkeys (F13)", () => {
  const buttons = ["mode[PAINT]", "mode[SHAPE]", "shapeTool[SELECT]", "shapeTool[RECT]"].map(
    (key) => `paint_canvas/prop:tools.${key}`
  );
  expect(subjects(found, "paint.tooltip-names-hotkey")).toEqual([]);
  expect(subjects(found, "paint.tooltip-names-hotkey", "proved")).toEqual(
    expect.arrayContaining(buttons)
  );
});

test("U28: deleting a brush can be undone (F20)", () => {
  expect(subjects(found, "paint.removals-undoable")).toEqual([]);
  expect(subjects(found, "paint.removals-undoable", "proved")).toContain("brush.delete()");
});

test("FAULT U43: the Up button and the layer row's toggles are under 24 pixels", async ({
  page,
}) => {
  await openReader(page);
  const sized = await snapshotFindings(page, app);
  expect(subjects(sized, "paint.target-size")).toEqual(
    expect.arrayContaining([
      "paint_layers/cmd:layer.move(dir=1)",
      "paint_layers/locked:Layer/*",
      "paint_layers/visible:Layer/*",
    ])
  );
});
