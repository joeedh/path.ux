import { afterEach, describe, expect, test, vi } from "vitest";
import {
  UIBase,
  clearPathWatchers,
  flushPathNotifications,
  type ContextLike,
  type PathWatchInfo,
} from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { CanvasEditor } from "../../paint/editors/canvas/canvas_editor";
import { LayersEditor } from "../../paint/editors/layers/layers_editor";
import type { LayerList } from "../../paint/editors/layers/layer_list";
import "../../paint/editors/layers/layer_list";
import { makeShape, ShapeTypes } from "../../paint/model/shape";
import { MAX_RADIUS, MIN_RADIUS } from "../../paint/ops/brush_ops";
import { AddLayerOp } from "../../paint/ops/layer_ops";
import { canRedo, canUndo } from "../../scripts/simple/app_ops";

// State that had no datapath before stage 4, read through the data API

function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  return { state, ctx, api: state.api };
}

/** A canvas editor that is never shown, with its view set. */
function canvas(panX: number, panY: number, zoom: number) {
  const editor = UIBase.createElement(CanvasEditor.define().tagname) as CanvasEditor;
  editor.setView(panX, panY, zoom);
  return editor;
}

describe("state the data API reads", () => {
  test("lastRefusal is the reason the status line shows", () => {
    const { state, ctx, api } = setup();
    expect(api.getValue(ctx, "lastRefusal")).toBe("");

    state.lastRefusal = "the active layer is locked";
    expect(api.getValue(ctx, "lastRefusal")).toBe("the active layer is locked");
  });

  test("toolstack.cur and toolstack.length follow a step, its undo and its redo", async () => {
    const { state, ctx, api } = setup();
    const read = () => [api.getValue(ctx, "toolstack.cur"), api.getValue(ctx, "toolstack.length")];
    expect(read()).toEqual([-1, 0]);

    await state.toolstack.execTool(ctx, new AddLayerOp());
    expect(read()).toEqual([0, 1]);

    await state.toolstack.undo();
    expect(read()).toEqual([-1, 1]);

    await state.toolstack.redo();
    expect(read()).toEqual([0, 1]);
  });

  test("canvases reaches each canvas editor by its area id", () => {
    const { state, ctx, api } = setup();
    const a = canvas(10, 20, 2);
    const b = canvas(-5, 7, 0.5);
    const closed = canvas(0, 0, 4);
    closed.closed = true;
    const layers = UIBase.createElement(LayersEditor.define().tagname) as LayersEditor;

    state.screen = {
      sareas: [{ editors: [a, layers] }, { editors: [b, closed] }],
    } as unknown as typeof state.screen;

    expect(api.getValue(ctx, `canvases[${a._area_id}].zoom`)).toBe(2);
    expect(api.getValue(ctx, `canvases[${a._area_id}].panX`)).toBe(10);
    expect(api.getValue(ctx, `canvases[${b._area_id}].panY`)).toBe(7);
    expect(api.getValue(ctx, `canvases[${b._area_id}].areaId`)).toBe(b._area_id);
    expect(api.getValue(ctx, `canvases[${b._area_id}].spaceDown`)).toBe(false);
    expect((ctx as unknown as { canvases: CanvasEditor[] }).canvases).toEqual([a, b]);

    expect(api.getValue(ctx, `layersEditors[${layers._area_id}].areaId`)).toBe(layers._area_id);
    // an editor never shown has no list, so nothing is being renamed
    expect(api.getValue(ctx, `layersEditors[${layers._area_id}].renaming`)).toBe(-1);
  });
});

