import { expect, test } from "@playwright/test";

import { openReader } from "./uxmodel_states";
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

test("FAULT U3: Move Layer up and down share a label in the menu and a tooltip in Layers", () => {
  expect(subjects(found, "paint.distinct-names")).toEqual(
    expect.arrayContaining([
      'menu.Layer label "Move Layer"',
      'paint_layers tooltip "Move the active layer up or down"',
    ])
  );
});

test("FAULT U4: the View menu has two rows called Zoom, and shows a key as Key1", () => {
  expect(subjects(found, "paint.distinct-names")).toContain('menu.View label "Zoom"');
  expect(subjects(found, "paint.hotkey-text")).toContain("menu.View/cmd:view.actual_size()");
});

test("FAULT U5: hotkey text is written two ways", () => {
  expect(subjects(found, "paint.hotkey-text")).toEqual([
    "menu.Edit/cmd:app.redo()",
    "menu.File/cmd:app.save_as()",
    "menu.Layer/cmd:layer.add(type='RASTER')",
    "menu.View/cmd:view.actual_size()",
    "paint_canvas/cmd:app.redo()",
  ]);
});

test("FAULT U6: Raise and Lower have no menu row", () => {
  expect(subjects(found, "paint.shape-commands-in-menus")).toEqual([
    "shape.order(dir=-1)",
    "shape.order(dir=1)",
  ]);
});

test("FAULT U7: the mode and tool buttons' tooltips name no hotkey", () => {
  expect(subjects(found, "paint.tooltip-names-hotkey")).toEqual(
    expect.arrayContaining(
      ["mode[PAINT]", "mode[SHAPE]", "shapeTool[SELECT]", "shapeTool[RECT]"].map(
        (key) => `paint_canvas/prop:tools.${key}`
      )
    )
  );
});

test("FAULT U28: deleting a brush cannot be undone", () => {
  expect(subjects(found, "paint.removals-undoable")).toEqual(["brush.delete()"]);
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
