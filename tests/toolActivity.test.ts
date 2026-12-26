import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import {
  flushPathNotifications,
  notifyPathChange,
} from "../scripts/path-controller/controller/pathwatch";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolHandler, type ToolHandlerClass } from "../scripts/path-controller/toolsys/toolhandler";
import {
  ToolOp,
  UndoFlags,
  type CanRunResult,
  type ToolDef,
} from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { HotKey, _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { setPathValueUndo } from "../scripts/core/base/ui_base_datapath";
import {
  isSettled,
  onPathNotify,
  onToolEvent,
  openTools,
  pendingCanRun,
  pendingPathWork,
  setActivityTracking,
  settleState,
  toolEventCount,
  whenSettled,
  type ToolEvent,
} from "../scripts/path-controller/toolsys/activity";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import type { UIBase } from "../scripts/core/ui_base";

class Model {
  x = 0;
}

/** Doubles as the data-api root, since path resolution starts at the context. */
class Ctx {
  model = new Model();
  state = {};
  api!: DataAPI<any>;
  toolstack!: ToolStack<any>;
  screen = {} as never;

  toLocked() {
    return this;
  }
}

/** The answer the next canRun of `activity.gated` gives. */
let verdict: () => CanRunResult | Promise<CanRunResult> = () => true;
let log: string[] = [];

class SetOp extends ToolOp<{}, {}, any> {
  static tooldef() {
    return { toolpath: "activity.set", uiname: "Set", inputs: {}, outputs: {} };
  }
  undoPre() {}
  undo() {
    log.push("set:undo");
  }
  exec() {
    log.push("set:exec");
  }
}

class GatedOp extends SetOp {
  static override canRun() {
    return verdict();
  }
  static tooldef() {
    return { toolpath: "activity.gated", uiname: "Gated", inputs: {}, outputs: {} };
  }
}

class ThrowOp extends SetOp {
  static tooldef() {
    return { toolpath: "activity.throw", uiname: "Throw", inputs: {}, outputs: {} };
  }
  override exec() {
    throw new Error("the exec failed");
  }
}

/** Starts a gesture that ends only when the test ends it. */
class DragOp extends ToolOp<{}, {}, any> {
  static tooldef(): ToolDef {
    return {
      toolpath: "activity.drag",
      uiname  : "Drag",
      modal   : ToolHandler as ToolHandlerClass,
      undoflag: UndoFlags.NO_UNDO,
      inputs  : {},
      outputs : {},
    };
  }
  undoPre() {}
  undo() {}
}

/** Ends the gesture of `op`. */
const end = (op: ToolOp<{}, {}, any>, cancelled = false) =>
  ctx.toolstack.gestureOf(op)!.end(cancelled);

for (const cls of [SetOp, GatedOp, ThrowOp, DragOp]) {
  if (!ToolOp.isRegistered(cls as never)) {
    ToolOp.register(cls as never);
  }
}

let ctx: Ctx;
let events: ToolEvent[] = [];
let stopListening = () => {};

function buildAPI() {
  const api = new DataAPI<any>();
  const model = api.mapStruct(Model);
  model.float("x", "x").range(-1000, 1000);
  const root = api.mapStruct(Ctx);
  root.struct("model", "model", "Model", model);
  api.rootContextStruct = root;
  buildToolSysAPI(api as DataAPI, false);
  return api;
}

/** The events with the fields a test compares, the rest dropped. */
const brief = (list = events) =>
  list.map((e) => ({
    phase: e.phase,
    id   : e.id,
    call : e.call,
    tool : e.toolpath,
    ...(e.ended !== undefined && { ended: e.ended }),
    ...(e.reason !== undefined && { reason: e.reason }),
  }));

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

beforeEach(() => {
  log = [];
  verdict = () => true;
  ctx = new Ctx();
  ctx.api = buildAPI();
  ctx.toolstack = new ToolStack(ctx as never);
  ctx.toolstack.ctx = ctx as never;
  setActivityTracking(true);
  events = [];
  stopListening = onToolEvent((e) => events.push(e));
});

afterEach(() => {
  stopListening();
  setActivityTracking(false);
});

const c = () => ctx as unknown as ContextLike;

describe("tool events", () => {
  test("a tool that runs starts and ends under one id, named as the caller wrote it", async () => {
    await ctx.api.execTool(c(), "activity.set()");
    expect(brief()).toEqual([
      { phase: "start", id: events[0].id, call: "exec", tool: "activity.set" },
      { phase: "end", id: events[0].id, call: "exec", tool: "activity.set", ended: "ran" },
    ]);
    expect(events[0].command).toBe("activity.set()");
    expect(events[0].route).toEqual({ kind: "code" });
    expect(events[0].modal).toBe(false);
    expect(isSettled()).toBe(true);
  });

  test("an op run as an object is named by its toolpath", async () => {
    await ctx.toolstack.execTool(c(), new SetOp());
    expect(events[0].command).toBe("activity.set");
  });

  test("a refusing canRun ends the tool as refused, with the reason, and runs nothing", async () => {
    verdict = () => ({ reason: "nothing is selected" });
    await expect(ctx.toolstack.execTool(c(), new GatedOp())).rejects.toThrow();
    expect(brief()[1]).toMatchObject({
      phase : "end",
      ended : "refused",
      reason: "nothing is selected",
    });
    expect(log).toEqual([]);
  });

  test("a pending canRun is counted until it answers, and the tool waits in its canRun stage", async () => {
    let answer!: (r: CanRunResult) => void;
    verdict = () => new Promise<CanRunResult>((resolve) => (answer = resolve));
    const run = ctx.toolstack.execTool(c(), new GatedOp());

    expect(pendingCanRun()).toBe(1);
    expect(openTools().map((t) => t.stage)).toEqual(["canRun"]);
    expect(settleState()).toMatchObject({ settled: false, canRun: 1 });

    answer(true);
    await run;
    expect(pendingCanRun()).toBe(0);
    expect(brief().at(-1)).toMatchObject({ ended: "ran" });
    expect(isSettled()).toBe(true);
  });

  test("a tool that throws ends as threw, with the message", async () => {
    await expect(ctx.toolstack.execTool(c(), new ThrowOp())).rejects.toThrow("the exec failed");
    expect(brief()[1]).toMatchObject({ ended: "threw", reason: "the exec failed" });
  });

  test("a gesture gives the lock back once it has started, and the tool ends with it", async () => {
    const op = new DragOp();
    await ctx.toolstack.execTool(c(), op);

    // the lock is free, and a recorder that waited on it alone would call this settled
    expect(settleState()).toMatchObject({ settled: false, locks: 0 });
    expect(openTools().map((t) => [t.start.toolpath, t.stage])).toEqual([
      ["activity.drag", "modal"],
    ]);
    expect(events).toHaveLength(1);
    expect(events[0].modal).toBe(true);

    end(op);
    await whenSettled();
    expect(brief().at(-1)).toMatchObject({ phase: "end", ended: "ran" });
  });

  test("a tool whose gesture is cancelled ends as cancelled", async () => {
    const op = new DragOp();
    await ctx.toolstack.execTool(c(), op);
    end(op, true);
    await whenSettled();
    expect(brief().at(-1)).toMatchObject({ phase: "end", ended: "cancelled" });
  });

  test("the tools inside a macro start and end inside it, naming it as their parent", async () => {
    const macro = new ToolMacro();
    macro.add(new SetOp());
    macro.add(new SetOp());
    await ctx.toolstack.execTool(c(), macro);

    const macroId = events[0].id;
    expect(brief().map((e) => [e.phase, e.tool])).toEqual([
      // a macro built in code has no toolpath of its own
      ["start", undefined],
      ["start", "activity.set"],
      ["end", "activity.set"],
      ["start", "activity.set"],
      ["end", "activity.set"],
      ["end", undefined],
    ]);
    expect(events.slice(1, 5).every((e) => e.parent === macroId)).toBe(true);
    expect(events[0].parent).toBeUndefined();
  });

  test("an undo and a redo name the op they moved over only at their end", async () => {
    await ctx.toolstack.execTool(c(), new SetOp());
    events = [];
    await ctx.toolstack.undo();
    await ctx.toolstack.redo();
    expect(brief().map((e) => [e.phase, e.call, e.tool])).toEqual([
      ["start", "undo", undefined],
      ["end", "undo", "activity.set"],
      ["start", "redo", undefined],
      ["end", "redo", "activity.set"],
    ]);
  });

  test("an undo with nothing to undo still starts and ends", async () => {
    await ctx.toolstack.undo();
    expect(brief().map((e) => [e.phase, e.call, e.tool, e.ended])).toEqual([
      ["start", "undo", undefined, undefined],
      ["end", "undo", undefined, "ran"],
    ]);
  });

  test("a bound widget's write is app.prop_set, reached by the widget, through fold", async () => {
    const widget = {
      _id        : 1,
      pathUndoGen: 0,
      ctx,
      getAttribute: () => null,
      pathSocketUpdate() {},
    };
    await setPathValueUndo(widget as unknown as UIBase<any, any, any>, c(), "model.x", 5);
    expect(events[0]).toMatchObject({
      call    : "fold",
      toolpath: "app.prop_set",
      modal   : false,
      route   : { kind: "widget", detail: "model.x" },
    });
    expect(events[1]).toMatchObject({ phase: "end", ended: "ran" });
  });

  test("a hotkey names its key and the toolpath it runs", async () => {
    new HotKey("Z", ["CTRL"], "activity.set()").exec(c());
    await whenSettled();
    expect(events[0]).toMatchObject({
      route  : { kind: "hotkey", detail: "Ctrl+Z" },
      command: "activity.set()",
    });
    // the route lasts for the key's own call only
    await ctx.toolstack.execTool(c(), new SetOp());
    expect(events.at(-1)!.route).toEqual({ kind: "code" });
  });

  test("a widget write whose context has no toolstack leaves no route behind", async () => {
    const widget = {
      _id         : 1,
      pathUndoGen : 0,
      ctx         : { ...ctx, toolstack: undefined },
      getAttribute: () => null,
      pathSocketUpdate() {},
    };
    const write = setPathValueUndo(widget as unknown as UIBase<any, any, any>, c(), "model.x", 5);
    await expect(write).rejects.toThrow(TypeError);
    await ctx.toolstack.execTool(c(), new SetOp());
    expect(events.at(-1)!.route).toEqual({ kind: "code" });
  });

  test("a tool another tool starts without awaiting it ends on its own", async () => {
    class OuterOp extends SetOp {
      static tooldef() {
        return { toolpath: "activity.outer", uiname: "Outer", inputs: {}, outputs: {} };
      }
      override exec(execCtx?: Ctx) {
        void execCtx!.toolstack.execTool(execCtx as never, new SetOp());
      }
    }
    if (!ToolOp.isRegistered(OuterOp as never)) {
      ToolOp.register(OuterOp as never);
    }
    await ctx.toolstack.execTool(c(), new OuterOp());
    expect((await whenSettled(500)).settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.tool, e.ended])).toEqual([
      ["start", "activity.outer", undefined],
      ["start", "activity.set", undefined],
      ["end", "activity.outer", "ran"],
      ["end", "activity.set", "ran"],
    ]);
  });

  test("an undo a tool queues from its exec ends after that tool, naming it", async () => {
    await ctx.toolstack.execTool(c(), new SetOp());
    class UndoInExecOp extends SetOp {
      static tooldef() {
        return { toolpath: "activity.undoinexec", uiname: "Undo in exec", inputs: {}, outputs: {} };
      }
      override exec(execCtx?: Ctx) {
        void execCtx!.toolstack.undo();
      }
    }
    if (!ToolOp.isRegistered(UndoInExecOp as never)) {
      ToolOp.register(UndoInExecOp as never);
    }
    events = [];
    await ctx.toolstack.execTool(c(), new UndoInExecOp());
    expect((await whenSettled(500)).settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.call, e.tool, e.ended])).toEqual([
      ["start", "exec", "activity.undoinexec", undefined],
      ["start", "undo", undefined, undefined],
      ["end", "exec", "activity.undoinexec", "ran"],
      ["end", "undo", "activity.undoinexec", "ran"],
    ]);
  });

  test("a tool with a gesture run twice through execOrRedo ends once each time", async () => {
    for (const drag of [new DragOp(), new DragOp()]) {
      await ctx.toolstack.execOrRedo(c(), drag);
      end(drag);
    }
    expect((await whenSettled(200)).settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.call, e.ended])).toEqual([
      ["start", "execOrRedo", undefined],
      ["end", "execOrRedo", "ran"],
      ["start", "execOrRedo", undefined],
      ["end", "execOrRedo", "ran"],
    ]);
  });

  test("a gesture that commits by running a tool before its end ends before the commit", async () => {
    const drag = new DragOp();
    await ctx.toolstack.execTool(c(), drag);
    const commit = ctx.toolstack.execTool(c(), new SetOp());
    end(drag);
    await commit;
    expect((await whenSettled(200)).settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.tool, e.ended])).toEqual([
      ["start", "activity.drag", undefined],
      ["start", "activity.set", undefined],
      ["end", "activity.drag", "ran"],
      ["end", "activity.set", "ran"],
    ]);
  });

  test("two gestures ended in reverse order each end once", async () => {
    const first = new DragOp();
    const second = new DragOp();
    await ctx.toolstack.execTool(c(), first);
    await ctx.toolstack.execTool(c(), second);
    end(second);
    end(first, true);
    expect((await whenSettled(200)).settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.id, e.ended])).toEqual([
      ["start", events[0].id, undefined],
      ["start", events[1].id, undefined],
      ["end", events[1].id, "ran"],
      ["end", events[0].id, "cancelled"],
    ]);
  });

  test("turning tracking off and on forgets a gesture that was running", async () => {
    const drag = new DragOp();
    await ctx.toolstack.execTool(c(), drag);
    setActivityTracking(false);
    setActivityTracking(true);
    end(drag);
    await ctx.toolstack.execTool(c(), new SetOp());
    expect(settleState().settled).toBe(true);
    expect(brief().map((e) => [e.phase, e.tool])).toEqual([
      ["start", "activity.drag"],
      ["start", "activity.set"],
      ["end", "activity.set"],
    ]);
  });

  test("the lock is counted while a tool holds it", async () => {
    let release: (() => void) | undefined;
    class SlowOp extends SetOp {
      override exec() {
        return new Promise<void>((resolve) => (release = resolve));
      }
    }
    const run = ctx.toolstack.execTool(c(), new SlowOp());
    while (!release) {
      await Promise.resolve();
    }
    expect(settleState()).toMatchObject({ locks: 1 });
    expect(openTools()[0].stage).toBe("running");
    release();
    await run;
    expect(settleState()).toMatchObject({ settled: true, locks: 0 });
  });
});

