import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { setPathValue, setPathValueUndo } from "../scripts/core/base/ui_base_datapath";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import type { UIBase } from "../scripts/core/ui_base";

// A widget's edit of a property flagged READ_ONLY builds no step and writes nothing: no
// DataPathSetOp, no toolstack run, and no DataPathError thrown through the toolstack

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  width = 1024;
  x = 0;
  state = {};
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  screen = {} as never;

  toLocked() {
    return this;
  }
}

/** The members `setPathValue` and `setPathValueUndo` read off the widget they are called on. */
class FakeWidget {
  _id = 1;
  pathUndoGen = 0;
  attrs: Record<string, string> = {};
  useDataPathUndo = true;

  constructor(readonly ctx: Ctx) {}

  getAttribute(key: string): string | null {
    return this.attrs[key] ?? null;
  }
  hasAttribute(key: string) {
    return key in this.attrs;
  }
  pathSocketUpdate() {}
  refreshes = 0;
  refreshPathWatches() {
    this.refreshes++;
  }
  pushReportContext() {}
  popReportContext() {}
  setPathValueUndo(ctx: ContextLike, path: string, val: unknown) {
    return setPathValueUndo(this as unknown as UIBase<ContextLike>, ctx, path, val);
  }
}

let ctx: Ctx;
let widget: FakeWidget;

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

beforeEach(() => {
  ctx = new Ctx();
  const api = new DataAPI<never>();
  const def = api.mapStruct(Ctx);
  def.int("width", "width", "Width").readOnly();
  def.int("x", "x", "X");
  api.rootContextStruct = def;
  buildToolSysAPI(api as DataAPI, false);
  ctx.api = api;
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  widget = new FakeWidget(ctx);
});

const asWidget = () => widget as unknown as UIBase<ContextLike>;
const asCtx = () => ctx as unknown as ContextLike;

describe("a widget's edit of a read-only property", () => {
  test("through the undo route builds no step and does not throw", async () => {
    const fold = vi.spyOn(ctx.toolstack, "foldOrExec");
    await expect(setPathValueUndo(asWidget(), asCtx(), "width", 9)).resolves.toBeUndefined();
    expect(fold).not.toHaveBeenCalled();
    expect(ctx.toolstack.length).toBe(0);
    expect(ctx.width).toBe(1024);
  });

  test("through setPathValue with no undo writes nothing, and does not mass-set", () => {
    const set = vi.spyOn(ctx.api, "setValue");
    const mass = vi.spyOn(ctx.api, "massSetProp");
    widget.useDataPathUndo = false;
    // the guard returns before the mass-set path is read, so the path need not be valid
    widget.attrs = { mass_set_path: "width" };
    setPathValue(asWidget(), asCtx(), "width", 9);
    expect(set).not.toHaveBeenCalled();
    expect(mass).not.toHaveBeenCalled();
    expect(ctx.width).toBe(1024);
    // the refused write puts the model's value back into the widget (J102)
    expect(widget.refreshes).toBe(1);
  });

  test("leaves an edit of a writable property alone", async () => {
    await setPathValueUndo(asWidget(), asCtx(), "x", 9);
    expect(ctx.toolstack.length).toBe(1);
    expect(ctx.x).toBe(9);
    widget.useDataPathUndo = false;
    setPathValue(asWidget(), asCtx(), "x", 4);
    expect(ctx.x).toBe(4);
  });
});
