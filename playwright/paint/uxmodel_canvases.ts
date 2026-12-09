import { expect, type Page } from "@playwright/test";

import { nextFrames } from "./app";

// The paint app's canvases, read and driven from the page with no help from the adapter

/** What one canvas shows, read from the editor itself. */
export interface CanvasView {
  readonly areaId: number;
  readonly zoom: number;
  readonly panX: number;
  readonly panY: number;
  readonly spaceDown: boolean;
  /** The middle of its drawing, in CSS pixels. */
  readonly middle: { readonly x: number; readonly y: number };
}

/** Each canvas editor of the screen, in the screen's order. */
export function canvasViews(page: Page): Promise<CanvasView[]> {
  return page.evaluate(() => {
    type Canvas = Element & {
      _area_id: number;
      zoom: number;
      panX: number;
      panY: number;
      spaceDown: boolean;
      view: { canvas: HTMLCanvasElement };
      constructor: { define(): { areaname: string } };
    };
    const C = (window as unknown as { C: { screen: { sareas: { area?: Canvas }[] } } }).C;
    return C.screen.sareas
      .map((s) => s.area)
      .filter((a): a is Canvas => a?.constructor.define().areaname === "paint_canvas")
      .map((a) => {
        const rect = a.view.canvas.getBoundingClientRect();
        return {
          areaId   : a._area_id,
          zoom     : a.zoom,
          panX     : a.panX,
          panY     : a.panY,
          spaceDown: a.spaceDown,
          middle   : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        };
      });
  });
}

/**
 * Splits the first canvas in two, side by side, and waits for the second to be drawn and to have
 * measured its view: until then a zoom key scales about the corner (faults_pinned.spec.ts).
 */
export async function splitCanvas(page: Page) {
  await page.evaluate(() => {
    type Screen = {
      sareas: { area?: { constructor: { define(): { areaname: string } } } }[];
      splitArea(sarea: unknown, t?: number, horiz?: boolean): unknown;
    };
    const screen = (window as unknown as { C: { screen: Screen } }).C.screen;
    const canvas = screen.sareas.find(
      (s) => s.area?.constructor.define().areaname === "paint_canvas"
    );
    screen.splitArea(canvas, 0.5, false);
  });
  await expect.poll(async () => (await canvasViews(page)).length).toBe(2);
  await page.waitForFunction(() => {
    type Canvas = { view?: { width: number }; constructor: { define(): { areaname: string } } };
    const C = (window as unknown as { C: { screen: { sareas: { area?: Canvas }[] } } }).C;
    return C.screen.sareas
      .map((s) => s.area)
      .filter((a) => a?.constructor.define().areaname === "paint_canvas")
      .every((a) => (a?.view?.width ?? 0) > 0);
  });
  await nextFrames(page);
}

/** Moves the pointer over the middle of the n-th canvas, so the screen sends keys to it. */
export async function pointAtCanvas(page: Page, n: number) {
  const views = await canvasViews(page);
  await page.mouse.move(views[n].middle.x, views[n].middle.y);
  await nextFrames(page);
  return views[n];
}

/** The id the adapter gives a canvas's instance. */
export function canvasInstance(areaId: number) {
  return `paint_canvas#${areaId}`;
}

/**
 * The middle of the drawn control whose tool is `command`, found by its meta tag: an open menu's
 * row, or a tool button.
 */
export async function commandAt(page: Page, command: string, kind: "row" | "button" = "row") {
  let at: { x: number; y: number } | undefined;
  const find = () =>
    page.evaluate(
      ({ command, kind }) => {
        const all = (root: ParentNode): Element[] =>
          Array.from(root.querySelectorAll("*")).flatMap((el) => [
            el,
            ...(el.shadowRoot ? all(el.shadowRoot) : []),
          ]);
        const row = all(document).find((el) => {
          const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
          const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
          const tools = [...(tags?.values() ?? [])].flatMap(
            (tag) => (tag as { tools?: { fullPath?: string }[] }).tools ?? []
          );
          return (
            el instanceof HTMLLIElement === (kind === "row") &&
            el.checkVisibility() &&
            tools.some((tool) => tool.fullPath === command)
          );
        });
        const rect = row?.getBoundingClientRect();
        return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      },
      { command, kind }
    );
  await expect
    .poll(async () => (at = await find()) !== undefined, { message: `the ${kind} ${command}` })
    .toBe(true);
  return at!;
}

/**
 * How many discard questions are open (F23), each found by its Discard button's meta tag rather
 * than by its popup, since an open menu is a popup too.
 */
export function questionsOpen(page: Page) {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    return all(document).filter((el) => {
      const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
      const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
      const tools = [...(tags?.values() ?? [])].flatMap(
        (tag) => (tag as { tools?: { fullPath?: string }[] }).tools ?? []
      );
      return (
        !(el instanceof HTMLLIElement) &&
        el.checkVisibility() &&
        tools.some((tool) => tool.fullPath?.startsWith("paint.discard_and_"))
      );
    }).length;
  });
}
