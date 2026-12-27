import { type Page } from "@playwright/test";

import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { expect, screenPasses, test } from "./app";
import { canvasViews, commandAt, pointAtCanvas, splitCanvas } from "./uxmodel_canvases";
import { brushFieldAt, openRows } from "./uxmodel_dom";
import { openReader } from "./uxmodel_states";

// A read of the app's state, as a snapshot or as the recorder makes one, must leave the app as it
// found it: the same terms, the same canvas and active area named by the context, the same
// context wrangler, the same focus and the same undo stack, and the next command must do what it
// would have done

type ReadWindow = {
  readPaintModel(): Promise<{ schema: SchemaJSON }>;
  appFingerprint(schema: SchemaJSON): string;
  readLiveNow(schema: SchemaJSON): void;
  readSnapshot(schema: SchemaJSON): Promise<unknown>;
};

let schema: SchemaJSON;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await openReader(page);
  schema = (await page.evaluate(() => (window as unknown as ReadWindow).readPaintModel())).schema;
  await page.close();
});

type Read = "readLive" | "readSnapshot";

async function read(page: Page, how: Read) {
  await page.evaluate(
    ({ how, schema }) => {
      const w = window as unknown as ReadWindow;
      return how === "readLive" ? w.readLiveNow(schema) : w.readSnapshot(schema);
    },
    { how, schema }
  );
}

function fingerprint(page: Page) {
  return page.evaluate(
    (schema) => (window as unknown as ReadWindow).appFingerprint(schema),
    schema
  );
}

/** Points at a canvas, and waits until the screen sends keys to it. */
async function aimAt(page: Page, n: number) {
  await pointAtCanvas(page, n);
  await screenPasses(page);
}

/** Opens a menu-bar menu, and waits until its rows are drawn. */
async function openMenu(page: Page, name: string) {
  await page.locator(`dropbox-x[name="${name}"]`).click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
}

/**
 * The states read in: one canvas, two with the first used last, two with a field focused, a
 * menu-bar menu open, and the brush type's dropdown open.
 */
const STATES: { name: string; setup(page: Page): Promise<void> }[] = [
  {
    name : "one canvas, a key sent to it",
    setup: async (page) => {
      await aimAt(page, 0);
      await page.keyboard.press("]");
    },
  },
  {
    name : "two canvases, the first used last",
    setup: async (page) => {
      await splitCanvas(page);
      await aimAt(page, 1);
      await page.keyboard.press("=");
      await aimAt(page, 0);
      await page.keyboard.press("-");
    },
  },
  {
    name : "two canvases, the brush name field focused",
    setup: async (page) => {
      await splitCanvas(page);
      await aimAt(page, 0);
      await page.keyboard.press("-");
      const at = await brushFieldAt(page, "name");
      await page.mouse.click(at.x, at.y);
    },
  },
  {
    name : "two canvases, the second used last, the View menu open",
    setup: async (page) => {
      await splitCanvas(page);
      await aimAt(page, 1);
      await page.keyboard.press("=");
      await openMenu(page, "View");
    },
  },
  {
    name : "two canvases, the brush type's dropdown open",
    setup: async (page) => {
      await splitCanvas(page);
      await aimAt(page, 0);
      await page.keyboard.press("-");
      const at = await brushFieldAt(page, "type");
      await page.mouse.click(at.x, at.y);
      await expect.poll(async () => popupOpen(page)).toBe(true);
    },
  },
];

/** Whether a popup menu other than a menu bar's is open. */
function popupOpen(page: Page) {
  return page.evaluate(() => {
    const any = (root: ParentNode): boolean =>
      Array.from(root.querySelectorAll("*")).some(
        (el) =>
          el.tagName.toLowerCase() === "menu-x" || (el.shadowRoot !== null && any(el.shadowRoot))
      );
    return any(document);
  });
}

/**
 * Pauses the screen's own update passes once the one in progress is done. A pass pushes every
 * area's context in turn, so a fingerprint taken while one runs, or either side of a new one,
 * differs from another with no read between them.
 */