/** An op whose gesture hears keys, and may be held up as it starts. */
class CaptureOp extends ToolOp<{}, {}, any> {
  /** What the next keydown's handler returns. */
  handle: () => unknown = () => undefined;
  /** What the gesture waits for before it takes the input. */
  ready: Promise<void> | undefined;
  static tooldef() {
    return {
      toolpath: "activity.capture",
      uiname  : "Capture",
      modal   : CaptureHandler,
      undoflag: UndoFlags.NO_UNDO,
      inputs  : {},
      outputs : {},
    };
  }
  undoPre() {}
  undo() {}
}

class CaptureHandler extends ToolHandler<CaptureOp, any> {
  override async start(...args: Parameters<ToolHandler<CaptureOp, any>["start"]>) {
    await this.op.ready;
    super.start(...args);
  }
  override on_keydown() {
    return this.op.handle();
  }
}

if (!ToolOp.isRegistered(CaptureOp as never)) {
  ToolOp.register(CaptureOp as never);
}

/** An op with a gesture that takes the input. */
class GestureOp extends ToolOp<{}, {}, any> {
  static tooldef(): ToolDef {
    return {
      toolpath: "activity.gesture",
      uiname  : "Gesture",
      modal   : ToolHandler as ToolHandlerClass,
      inputs  : {},
      outputs : {},
    };
  }
  undoPre() {}
  undo() {}
}

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a tool waiting for input", () => {
  test("a gesture that holds the input is idle, though not settled", async () => {
    const op = new CaptureOp();
    let finished!: () => void;
    op.finish = () => new Promise<void>((resolve) => (finished = resolve));
    await ctx.toolstack.execTool(c(), op);
    expect(openTools().map((t) => [t.start.toolpath, t.stage, t.awaitsInput])).toEqual([
      ["activity.capture", "modal", true],
    ]);
    expect(settleState()).toMatchObject({ settled: false, idle: true, handlers: 0 });

    end(op);
    expect(openTools()[0].awaitsInput).toBe(false);
    expect(settleState()).toMatchObject({ idle: false });
    finished();
    expect((await whenSettled()).settled).toBe(true);
  });

  test("a gesture that has not taken the input yet is not idle", async () => {
    const op = new CaptureOp();
    let ready!: () => void;
    op.ready = new Promise((resolve) => (ready = resolve));
    const run = ctx.toolstack.execTool(c(), op);
    await macrotask();
    expect(openTools()[0].awaitsInput).toBe(false);
    expect(settleState().idle).toBe(false);

    ready();
    await run;
    expect(openTools()[0].awaitsInput).toBe(true);
    expect(settleState().idle).toBe(true);
    end(op);
  });

  test("a promise from a handler's method keeps the tool from being idle until it settles", async () => {
    const op = new CaptureOp();
    let finish!: () => void;
    op.handle = () => new Promise<void>((resolve) => (finish = resolve));
    await ctx.toolstack.execTool(c(), op);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(settleState()).toMatchObject({ idle: false, handlers: 1 });

    finish();
    await macrotask();
    expect(settleState()).toMatchObject({ idle: true, handlers: 0 });
    end(op);
  });

  test("a macro waits for input through the gesture of a member", async () => {
    const gesture = new GestureOp();
    const macro = new ToolMacro().add(new SetOp()).add(gesture);
    await ctx.toolstack.execTool(c(), macro);
    expect(openTools().map((t) => [t.start.toolpath, t.stage, t.awaitsInput])).toEqual([
      [undefined, "modal", true],
      ["activity.gesture", "modal", true],
    ]);
    expect(settleState().idle).toBe(true);

    ctx.toolstack.gestureOf(gesture)!.end();
    expect((await whenSettled()).settled).toBe(true);
  });
});

