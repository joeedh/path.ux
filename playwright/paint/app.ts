import { test as base, type Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";
import { foreignServer, staleBuild } from "./build_guard";
import { beginTest, endTest, gotoApp } from "./spec_traces";

// helpers the paint app's specs share: the test fixture, opening the app, frames, document
// coordinates, a drag

export { expect } from "@playwright/test";

/**
 * The paint specs' `test`. Each worker first checks that the bundles are newer than the source
 * and that the server is this checkout's; with UXMODEL_RECORD_SPECS=1 each test's page is recorded.
 */
export const test = base.extend<{ specTrace: void }, { paintGuard: void }>({
  paintGuard: [
    // Playwright reads a fixture's dependencies from its destructured first argument
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const why = staleBuild() ?? (await foreignServer());
      if (why) throw new Error(why);
      await use();
    },
    { scope: "worker", auto: true },
  ],
  specTrace: [
    async ({ page }, use, info) => {
      beginTest(page, info);
      await use();
      await endTest();
    },
    { auto: true },
  ],
});

export type CanvasEditorLike = {
  panX: number;
  panY: number;
  zoom: number;
  view: { canvas: HTMLCanvasElement };
  constructor: { define(): { areaname: string } };
};
export type ScreenAreaLike = { area?: CanvasEditorLike };
export type PaintWindow = {
  C: {
    doc: { active: { pixels: Uint8ClampedArray } };
    toolstack: { cur: number; length: number };
    screen: {
      sareas: ScreenAreaLike[];
      splitArea(sarea: ScreenAreaLike, t?: number, horiz?: boolean): ScreenAreaLike;
    };
  };
};

export async function openApp(page: Page) {
  await gotoApp(page, PAINT_PAGE);
  await page.waitForFunction(() => {
    const C = (window as unknown as Partial<PaintWindow>).C;
    return C?.screen?.sareas.some((s) => s.area?.view?.canvas.width);
  });
  await nextFrames(page);
}

/** Waits for two animation frames, so the frame loop has drawn what changed. */
export function nextFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

/**
 * Waits until the screen has finished `passes` whole update passes, each begun after the call.
 * The screen updates its editors from a 150 ms timer, a 20 ms slice of the widget tree per tick,
 * and an editor builds what a change asks for (the mode's panels, a new shape's panel) only when
 * a pass reaches its `update()`. So a pass begun after the change is the one that shows it, and
 * one more lets the widgets that pass built run their own first `update()`.
 */
export function screenPasses(page: Page, passes = 2) {
  return page.evaluate(
    (passes) =>
      new Promise<void>((resolve, reject) => {
        // the tasklet of the pass in progress, or undefined between passes
        type Screen = { _update_gen?: object };
        const screen = (window as unknown as { C: { screen: Screen } }).C.screen;
        let before = screen._update_gen;
        let current: object | undefined;
        let done = 0;
        const deadline = performance.now() + 15_000;
        const check = () => {
          const gen = screen._update_gen;
          if (current === undefined) {
            if (gen !== undefined && gen !== before) {
              current = gen;
            }
          } else if (gen !== current) {
            if (++done >= passes) {
              resolve();
              return;
            }
            before = current;
            current = gen !== undefined && gen !== before ? gen : undefined;
          }
          if (performance.now() > deadline) {
            reject(new Error(`the screen finished ${done} of ${passes} update passes`));
            return;
          }
          requestAnimationFrame(check);
        };
        check();
      }),
    passes
  );
}

/** The page position of a document point in the n-th canvas. */
export async function docToPage(page: Page, x: number, y: number, n = 0) {
  return page.evaluate(
    ({ x, y, n }) => {
      const C = (window as unknown as PaintWindow).C;
      const editor = C.screen.sareas
        .map((s) => s.area)
        .filter((a) => a?.constructor.define().areaname === "paint_canvas")[n]!;
      const rect = editor.view.canvas.getBoundingClientRect();
      return {
        x: rect.left + editor.panX + x * editor.zoom,
        y: rect.top + editor.panY + y * editor.zoom,
      };
    },
    { x, y, n }
  );
}

/** How many pixels of the active layer are not fully transparent. */
export function paintedPixels(page: Page) {
  return page.evaluate(() => {
    const pixels = (window as unknown as PaintWindow).C.doc.active.pixels;
    let n = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 0) {
        n++;
      }
    }
    return n;
  });
}

export async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number }
) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  }
  await page.mouse.up();
}

/** What the replaced file pickers keep on the window. */
export type MemoryFiles = {
  /** Files the replaced pickers hold, by name. */
  __files: Map<string, Blob>;
  /** The name the next save picker answers with, and the file the next open picker returns. */
  __saveName: string;
  __openName: string;
};

/** Replaces the File System Access pickers with ones that read and write `__files`. */
export function memoryPickers() {
  const win = window as unknown as MemoryFiles;
  win.__files = new Map();
  win.__saveName = "drawing.pxpaint";
  win.__openName = "drawing.pxpaint";

  const handle = (name: string) => ({
    name,
    getFile       : async () => new File([win.__files.get(name) ?? new Blob()], name),
    createWritable: async () => {
      const parts: BlobPart[] = [];
      return {
        write: async (data: BlobPart) => {
          parts.push(data);
        },
        close: async () => {
          win.__files.set(name, new Blob(parts));
        },
      };
    },
  });

  Object.assign(window, {
    showSaveFilePicker: async () => handle(win.__saveName),
    showOpenFilePicker: async () => [handle(win.__openName)],
  });
}