async function pausePasses(page: Page) {
  await page.evaluate(() => {
    type Screen = { unlisten(): void; update(): void; _update_gen?: object };
    const screen = (window as unknown as { C: { screen: Screen } }).C.screen;
    screen.unlisten();
    // the pass in progress is finished, as the screen's timer would have finished it
    while (screen._update_gen !== undefined) {
      screen.update();
    }
  });
}

function resumePasses(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { C: { screen: { listen(): void } } }).C.screen.listen()
  );
}

for (const state of STATES) {
  for (const how of ["readLive", "readSnapshot"] as const) {
    test(`${how} changes nothing: ${state.name}`, async ({ page }) => {
      await openReader(page);
      await state.setup(page);
      await screenPasses(page);
      await pausePasses(page);
      try {
        const before = await fingerprint(page);
        await read(page, how);
        expect(JSON.parse(await fingerprint(page))).toEqual(JSON.parse(before));
      } finally {
        await resumePasses(page);
      }
    });
  }
}

/**
 * Pauses the screen's own update passes once the one in progress is done, and sends a mousemove
 * to the layers editor, which pushes its context: the wrangler's last area is then the layers
 * editor until the passes resume. The move is sent to the editor rather than made with the mouse,
 * which would close an open menu.
 */
async function holdOnLayers(page: Page) {
  await pausePasses(page);
  return page.evaluate(() => {
    const find = (root: ParentNode): Element | undefined => {
      for (const el of Array.from(root.querySelectorAll("*"))) {
        if (el.tagName.toLowerCase() === "paint-layers-editor-x") {
          return el;
        }
        const inner = el.shadowRoot === null ? undefined : find(el.shadowRoot);
        if (inner !== undefined) {
          return inner;
        }
      }
      return undefined;
    };
    const editor = find(document) as (Element & { _area_id?: number }) | undefined;
    // not bubbling: an open popup's modal handler would copy back the wrangler it began with
    editor?.dispatchEvent(new MouseEvent("mousemove"));
    return editor?._area_id;
  });
}

// An update pass pushes every area's context in turn, and the screen runs its own passes, which
// would hide what a read's pass left; with them paused, the wrangler holds the area last pointed
// at, and a read must leave it there
for (const state of [STATES[0], ...STATES.slice(3)]) {
  for (const how of ["readLive", "readSnapshot"] as const) {
    test(`${how} leaves the wrangler where the pointer left it: ${state.name}`, async ({
      page,
    }) => {
      await openReader(page);
      await state.setup(page);
      await screenPasses(page);
      const layers = await holdOnLayers(page);
      try {
        const before = await fingerprint(page);
        expect((JSON.parse(before) as { wrangler: { lastArea?: number } }).wrangler.lastArea).toBe(
          layers
        );
        await read(page, how);
        expect(JSON.parse(await fingerprint(page))).toEqual(JSON.parse(before));
      } finally {
        await resumePasses(page);
      }
    });
  }
}

/** Zooms in from the View menu, and answers each canvas's zoom before and after. */
async function zoomFromMenu(page: Page) {
  const before = (await canvasViews(page)).map((v) => v.zoom);
  await page.locator('dropbox-x[name="View"]').click();
  await expect.poll(async () => (await openRows(page)).length).toBeGreaterThan(0);
  const row = await commandAt(page, "view.zoom(dir=1)");
  await page.mouse.click(row.x, row.y);
  await screenPasses(page);
  const after = (await canvasViews(page)).map((v) => v.zoom);
  return { before, after };
}

for (const state of STATES.slice(0, 2)) {
  test(`a read between two inputs does not change what the next one does: ${state.name}`, async ({
    page,
  }) => {
    const run = async (between?: Read) => {
      await openReader(page);
      await state.setup(page);
      await screenPasses(page);
      if (between !== undefined) {
        await read(page, between);
      }
      return zoomFromMenu(page);
    };
    const alone = await run();
    expect(alone.after).not.toEqual(alone.before);
    expect(await run("readLive")).toEqual(alone);
    expect(await run("readSnapshot")).toEqual(alone);
  });
}