describe("path work", () => {
  test("a queued flush and a trailing debounce are pending, by datapath, until they run", async () => {
    const seen: unknown[] = [];
    const raf = ctx.api.watch(c, "model.x", (v) => seen.push(v));
    const slow = ctx.api.watch(c, "model.x", (v) => seen.push(v), { debounce: { trailing: 20 } });

    expect(pendingPathWork()).toMatchObject({ dirty: ["model.x", "model.x"] });
    expect(isSettled()).toBe(false);

    flushPathNotifications();
    expect(pendingPathWork()).toMatchObject({ dirty: [], debounced: ["model.x"] });
    expect(isSettled()).toBe(false);

    const state = await whenSettled();
    expect(state.settled).toBe(true);
    expect(pendingPathWork().debounced).toEqual([]);
    expect(seen).toEqual([0, 0]);
    raf.remove();
    slow.remove();
  });

  test("whenSettled gives up after its timeout and says what it was waiting on", async () => {
    const op = new DragOp();
    await ctx.toolstack.execTool(c(), op);
    const state = await whenSettled(20);
    expect(state.settled).toBe(false);
    expect(state.tools.map((t) => t.start.toolpath)).toEqual(["activity.drag"]);
    end(op);
  });

  test("poll ticks are counted", () => {
    const w = ctx.api.watch(c, "model.x", () => {});
    w.tick();
    w.tick();
    expect(pendingPathWork().pollTicks).toBe(2);
    w.remove();
  });
});

