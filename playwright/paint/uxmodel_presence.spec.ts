import { type Page } from "@playwright/test";

import { PLAYWRIGHT_HOST } from "../location";
import { expect, nextFrames, test } from "./app";
import { gotoApp } from "./spec_traces";

// The shape panel's presence condition, `tools.mode = SHAPE and doc.activeShape is not empty`,
// held against the page in a state the adapter does not drive: a selection whose active shape
// was toggled off. Run `pnpm run build` first

const READER_PAGE = `${PLAYWRIGHT_HOST}/paint/uxmodel/index.html`;

type PageCtx = {
  api: {
    execTool(ctx: unknown, path: string): Promise<unknown>;
    parseToolPath(path: string): new () => {
      inputs: { ids: { setValue(v: number[]): void }; mode: { setValue(v: number): void } };
    };
  };
  toolstack: { execTool(ctx: unknown, op: unknown): Promise<unknown> };
  doc: { selection: number[]; activeShape: number };
  screen?: { sareas: { area?: { view?: { canvas: HTMLCanvasElement } } }[] };
};

/** The drawn widgets bound to a shape's field, found with no help from the adapter. */
function drawnShapeFields(page: Page) {
  return page.evaluate(() => {
    let count = 0;
    const walk = (node: Element | ShadowRoot) => {
      for (const el of Array.from(node.children)) {
        const path = el.getAttribute("datapath");
        const box = el.getBoundingClientRect();
        if (path?.startsWith("doc.shapes[") && box.width > 0 && box.height > 0) {
          count++;
        }
        if (el.shadowRoot) {
          walk(el.shadowRoot);
        }
        walk(el);
      }
    };
    walk(document.body);
    return count;
  });
}

test("the shape panel shows exactly while a shape is active in shape mode", async ({ page }) => {
  await gotoApp(page, READER_PAGE);
  await page.waitForFunction(() =>
    (window as unknown as { C?: PageCtx }).C?.screen?.sareas.some((s) => s.area?.view?.canvas.width)
  );
  await nextFrames(page);

  await page.evaluate(async () => {
    const C = (window as unknown as { C: PageCtx }).C;
    // the mode by its tool, so the Properties editor builds the shape mode's panels
    await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
    await C.api.execTool(C, "layer.add(type='VECTOR')");
    await C.api.execTool(C, "shape.add(x1=10 y1=10 x2=60 y2=60)");
    await C.api.execTool(C, "shape.add(x1=80 y1=10 x2=130 y2=60)");
    await C.api.execTool(C, "shape.select_all()");
  });
  await nextFrames(page);
  const active = () => page.evaluate(() => (window as unknown as { C: PageCtx }).C.doc.activeShape);
  expect(await active()).not.toBe(-1);
  await expect.poll(() => drawnShapeFields(page)).toBeGreaterThan(0);

  // toggling the active shape off leaves the other selected
  await page.evaluate(async () => {
    const C = (window as unknown as { C: PageCtx }).C;
    const Select = C.api.parseToolPath("shape.select");
    const op = new Select();
    op.inputs.ids.setValue([C.doc.activeShape]);
    // SelectModes.TOGGLE (shape_ops.ts)
    op.inputs.mode.setValue(2);
    await C.toolstack.execTool(C, op);
  });
  await nextFrames(page);
  const selection = await page.evaluate(
    () => (window as unknown as { C: PageCtx }).C.doc.selection.length
  );
  expect(selection).toBe(1);
  // the selection stays, the active shape goes (shape_ops.ts SelectShapesOp), and so does the panel
  expect(await active()).toBe(-1);
  await expect.poll(() => drawnShapeFields(page), { message: "the panel is drawn" }).toBe(0);
});