describe("facts the UX model's preconditions read", () => {
  /** The keys of a list's members, as the adapter reads a list term. */
  function keys(api: ReturnType<typeof setup>["api"], ctx: ContextLike, path: string) {
    type ListPath = {
      getIter(api: unknown, owner: unknown): Iterable<unknown>;
      getKey(api: unknown, owner: unknown, item: unknown): unknown;
    };
    const found = api.resolvePath(ctx as never, path)!;
    const list = found.dpath.data as unknown as ListPath;
    return Array.from(list.getIter(api, found.value), (item) =>
      list.getKey(api, found.value, item)
    );
  }

  test("the active layer's kind, flags and place", () => {
    const { state, ctx, api } = setup();
    const read = (field: string) => api.getValue(ctx, `activeLayer.${field}`);
    const background = state.doc.activeLayer;
    expect([read("isVector"), read("visible"), read("locked")]).toEqual([false, true, false]);
    expect([read("isTop"), read("isBottom")]).toEqual([true, true]);
    expect(keys(api, ctx, "activeLayer.shapes")).toEqual([]);

    const layer = state.doc.makeVectorLayer();
    state.doc.layers.push(layer);
    state.doc.setActiveLayer(layer.id);
    layer.locked = true;
    layer.visible = false;
    expect([read("isVector"), read("visible"), read("locked")]).toEqual([true, false, true]);
    expect([read("isTop"), read("isBottom")]).toEqual([true, false]);

    state.doc.setActiveLayer(background);
    expect([read("isTop"), read("isBottom")]).toEqual([false, true]);

    // with no active layer every flag of the layer is false, and nothing selected can move
    state.doc.setActiveLayer(-1);
    expect(["isVector", "visible", "locked", "isTop", "isBottom"].map(read)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect([read("selectionAtTop"), read("selectionAtBottom")]).toEqual([true, true]);
    expect(keys(api, ctx, "activeLayer.shapes")).toEqual([]);
  });

  test("the active layer's shapes, and whether the selection can move up or down", () => {
    const { state, ctx, api } = setup();
    const layer = state.doc.makeVectorLayer();
    state.doc.layers.push(layer);
    state.doc.setActiveLayer(layer.id);
    const ids = [0, 1, 2].map((i) => {
      const shape = makeShape(ShapeTypes.RECT, state.doc.newId(), i, 0, i + 10, 10);
      layer.insertShape(shape);
      return shape.id;
    });
    const atTop = () => api.getValue(ctx, "activeLayer.selectionAtTop");
    const atBottom = () => api.getValue(ctx, "activeLayer.selectionAtBottom");
    expect(keys(api, ctx, "activeLayer.shapes")).toEqual(ids);

    // nothing selected, so nothing can move
    expect([atTop(), atBottom()]).toEqual([true, true]);
    state.doc.setSelection([ids[1]], ids[1]);
    expect([atTop(), atBottom()]).toEqual([false, false]);
    state.doc.setSelection([ids[2]], ids[2]);
    expect([atTop(), atBottom()]).toEqual([true, false]);
    state.doc.setSelection([ids[0], ids[1]], ids[1]);
    expect([atTop(), atBottom()]).toEqual([false, true]);

    // only the active layer's shapes, and none for a raster layer
    const other = state.doc.makeVectorLayer();
    state.doc.layers.push(other);
    const lone = makeShape(ShapeTypes.RECT, state.doc.newId(), 0, 0, 5, 5);
    other.insertShape(lone);
    state.doc.setActiveLayer(other.id);
    expect(keys(api, ctx, "activeLayer.shapes")).toEqual([lone.id]);
    state.doc.setActiveLayer(state.doc.layers[0].id);
    expect(keys(api, ctx, "activeLayer.shapes")).toEqual([]);
  });

  test("whether the toolstack can undo or redo, as the library's own functions say", async () => {
    const { state, ctx, api } = setup();
    const read = () => [
      api.getValue(ctx, "toolstack.canUndo"),
      api.getValue(ctx, "toolstack.canRedo"),
    ];
    const library = () => [canUndo(state.toolstack), canRedo(state.toolstack)];
    expect(read()).toEqual([false, false]);
    await state.toolstack.execTool(ctx, new AddLayerOp());
    await state.toolstack.execTool(ctx, new AddLayerOp());
    expect(read()).toEqual([true, false]);
    expect(library()).toEqual(read());
    await state.toolstack.undo();
    expect(read()).toEqual([true, true]);
    expect(library()).toEqual(read());
    await state.toolstack.undo();
    expect(read()).toEqual([false, true]);
    expect(library()).toEqual(read());
  });

  test("the brush at either end of its size steps, and a save running", () => {
    const { state, ctx, api } = setup();
    const read = () => [api.getValue(ctx, "brushAtLargest"), api.getValue(ctx, "brushAtSmallest")];
    expect(read()).toEqual([false, false]);
    state.tools.brush.radius = MAX_RADIUS;
    expect(read()).toEqual([true, false]);
    state.tools.brush.radius = MIN_RADIUS;
    expect(read()).toEqual([false, true]);

    expect(api.getValue(ctx, "saveRunning")).toBe(false);
    state.saveRunning = true;
    expect(api.getValue(ctx, "saveRunning")).toBe(true);
  });
});

// A watcher made with api.watch only polls when something calls its tick(), which nothing here
// does, so each of these sees a change only if the app notified it. A raw write first shows that
describe("changes the app notifies", () => {
  afterEach(() => clearPathWatchers());

  /** Values the watcher on `path` has delivered, the first being the one it primes with. */
  function watch(api: ReturnType<typeof setup>["api"], ctx: ContextLike, path: string) {
    const seen: unknown[] = [];
    api.watch(ctx as never, path, (value: unknown, info: PathWatchInfo) => {
      if (info.resolved) {
        seen.push(value);
      }
    });
    flushPathNotifications();
    return seen;
  }

  test("lastRefusal", () => {
    const { state, ctx, api } = setup();
    const seen = watch(api, ctx, "lastRefusal");

    state.lastRefusal = "silent";
    flushPathNotifications();
    expect(seen).toEqual([""]);

    state.showRefusal("The active layer is locked.");
    flushPathNotifications();
    expect(seen).toEqual(["", "The active layer is locked."]);
  });

  test("a canvas's view and its held Space", () => {
    const { state, ctx, api } = setup();
    const editor = canvas(0, 0, 1);
    editor.ctx = ctx as never;
    state.screen = { sareas: [{ editors: [editor] }] } as unknown as typeof state.screen;

    const zoom = watch(api, ctx, `canvases[${editor._area_id}].zoom`);
    const space = watch(api, ctx, `canvases[${editor._area_id}].spaceDown`);

    editor.zoom = 3;
    flushPathNotifications();
    expect(zoom).toEqual([1]);

    // canvas.* names whichever canvas the context finds, which needs a screen; the call is checked
    const notify = vi.spyOn(api, "notifyChange");
    editor.setView(0, 0, 2);
    flushPathNotifications();
    expect(zoom).toEqual([1, 2]);
    expect(notify).toHaveBeenCalledWith("canvas");
    notify.mockRestore();

    const key = { code: "Space", preventDefault() {} } as KeyboardEvent;
    editor.on_keydown(key);
    flushPathNotifications();
    editor.on_keyup(key);
    flushPathNotifications();
    expect(space).toEqual([false, true, false]);
  });

  test("the Layers list's renaming", () => {
    const { state, ctx, api } = setup();
    const editor = UIBase.createElement(LayersEditor.define().tagname) as LayersEditor;
    const list = UIBase.createElement("paint-layer-list-x") as LayerList;
    list.ctx = ctx as never;
    editor.list = list;
    state.screen = { sareas: [{ editors: [editor] }] } as unknown as typeof state.screen;

    const seen = watch(api, ctx, `layersEditors[${editor._area_id}].renaming`);
    // the double-click and the name editor need a drawn list, which happy-dom cannot lay out
    const setRenaming = (id: number | undefined) =>
      (list as unknown as { _setRenaming(id: number | undefined): void })._setRenaming(id);

    setRenaming(7);
    flushPathNotifications();
    setRenaming(undefined);
    flushPathNotifications();
    expect(seen).toEqual([-1, 7, -1]);
  });
});