describe("change notifications", () => {
  test("each is heard as it is given while tracking is on, and none while it is off", () => {
    const heard: [string | undefined, string | undefined][] = [];
    const stop = onPathNotify((path, prop) => heard.push([path, prop]));
    try {
      setActivityTracking(false);
      notifyPathChange("doc.width");
      expect(heard).toEqual([]);
      setActivityTracking(true);
      notifyPathChange("doc.width");
      notifyPathChange(undefined, "zoom");
      notifyPathChange();
      expect(heard).toEqual([
        ["doc.width", undefined],
        [undefined, "zoom"],
        [undefined, undefined],
      ]);
    } finally {
      stop();
      flushPathNotifications();
    }
  });
});

describe("with tracking off", () => {
  test("nothing is sent, opened, counted or allocated per tool", async () => {
    setActivityTracking(false);
    const before = toolEventCount();

    verdict = () => Promise.resolve(true);
    await ctx.api.execTool(c(), "activity.set()");
    await ctx.toolstack.execTool(c(), new GatedOp());
    const op = new DragOp();
    await ctx.toolstack.execTool(c(), op);
    end(op, true);
    await ctx.toolstack.undo();
    new HotKey("Z", ["CTRL"], "activity.set()").exec(c());
    await ctx.toolstack.idle();

    expect(toolEventCount()).toBe(before);
    expect(events).toEqual([]);
    expect(openTools()).toEqual([]);
    expect(pendingCanRun()).toBe(0);
    expect(() => settleState()).toThrow(/tracking is off/);
    expect(log).toContain("set:exec");
  });
});
