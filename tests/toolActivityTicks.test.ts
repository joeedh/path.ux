import { beforeAll, describe, expect, test } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import {
  flushPathNotifications,
  notifyPathChange,
} from "../scripts/path-controller/controller/pathwatch";
import { activityOn, onPathNotify } from "../scripts/path-controller/toolsys/activity";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolHandler, type ToolHandlerClass } from "../scripts/path-controller/toolsys/toolhandler";
import { ToolOp, type ToolDef } from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";

// With tool activity tracking off, each toolstack call resolves in as many microtasks as it did
// before the hooks existed. The counts below were measured on master (7a99973b), except those of a
// macro with a gesture, which changed when MacroHandler took over from its modalStart

class Model {
  x = 0;
}
class Ctx {
  model = new Model();
  state = {};
  api!: DataAPI;
  toolstack!: ToolStack<ContextLike>;
  screen = {} as never;
  toLocked() {
    return this;
  }
}

class TickOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return { toolpath: "ticks.op", uiname: "Tick", inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {}
  exec() {}
}
/** An op whose exec gives a change notification, as a tool that writes the model does. */
class NotifyingOp extends TickOp {
  static override tooldef() {
    return { toolpath: "ticks.notify", uiname: "Notify", inputs: {}, outputs: {} };
  }
  override exec() {
    notifyPathChange("model.x");
  }
}
/** An op with a gesture that ends only when the test ends it. */
class TickModal extends ToolOp<{}, {}, ContextLike> {
  static tooldef(): ToolDef {
    return {
      toolpath: "ticks.modal",
      uiname  : "Tick",
      modal   : ToolHandler as ToolHandlerClass,
      inputs  : {},
      outputs : {},
    };
  }
  undoPre() {}
  undo() {}
}

for (const cls of [TickOp, NotifyingOp, TickModal]) {
  if (!ToolOp.isRegistered(cls as never)) {
    ToolOp.register(cls as never);
  }
}

let ctx: Ctx;
beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

function fresh() {
  ctx = new Ctx();
  const api = new DataAPI();
  const model = api.mapStruct(Model);
  model.float("x", "x");
  const root = api.mapStruct(Ctx);
  root.struct("model", "model", "Model", model);
  api.rootContextStruct = root;
  buildToolSysAPI(api, false);
  ctx.api = api;
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  return ctx as unknown as ContextLike;
}

/** The microtasks from the call to the moment a `then` on its promise runs. */
async function ticks(call: () => Promise<unknown>): Promise<number> {
  let done = false;
  const run = call().then(() => (done = true));
  let n = 0;
  while (!done && n < 1000) {
    await Promise.resolve();
    n++;
  }
  await run;
  return n;
}

/** The microtasks from `start` to the first one at which `ready` holds. */
async function ticksTo(start: () => void, ready: () => boolean): Promise<number> {
  start();
  let n = 0;
  while (!ready() && n < 1000) {
    await Promise.resolve();
    n++;
  }
  return n;
}

function macroOf(count: number) {
  const macro = new ToolMacro();
  for (let i = 0; i < count; i++) {
    macro.add(new TickOp());
  }
  return macro;
}

describe("microtasks per toolstack call, with tracking off", () => {
  test("tracking is off", () => {
    expect(activityOn).toBe(false);
  });

  test("execTool, foldOrExec and execOrRedo", async () => {
    const c = fresh();
    const found = {
      execTool  : await ticks(() => ctx.toolstack.execTool(c, new TickOp())),
      foldOrExec: await ticks(() => ctx.toolstack.foldOrExec(c, new TickOp())),
      execOrRedo: await ticks(() => ctx.toolstack.execOrRedo(c, new TickOp())),
    };
    expect(found).toEqual({ execTool: 10, foldOrExec: 11, execOrRedo: 15 });
  });

  test("a tool that gives a change notification, with a notify listener added", async () => {
    const c = fresh();
    const heard: unknown[] = [];
    const stop = onPathNotify((path) => heard.push(path));
    try {
      const found = await ticks(() => ctx.toolstack.execTool(c, new NotifyingOp()));
      expect(found).toBe(10);
      expect(heard).toEqual([]);
    } finally {
      stop();
      flushPathNotifications();
    }
  });

  test("undo, redo and rerun", async () => {
    const c = fresh();
    await ctx.toolstack.execTool(c, new TickOp());
    const found = {
      undo : await ticks(() => ctx.toolstack.undo()),
      redo : await ticks(() => ctx.toolstack.redo()),
      rerun: await ticks(() => ctx.toolstack.rerun()),
    };
    expect(found).toEqual({ undo: 7, redo: 7, rerun: 4 });
  });

  test("a macro of one child, and of two", async () => {
    const c = fresh();
    const found = {
      macro1: await ticks(() => ctx.toolstack.execTool(c, macroOf(1))),
      macro2: await ticks(() => ctx.toolstack.execTool(c, macroOf(2))),
    };
    expect(found).toEqual({ macro1: 14, macro2: 18 });
  });

  test("a macro's steps before and after the gesture of a member", async () => {
    const c = fresh();
    const drag = new TickModal();
    const macro = macroOf(2).add(drag).add(new TickOp()).add(new TickOp());
    let run: Promise<void> | undefined;
    const found = {
      toModalChild: await ticksTo(
        () => (run = ctx.toolstack.execTool(c, macro)),
        () => ctx.toolstack.gestureOf(drag) !== undefined
      ),
      toMacroEnd: await ticksTo(
        () => ctx.toolstack.gestureOf(drag)!.end(),
        () => !ctx.toolstack.modal_running
      ),
    };
    await run;
    expect(found).toEqual({ toModalChild: 15, toMacroEnd: 20 });
  });
});
