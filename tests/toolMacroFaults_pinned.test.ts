import { afterEach, beforeAll, describe, expect, test } from "vitest";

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
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass, haveModal } from "../scripts/path-controller/util/simple_events";

// Faults of the tool system as it behaves today, each pinned so that the change that fixes one
// flips its test. Both are the library's behaviour with tool activity tracking on or off; see
// documentation/toolsystem.md § A macro that never ends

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

/** A modal op with the library's own `modalStart` and `modalEnd`, which take the event capture. */
class DragOp extends ToolOp<{}, {}, ContextLike> {
  constructor() {
    super();
    this.is_modal = true;
  }
  static tooldef() {
    return { toolpath: "wedge.drag", uiname: "Drag", is_modal: true, inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {}
}

class RejectOp extends DragOp {
  static tooldef() {
    return { toolpath: "wedge.reject", uiname: "Reject", is_modal: true, inputs: {}, outputs: {} };
  }
  override async modalStart(): Promise<unknown> {
    throw new Error("modalStart rejected");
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

/** What the toolstack holds after the wedge, and whether later tools and undo still run. */
async function afterwards(ctx: Ctx) {
  const stack = ctx.toolstack;
  const held = { modalRunning: stack.modal_running, locked: stack.locked, capture: haveModal() };
  log = [];
  await stack.execTool(ctx as unknown as ContextLike, new StepOp());
  await stack.undo();
  return { ...held, later: log };
}

/** The open tools and the events, with tracking on: the macro, and how its children ended. */
async function seen(events: ToolEvent[], since: number) {
  const tools = openTools();
  const macro = events.find((e) => e.phase === "start" && e.parent === undefined)!;
  expect(tools.map((t) => [t.id, t.stage])).toEqual([[macro.id, "modal"]]);
  // a recorder that gives up can say what it waited on, and since when
  expect(tools[0].order).toBeGreaterThan(0);
  expect(tools[0].since).toBeGreaterThanOrEqual(since);
  expect(tools[0].since).toBeLessThanOrEqual(Date.now());
  const state = await whenSettled(50);
  expect(state.settled).toBe(false);
  // nor idle: no child holds the input, so a recorder reads every later input as unsettled
  expect(state).toMatchObject({ idle: false, handlers: 0 });
  expect(tools[0].awaitsInput).toBe(false);
  return events.filter((e) => e.phase === "end").map((e) => `${e.call} ${e.toolpath}:${e.ended}`);
}

describe("a macro that never ends", () => {
  test.each([false, true])(
    "FAULT: a modal child whose modalStart rejects leaves the macro running (tracking %s)",
    async (track) => {
      setActivityTracking(track);
      const events: ToolEvent[] = [];
      const stop = onToolEvent((e) => events.push(e));
      const ctx = fresh();
      const begun = Date.now();
      const macro = new ToolMacro().add(new StepOp()).add(new RejectOp());

      let resolved = false;
      const unhandled = await catchingUnhandled(async () => {
        await ctx.toolstack.execTool(ctx as unknown as ContextLike, macro);
        resolved = true;
      });

      // should be: the macro's modalStart rejects, so the toolstack swallows the rejection,
      // clears modal_running, and the macro ends as threw
      expect(resolved).toBe(true);
      expect(unhandled).toEqual(["Error: modalStart rejected"]);
      expect(await afterwards(ctx)).toEqual({
        modalRunning: true,
        locked      : false,
        capture     : false,
        later       : ["exec", "undo"],
      });
      if (track) {
        expect(await seen(events, begun)).toEqual([
          "exec wedge.step:ran",
          "exec wedge.reject:threw",
          "exec wedge.step:ran",
          "undo wedge.step:ran",
        ]);
      }
      stop();
    }
  );

  test.each([false, true])(
    "FAULT: a child that throws after a modal child leaves the macro running (tracking %s)",
    async (track) => {
      setActivityTracking(track);
      const events: ToolEvent[] = [];
      const stop = onToolEvent((e) => events.push(e));
      const ctx = fresh();
      const begun = Date.now();
      const drag = new DragOp();
      const macro = new ToolMacro().add(drag).add(new ThrowOp());

      const unhandled = await catchingUnhandled(async () => {
        await ctx.toolstack.execTool(ctx as unknown as ContextLike, macro);
        expect(haveModal()).toBe(true);
        drag.modalEnd(false);
      });

      // should be: the throw rejects the macro's modalStart, with the same ending as above
      expect(unhandled).toEqual(["Error: exec failed"]);
      expect(await afterwards(ctx)).toEqual({
        modalRunning: true,
        locked      : false,
        capture     : false,
        later       : ["exec", "undo"],
      });
      if (track) {
        expect(await seen(events, begun)).toEqual([
          "exec wedge.drag:ran",
          "exec wedge.throw:threw",
          "exec wedge.step:ran",
          "undo wedge.step:ran",
        ]);
      }
      stop();
    }
  );
});
