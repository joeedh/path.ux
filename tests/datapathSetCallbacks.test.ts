import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { DataPathSetOp } from "../scripts/path-controller/controller/controller_ops";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { setPathValueUndo } from "../scripts/core/base/ui_base_datapath";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import type { UIBase } from "../scripts/core/ui_base";

// The copy of a property that a DataPathSetOp holds as its input leaves the app's change
// callbacks behind, so only the write through the api fires them, with the object as dataref
// (J64)

class Shape {
  x = 0;
}

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  shape = new Shape();
  state = {};
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  screen = {} as never;

  toLocked() {
    return this;
  }
}

/** The members `setPathValueUndo` reads off the widget it is called on. */
class FakeWidget {
  _id = 1;
  pathUndoGen = 0;

  constructor(readonly ctx: Ctx) {}

  getAttribute(): string | null {
    return null;
  }
  pathSocketUpdate() {}
}

/** Each call of the app's callback: the receiver, its dataref and the value. */
let calls: { receiver: unknown; dataref: unknown; value: number }[] = [];
let ctx: Ctx;

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

beforeEach(() => {
  calls = [];
  ctx = new Ctx();
  const api = new DataAPI<never>();
  const shapeDef = api.mapStruct(Shape);
  shapeDef
    .float("x", "x")
    .range(-1000, 1000)
    .on("change", function (this: { dataref?: unknown }, value: number) {
      calls.push({ receiver: this, dataref: this.dataref, value });
    });
  const ctxDef = api.mapStruct(Ctx);
  ctxDef.struct("shape", "shape", "Shape", shapeDef);
  api.rootContextStruct = ctxDef;
  buildToolSysAPI(api as unknown as DataAPI, false);
  ctx.api = api;
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
});

const modelProp = () => ctx.api.resolvePath(ctx as never, "shape.x")!.prop!;

const edit = (widget: FakeWidget, value: number) =>
  setPathValueUndo(
    widget as unknown as UIBase<ContextLike>,
    ctx as unknown as ContextLike,
    "shape.x",
    value
  );

test("folded edits fire the model's callback once per write, each with the shape", async () => {
  const widget = new FakeWidget(ctx);
  for (const value of [1, 2, 3]) {
    await edit(widget, value);
  }

  // the three edits are one step, so the second and third went through foldFrom
  expect(ctx.toolstack.length).toBe(1);
  expect(ctx.shape.x).toBe(3);
  expect(calls.map((c) => c.value)).toEqual([1, 2, 3]);
  for (const call of calls) {
    expect(call.receiver).toBe(modelProp());
    expect(call.dataref).toBe(ctx.shape);
  }
});

test("the op's input copy carries no change callback and fires nothing", () => {
  const op = DataPathSetOp.create(ctx as never, "shape.x", 5, "id", undefined)!;
  const copy = op.inputs.prop;
  expect(copy).not.toBe(modelProp());
  expect(copy.callbacks.change).toBeUndefined();

  calls = [];
  copy.setValue(7);
  expect(calls).toEqual([]);
});

test("the model's property keeps its callback after an op is built", () => {
  DataPathSetOp.create(ctx as never, "shape.x", 5, "id", undefined);
  expect(modelProp().callbacks.change?.length).toBe(1);
});

test("the op's input copy keeps every other kind of callback", () => {
  const meta = vi.fn();
  modelProp().on("meta", meta);
  const op = DataPathSetOp.create(ctx as never, "shape.x", 5, "id", undefined)!;
  const copy = op.inputs.prop;
  expect(copy.callbacks.meta?.length).toBe(1);
  copy._fire("meta", copy);
  expect(meta).toHaveBeenCalledTimes(1);
});
