import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { iconmanager, setTheme, UIBase, type ContextLike } from "path.ux";

import cconst from "../../scripts/config/const";
import { PaintAppState } from "../../paint/core/appstate";
import { instancedTheme } from "../../paint/core/theme";
import type { LayerList } from "../../paint/editors/layers/layer_list";
import "../../paint/editors/layers/layer_list";

// The touch shell's Layers sheet: a finger has no Shift, so each shape row has a check box that
// adds its shape to the selection or takes it out, as Shift+click does (design Q8)

beforeAll(() => {
  // the list reads paint's theme, which the app sets as it starts
  setTheme(instancedTheme);
  // no icon sheet loads here, so each gets a stand-in image for the row's toggles
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

afterEach(() => {
  cconst.mobile = "auto";
});

/** A vector layer with two shapes, nothing selected, under a list built in the touch shell. */
async function setUp(mobile: boolean) {
  cconst.mobile = mobile;
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  await ctx.api.execTool(ctx, "layer.add(type='VECTOR')");
  await ctx.api.execTool(ctx, "shape.add(type='RECT' x1=10 y1=10 x2=50 y2=50)");
  await ctx.api.execTool(ctx, "shape.add(type='ELLIPSE' x1=60 y1=10 x2=90 y2=50)");
  await ctx.api.execTool(ctx, "shape.select_none()");

  const list = UIBase.createElement("paint-layer-list-x") as LayerList;
  list.ctx = ctx as never;
  document.body.appendChild(list);
  list.update();
  return { state, list };
}

function box(list: LayerList, id: number) {
  return list.shadowRoot!.querySelector<HTMLElement>(
    `[data-shape-id="${id}"] [data-toggle="select"]`
  );
}

/** Clicks the check box of shape `id`, then waits for the command it runs. */
async function check(list: LayerList, id: number) {
  box(list, id)!.click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  list.update();
}

describe("the Layers list's check boxes", () => {
  test("two boxes select two shapes, and a second click takes one out", async () => {
    const { state, list } = await setUp(true);
    const [a, b] = state.doc.allShapes.map((s) => s.id);

    await check(list, a);
    await check(list, b);
    expect(state.doc.selection.slice().sort()).toEqual([a, b].sort());
    expect(box(list, a)!.getAttribute("aria-checked")).toBe("true");

    await check(list, a);
    expect(state.doc.selection).toEqual([b]);
    expect(box(list, a)!.getAttribute("aria-checked")).toBe("false");
    list.remove();
  });

  test("a box leaves the other shapes selected, as Shift+click does", async () => {
    const { state, list } = await setUp(true);
    const [a, b] = state.doc.allShapes.map((s) => s.id);
    // a plain click on a row selects that shape alone
    list.shadowRoot!.querySelector<HTMLElement>(`[data-shape-id="${a}"]`)!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    list.update();
    expect(state.doc.selection).toEqual([a]);

    await check(list, b);
    expect(state.doc.selection.slice().sort()).toEqual([a, b].sort());
    list.remove();
  });

  test("the desktop's rows have no box", async () => {
    const { state, list } = await setUp(false);
    expect(box(list, state.doc.allShapes[0].id)).toBeNull();
    list.remove();
  });
});
