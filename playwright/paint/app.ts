import type { Page } from "@playwright/test";

import { PAINT_PAGE } from "../location";

// helpers the paint app's specs share: opening the app, frames, document coordinates, a drag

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
  await page.goto(PAINT_PAGE);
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
