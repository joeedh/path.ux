import { expect, test, type Page } from "@playwright/test";

import { type SnapshotRead } from "../../scripts/uxadapter/snapshot";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { nextFrames, screenPasses } from "./app";
import { canvasInstance, splitCanvas } from "./uxmodel_canvases";
import { openReader } from "./uxmodel_states";

// The canvas's surface as a snapshot records it, held to the canvas views Playwright sees: one
// canvas, two, and two with one of their areas closed again

type SurfaceWindow = {
  readPaintModel(): Promise<{ schema: SchemaJSON }>;
  readSnapshot(schema: SchemaJSON): Promise<SnapshotRead>;
};

const SURFACE = "paint_canvas/surface:view";

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await openReader(page);
  schema = (await page.evaluate(() => (window as unknown as SurfaceWindow).readPaintModel()))
    .schema;
  await page.close();
});

/** Each canvas instance the snapshot lists, with whether it records the surface present. */
async function recorded(page: Page) {
  await screenPasses(page);
  const read = await page.evaluate(
    (s) => (window as unknown as SurfaceWindow).readSnapshot(s),
    schema
  );
  return Object.fromEntries(
    (read.snapshot.instances ?? []).map((record) => [
      record.id,
      read.snapshot.nodes.find(
        (node) =>
          node.instance === record.id &&
          `${node.id.scope}/${node.id.kind}:${node.id.subject}` === SURFACE
      )?.present ?? false,
    ])
  );
}

/** The canvas views Playwright sees, by the instance of the area each sits in. */
async function seen(page: Page) {
  const views = page.locator("paint-canvas-view-x");
  const out: Record<string, boolean> = {};
  for (const view of await views.all()) {
    const areaId = await view.evaluate((el) => {
      // the editor that holds the view, found by walking out through shadow roots
      for (let at: Node | null = el; at !== null;) {
        const id = (at as { _area_id?: number })._area_id;
        if (
          at instanceof HTMLElement &&
          at.tagName === "PAINT-CANVAS-EDITOR-X" &&
          id !== undefined
        ) {
          return id;
        }
        at = at.parentNode instanceof ShadowRoot ? at.parentNode.host : at.parentNode;
      }
      return undefined;
    });
    if (areaId !== undefined) {
      out[canvasInstance(areaId)] = await view.isVisible();
    }
  }
  return out;
}

test("the canvas surface is recorded where Playwright sees a canvas view", async ({ page }) => {
  await openReader(page);
  const one = await recorded(page);
  expect(Object.keys(one)).toHaveLength(1);
  expect(one).toEqual(await seen(page));

  await splitCanvas(page);
  const two = await recorded(page);
  expect(Object.keys(two)).toHaveLength(2);
  expect(two).toEqual(await seen(page));
  expect(Object.values(two)).toEqual([true, true]);

  // the second canvas's area closed, as the area's own close does it
  await page.evaluate(() => {
    type Sarea = { area?: { _area_id: number; constructor: { define(): { areaname: string } } } };
    const screen = (
      window as unknown as {
        C: { screen: { sareas: Sarea[]; collapseArea(sarea: Sarea): void } };
      }
    ).C.screen;
    const canvases = screen.sareas.filter(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    );
    screen.collapseArea(canvases[1]);
  });
  await expect.poll(async () => (await page.locator("paint-canvas-view-x").all()).length).toBe(1);
  await nextFrames(page);
  const closed = await recorded(page);
  expect(Object.keys(closed)).toHaveLength(1);
  expect(closed).toEqual(await seen(page));
});
