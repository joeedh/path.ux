import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import {
  onToolEvent,
  openTools,
  setActivityTracking,
  whenSettled,
  type ToolEvent,
} from "../scripts/path-controller/toolsys/activity";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolHandler, type ToolHandlerClass } from "../scripts/path-controller/toolsys/toolhandler";
import { ToolOp, type ToolDef } from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass, haveModal } from "../scripts/path-controller/util/simple_events";

// A member that throws ends its macro, with tool activity tracking on or off. Both cases once left
// the macro running for good

let log: string[] = [];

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

class StepOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return { toolpath: "wedge.step", uiname: "Step", inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {
    log.push("undo");
  }
  exec() {
    log.push("exec");
  }
}

class ThrowOp extends StepOp {
  static tooldef() {
    return { toolpath: "wedge.throw", uiname: "Throw", inputs: {}, outputs: {} };
  }
  override exec() {
    throw new Error("exec failed");
  }
}

/** An op with a gesture that takes the input. */
class DragOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef(): ToolDef {
    return {
      toolpath: "wedge.drag",
      uiname  : "Drag",
      modal   : ToolHandler as ToolHandlerClass,
      inputs  : {},
      outputs : {},
    };
  }
  undoPre() {}
  undo() {
    log.push("undo drag");
  }
}

class RejectHandler extends ToolHandler<RejectOp> {
  override async start() {
    throw new Error("start rejected");
  }
}

class RejectOp extends DragOp {
  static tooldef() {
    return {
      ...super.tooldef(),
      toolpath: "wedge.reject",
      modal   : RejectHandler as ToolHandlerClass,
    };
  }
}

for (const cls of [StepOp, ThrowOp, DragOp, RejectOp]) {
  if (!ToolOp.isRegistered(cls as never)) {
    ToolOp.register(cls as never);
  }
}

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

afterEach(() => {
  setActivityTracking(false);
});

function fresh(): Ctx {
  log = [];
  const ctx = new Ctx();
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
  return ctx;
}

/** Runs `fn`, holding back the unhandled rejections it leaves, and returns their messages. */
async function catchingUnhandled(fn: () => Promise<void>): Promise<string[]> {
  const caught: string[] = [];
  const others = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (reason) => caught.push(String(reason)));
  try {
    await fn();
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    process.removeAllListeners("unhandledRejection");
    for (const listener of others) {
      process.on("unhandledRejection", listener);
    }
  }
  return caught;
}

/** What the toolstack holds after the throw, and whether later tools and undo still run. */
async function afterwards(ctx: Ctx) {
  const stack = ctx.toolstack;
  const held = {
    entries     : stack.length,
    modalRunning: stack.activeHandler !== undefined,
    locked      : stack.locked,
    capture     : haveModal(),
  };
  log = [];
  await stack.execTool(ctx as unknown as ContextLike, new StepOp());
  await stack.undo();
  return { ...held, later: log };
}

const ENDED = {
  entries     : 1,
  modalRunning: false,
  locked      : false,
  capture     : false,
  later       : ["exec", "undo"],
};

/** The endings of the tools, once everything has settled. */
async function endings(events: ToolEvent[]) {
  expect(openTools()).toEqual([]);
  expect((await whenSettled(50)).settled).toBe(true);
  return events
    .filter((e) => e.phase === "end")
    .map((e) => `${e.call} ${e.toolpath ?? "macro"}:${e.ended}`);
}

describe("a member that throws ends its macro", () => {
  test.each([false, true])(
    "a member whose handler rejects as it starts (tracking %s)",
    async (track) => {
      setActivityTracking(track);
      const events: ToolEvent[] = [];
      const stop = onToolEvent((e) => events.push(e));
      const ctx = fresh();
      const macro = new ToolMacro().add(new StepOp()).add(new RejectOp());

      const unhandled = await catchingUnhandled(async () => {
        const run = ctx.toolstack.execTool(ctx as unknown as ContextLike, macro);
        await expect(run).rejects.toThrow("start rejected");
      });

      expect(unhandled).toEqual([]);
      expect(await afterwards(ctx)).toEqual(ENDED);
      if (track) {
        expect(await endings(events)).toEqual([
          "exec wedge.step:ran",
          "exec wedge.reject:threw",
          "exec macro:threw",
          "exec wedge.step:ran",
          "undo wedge.step:ran",
        ]);
      }
      // only the first member ran
      log = [];
      await ctx.toolstack.undo();
      expect(log).toEqual(["undo"]);
      stop();
    }
  );

  test.each([false, true])(
    "a member that throws after another's gesture (tracking %s)",
    async (track) => {
      setActivityTracking(track);
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const events: ToolEvent[] = [];
      const stop = onToolEvent((e) => events.push(e));
      const ctx = fresh();
      const drag = new DragOp();
      const macro = new ToolMacro().add(drag).add(new ThrowOp());

      const unhandled = await catchingUnhandled(async () => {
        await ctx.toolstack.execTool(ctx as unknown as ContextLike, macro);
        expect(haveModal()).toBe(true);
        const { done } = ctx.toolstack.gestureOf(macro)!;
        ctx.toolstack.gestureOf(drag)!.end();
        expect(await done).toMatchObject({ cancelled: false, error: { message: "exec failed" } });
      });

      expect(unhandled).toEqual([]);
      expect(errors).toHaveBeenCalledTimes(1);
      expect(await afterwards(ctx)).toEqual(ENDED);
      if (track) {
        expect(await endings(events)).toEqual([
          "exec wedge.drag:ran",
          "exec wedge.throw:threw",
          "exec macro:threw",
          "exec wedge.step:ran",
          "undo wedge.step:ran",
        ]);
      }
      log = [];
      await ctx.toolstack.undo();
      expect(log).toEqual(["undo drag"]);
      errors.mockRestore();
      stop();
    }
  );
});
