import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { Container } from "../scripts/core/ui";
import { iconmanager, PackFlags } from "../scripts/core/ui_base";
import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import {
  flushPathNotifications,
  notifyPathChange,
} from "../scripts/path-controller/controller/pathwatch";
import { setActivityTracking, whenSettled } from "../scripts/path-controller/toolsys/activity";
import {
  _setModalAreaClass,
  popModalLight,
  pushModalLight,
} from "../scripts/path-controller/util/simple_events";
import { followerCount } from "../scripts/core/utils/tool_can_run";
import { ToolOp, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import { ToolHandler } from "../scripts/path-controller/toolsys/toolhandler";
import { IntProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { clearAspectCallbacks } from "../scripts/core/aspect";
import { KeyMap } from "../scripts/path-controller/util/simple_events";
import type { IContextBase } from "../scripts/core/context_base";

// A tool() button greys out while its command refuses. Enabled, it asks again when a counter
// moves; disabled, it asks at every update

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  HTMLCanvasElement.prototype.getContext = function () {
    return { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
  } as unknown as HTMLCanvasElement["getContext"];
});

const state = {
  answer    : true as CanRunResult | Promise<CanRunResult>,
  asked     : 0,
  threw     : false,
  lastAmount: 0,
};

class GatedTool extends ToolOp<{ amount: IntProperty }> {
  static tooldef() {
    return {
      uiname  : "Gated",
      toolpath: "can_run_test.gated",
      inputs  : { amount: new IntProperty(1) },
    };
  }

  static canRun(_ctx: unknown, toolop?: GatedTool) {
    state.asked++;
    if (state.threw) {
      throw new Error("boom");
    }
    state.lastAmount = toolop?.inputs.amount.getValue() ?? -1;
    return state.answer as CanRunResult;
  }
}

/** One undoable step that changes nothing, to move the toolstack through a real push. */
class StepTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Step", toolpath: "can_run_test.step", inputs: {} };
  }
  exec() {}
  undoPre() {}
  undo() {}
}

/** May run only with a step to undo, read from the toolstack and from nothing that notifies. */
class NeedsHistoryTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Needs History", toolpath: "can_run_test.needs_history", inputs: {} };
  }
  static canRun(ctx: { toolstack: ToolStack }) {
    return ctx.toolstack.cur >= 0;
  }
}

/** A tool with no canRun of its own, which can never refuse. */
class PlainTool extends ToolOp<{}> {
  static built = 0;
  constructor() {
    super();
    PlainTool.built++;
  }
  static tooldef() {
    return { uiname: "Plain", toolpath: "can_run_test.plain", inputs: {} };
  }
}

/** May run only with a step to redo, read from the toolstack alone. */
class NeedsRedoTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Needs Redo", toolpath: "can_run_test.needs_redo", inputs: {} };
  }
  static canRun(ctx: { toolstack: ToolStack }) {
    return ctx.toolstack.cur < ctx.toolstack.length - 1;
  }
}

/** The same question as NeedsRedoTool, answered a few milliseconds later. */
class LateRedoTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Late Redo", toolpath: "can_run_test.late_redo", inputs: {} };
  }
  static async canRun(ctx: { toolstack: ToolStack }) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return ctx.toolstack.cur < ctx.toolstack.length - 1;
  }
}

/** Reads the toolstack's head, which goes through its lock. */
class HeadReadingTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Head Reading", toolpath: "can_run_test.head_reading", inputs: {} };
  }
  static async canRun(ctx: { toolstack: ToolStack }) {
    state.asked++;
    return (await ctx.toolstack.head) === undefined;
  }
}

/** Notifies a path each time it is asked. */
class NotifyingTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Notifying", toolpath: "can_run_test.notifying", inputs: {} };
  }
  static canRun() {
    state.asked++;
    notifyPathChange("can_run_test.side_effect");
    return true;
  }
}

/** Notifies a path after an await, so the notification lands after the flush has returned. */
class LateNotifyingTool extends ToolOp<{}> {
  static tooldef() {
    return { uiname: "Late Notifying", toolpath: "can_run_test.late_notifying", inputs: {} };
  }
  static async canRun() {
    state.asked++;
    await Promise.resolve();
    notifyPathChange("can_run_test.side_effect");
    return true;
  }
}

/** A step with a gesture, whose re-run throws. */
class GestureStepTool extends ToolOp<{}> {
  static tooldef() {
    return {
      uiname  : "Gesture Step",
      toolpath: "can_run_test.gesture_step",
      inputs  : {},
      modal   : GestureStepHandler,
    };
  }
  undoPre() {}
  undo() {}
  override reexec() {
    throw new Error("the gesture threw");
  }
}

/** Runs without taking the input, so that only the toolstack says a gesture is running. */
class GestureStepHandler extends ToolHandler<GestureStepTool> {
  override start(ctx: Parameters<ToolHandler["start"]>[0]) {
    this._begin(ctx);
  }
}

function makeCtx(): IContextBase & { toolstack: ToolStack } {
  const registry = new ToolRegistry(undefined, "can_run_test_registry");
  for (const cls of [
    GatedTool,
    StepTool,
    NeedsHistoryTool,
    PlainTool,
    NeedsRedoTool,
    LateRedoTool,
    HeadReadingTool,
    NotifyingTool,
    LateNotifyingTool,
    GestureStepTool,
  ]) {
    registry.register(cls as never);
  }
  const api = new DataAPI();
  api.registries = [...api.registries, registry];
  const toolstack = new ToolStack();
  return {
    api,
    toolstack,
    screen: { sareas: [], keymap: new KeyMap() },
    toLocked() {
      return this;
    },
  } as never;
}

function container(ctx: IContextBase): Container {
  const con = UIBase.createElement("rowframe-x") as Container;
  con.ctx = ctx as never;
  con.checkInit();
  return con;
}

afterEach(() => {
  Object.assign(state, { answer: true, asked: 0, threw: false, lastAmount: 0 });
  Container.toolButtonsFollowCanRun = true;
  vi.restoreAllMocks();
});

describe("a tool() button follows its command's canRun", () => {
  test("a refusal disables the button through internalDisabled and states the reason", () => {
    state.answer = { reason: "Not now." };
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();

    expect(button.disabled).toBe(true);
    expect(button.internalDisabled).toBe(true);
    expect(button._client_disabled_set).toBeFalsy();
    expect(button.refusalReason).toEqual({ reason: "Not now." });
  });

  test("a click on the disabled button runs nothing", () => {
    state.answer = false;
    const ctx = makeCtx();
    const exec = vi.spyOn(ctx.api, "execTool");
    const button = container(ctx).tool("can_run_test.gated()")!;
    button.update();
    // the button drops the click itself, so the click goes through the button (J51)
    button.dispatchEvent(new MouseEvent("click"));
    expect(exec).not.toHaveBeenCalled();
  });

  test("enabled, it asks again only when a notification or the toolstack has moved", () => {
    const ctx = makeCtx();
    const button = container(ctx).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;
    button.update();
    expect(state.asked).toBe(asked);

    state.answer = false;
    notifyPathChange("some.path");
    button.update();
    expect(state.asked).toBe(asked + 1);
    expect(button.disabled).toBe(true);
  });

  test("disabled, it asks at every update, so a write that notifies nobody cannot leave it dead", () => {
    // the pattern of saveAppFile: a flag canRun reads, set and cleared with no notification
    const ctx = makeCtx();
    const button = container(ctx).tool("can_run_test.gated()")!;
    button.update();
    expect(button.disabled).toBe(false);

    state.answer = { reason: "A save is running." };
    notifyPathChange();
    button.update();
    expect(button.disabled).toBe(true);

    state.answer = true;
    button.update();
    expect(button.disabled).toBe(false);
    expect(button.refusalReason).toBeUndefined();
  });

  test("a different toolstack on the context counts as a change", () => {
    const ctx = makeCtx();
    const button = container(ctx).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;

    state.answer = false;
    ctx.toolstack = new ToolStack();
    button.update();
    expect(state.asked).toBe(asked + 1);
    expect(button.disabled).toBe(true);
  });

  test("a real push, undo and redo move the revision, and the button follows each", async () => {
    const ctx = makeCtx();
    const stack = ctx.toolstack;
    const button = container(ctx).tool("can_run_test.needs_history()")!;
    button.update();
    expect(button.disabled).toBe(true);

    let revision = stack.revision;
    await stack.execTool(ctx, new StepTool());
    expect(stack.revision).toBeGreaterThan(revision);
    button.update();
    expect(button.disabled).toBe(false);

    // enabled, the button sees the undo only through the revision: nothing here notifies
    revision = stack.revision;
    await stack.undo();
    expect(stack.revision).toBeGreaterThan(revision);
    button.update();
    expect(button.disabled).toBe(true);

    revision = stack.revision;
    await stack.redo();
    expect(stack.revision).toBeGreaterThan(revision);
    button.update();
    expect(button.disabled).toBe(false);

    revision = stack.revision;
    stack.reset();
    expect(stack.revision).toBeGreaterThan(revision);
  });

  test("an older late answer never lands over a newer one", async () => {
    let settle!: (value: CanRunResult) => void;
    state.answer = new Promise((resolve) => (settle = resolve));
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    expect(button.disabled).toBe(true);

    state.answer = true;
    notifyPathChange();
    button.update();
    expect(button.disabled).toBe(false);

    settle(false);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(button.disabled).toBe(false);
  });

  test("a disabled button waiting on a late answer does not ask again", () => {
    state.answer = new Promise(() => {});
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;
    button.update();
    button.update();
    expect(state.asked).toBe(asked);
  });

  test("a tool with no canRun of its own is never asked, and no op is built for it", () => {
    PlainTool.built = 0;
    const button = container(makeCtx()).tool("can_run_test.plain()")!;
    button.update();
    notifyPathChange();
    button.update();
    expect(PlainTool.built).toBe(0);
    expect(button.disabled).toBe(false);
  });

  test("a following button still takes update.after hooks, and both run", () => {
    state.answer = false;
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    let hooked = 0;
    button.updateAfter(() => hooked++);
    (button.update as unknown as { after(cb: () => void): void }).after(() => hooked++);
    button.update();
    expect(hooked).toBe(2);
    expect(button.disabled).toBe(true);
    expect(() => clearAspectCallbacks(button)).not.toThrow();
  });

  test("a consumer's own disabled survives an accepting answer", () => {
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.disabled = true;
    notifyPathChange();
    button.update();
    expect(button.disabled).toBe(true);
  });

  test("before the first late answer the button is disabled; later it keeps its last answer", async () => {
    let settle!: (value: CanRunResult) => void;
    state.answer = new Promise((resolve) => (settle = resolve));
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    expect(button.disabled).toBe(true);
    expect(button.refusalReason).toBeUndefined();

    settle(true);
    await vi.waitFor(() => expect(button.disabled).toBe(false));

    state.answer = new Promise(() => {});
    notifyPathChange();
    button.update();
    expect(button.disabled).toBe(false);
  });

  test("a canRun that throws is logged once and leaves the button enabled", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    state.threw = true;
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    notifyPathChange();
    button.update();

    expect(button.disabled).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("a call's own createCb opts out, unless the call says followCanRun", () => {
    const createCb = () => GatedTool.invoke({} as never, { amount: 3 }) as never;
    state.answer = false;
    const con = container(makeCtx());
    const own = con.tool("can_run_test.gated()", { createCb })!;
    own.update();
    expect(own.disabled).toBe(false);
    expect(state.asked).toBe(0);

    const positional = con.tool("can_run_test.gated()", 0, createCb);
    positional!.update();
    expect(positional!.disabled).toBe(false);
    expect(state.asked).toBe(0);
  });

  test("with followCanRun, the op asked about is built by the call's createCb at each check", () => {
    let amount = 3;
    const button = container(makeCtx()).tool("can_run_test.gated()", {
      createCb    : () => GatedTool.invoke({} as never, { amount }) as never,
      followCanRun: true,
    })!;
    button.update();
    expect(state.lastAmount).toBe(3);

    amount = 7;
    notifyPathChange();
    button.update();
    expect(state.lastAmount).toBe(7);
  });

  test("the application switch and the per-call option turn it off", () => {
    state.answer = false;
    Container.toolButtonsFollowCanRun = false;
    const con = container(makeCtx());
    const off = con.tool("can_run_test.gated()")!;
    const on = con.tool("can_run_test.gated()", { followCanRun: true })!;
    off.update();
    on.update();
    expect(off.disabled).toBe(false);
    expect(on.disabled).toBe(true);

    Container.toolButtonsFollowCanRun = true;
    const optedOut = con.tool("can_run_test.gated()", { followCanRun: false })!;
    optedOut.update();
    expect(optedOut.disabled).toBe(false);
  });
});

/** Lets late answers land. */
async function whenAnswered() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** A container in the document, so that its buttons are connected. */
function mounted(ctx: IContextBase): Container {
  const con = container(ctx);
  document.body.appendChild(con);
  return con;
}

describe("a connected tool() button is asked again at the notification flush", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    // the flush drops the buttons that left the document
    notifyPathChange();
    flushPathNotifications();
    setActivityTracking(false);
  });

  test("after an undo, Redo is enabled by the flush alone, with no update()", async () => {
    const ctx = makeCtx();
    const stack = ctx.toolstack;
    const button = mounted(ctx).tool("can_run_test.needs_redo()")!;
    button.update();
    expect(button.disabled).toBe(true);

    await stack.execTool(ctx, new StepTool());
    flushPathNotifications();
    await stack.undo();
    expect(button.disabled).toBe(true);
    flushPathNotifications();
    expect(button.disabled).toBe(false);

    await stack.redo();
    flushPathNotifications();
    expect(button.disabled).toBe(true);
  });

  test("a notification that no watcher hears still reaches the button at the flush", () => {
    const button = mounted(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;

    state.answer = { reason: "Not now." };
    notifyPathChange("nobody.watches.this");
    expect(state.asked).toBe(asked);
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
    expect(button.disabled).toBe(true);
  });

  test("a flush asks no button whose inputs did not move, a disabled one included", () => {
    state.answer = false;
    const ctx = makeCtx();
    const button = mounted(ctx).tool("can_run_test.gated()")!;
    button.update();
    expect(button.disabled).toBe(true);
    const asked = state.asked;

    flushPathNotifications();
    // another toolstack moves; this button's stack and the notification gen do not
    new ToolStack().touch();
    flushPathNotifications();
    expect(state.asked).toBe(asked);
  });

  test("one flush after many moves asks each button once", () => {
    const ctx = makeCtx();
    const button = mounted(ctx).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;

    for (let i = 0; i < 10; i++) {
      notifyPathChange(`some.path${i}`);
      ctx.toolstack.touch();
    }
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
  });

  test("a settled state includes a late canRun answer the flush asked for", async () => {
    setActivityTracking(true);
    const ctx = makeCtx();
    const stack = ctx.toolstack;
    const button = mounted(ctx).tool("can_run_test.late_redo()")!;
    button.update();
    await stack.execTool(ctx, new StepTool());
    expect((await whenSettled(1000)).settled).toBe(true);
    expect(button.disabled).toBe(true);

    await stack.undo();
    expect((await whenSettled(1000)).settled).toBe(true);
    expect(button.disabled).toBe(false);
  });

  test("a canRun that reads the toolstack's head still lets the state settle", async () => {
    setActivityTracking(true);
    const button = mounted(makeCtx()).tool("can_run_test.head_reading()")!;
    button.update();
    const asked = state.asked;

    notifyPathChange("some.path");
    expect((await whenSettled(500)).settled).toBe(true);
    expect(state.asked).toBe(asked + 1);
    expect(button.disabled).toBe(false);
  });

  test("a canRun that notifies is asked once per flush and lets the state settle", async () => {
    setActivityTracking(true);
    const button = mounted(makeCtx()).tool("can_run_test.notifying()")!;
    button.update();
    expect((await whenSettled(500)).settled).toBe(true);
    const asked = state.asked;

    notifyPathChange("some.path");
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
    expect((await whenSettled(500)).settled).toBe(true);
    expect(state.asked).toBe(asked + 1);
  });

  // its answer lands after its own notification, so it is asked once more, and no more
  test("a canRun that notifies after an await is asked twice, not at every flush", async () => {
    const button = mounted(makeCtx()).tool("can_run_test.late_notifying()")!;
    button.update();
    await whenAnswered();
    flushPathNotifications();
    await whenAnswered();
    const asked = state.asked;

    notifyPathChange("some.path");
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      flushPathNotifications();
    }
    expect(state.asked).toBe(asked + 2);
  });

  test("the same canRun asked from update() is asked twice, not at every update()", async () => {
    const button = mounted(makeCtx()).tool("can_run_test.late_notifying()")!;
    const asked = state.asked;
    button.update();
    for (let i = 0; i < 10; i++) {
      await whenAnswered();
      flushPathNotifications();
      button.update();
    }
    expect(state.asked).toBe(asked + 2);
  });

  test("a canRun that never answers on one button does not stop another at the flush", async () => {
    const ctx = makeCtx();
    const con = mounted(ctx);
    const stuck = con.tool("can_run_test.gated()")!;
    const redo = con.tool("can_run_test.needs_redo()")!;
    stuck.update();
    redo.update();

    // the flush asks the stuck button, whose answer never comes
    state.answer = new Promise(() => {});
    await ctx.toolstack.execTool(ctx, new StepTool());
    flushPathNotifications();
    await ctx.toolstack.undo();
    flushPathNotifications();
    expect(redo.disabled).toBe(false);
  });

  test("a slow canRun is skipped while out and asked once more when it lands after a move", async () => {
    const ctx = makeCtx();
    const con = mounted(ctx);
    const slow = con.tool("can_run_test.gated()")!;
    const redo = con.tool("can_run_test.needs_redo()")!;
    slow.update();
    redo.update();

    let answer!: (value: CanRunResult) => void;
    state.answer = new Promise((resolve) => (answer = resolve));
    await ctx.toolstack.execTool(ctx, new StepTool());
    flushPathNotifications();
    const asked = state.asked;

    await ctx.toolstack.undo();
    flushPathNotifications();
    expect(redo.disabled).toBe(false);
    expect(state.asked).toBe(asked);

    state.answer = true;
    answer(true);
    await whenAnswered();
    flushPathNotifications();
    await whenAnswered();
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
  });

  test("a watcher that throws during a flush does not stop later wakes", () => {
    const ctx = makeCtx();
    const button = mounted(ctx).tool("can_run_test.gated()")!;
    button.update();
    // its first delivery throws
    const watcher = ctx.api.watch(ctx as never, "no.such.path", () => {
      throw new Error("a watcher threw");
    });

    state.answer = false;
    notifyPathChange("some.path");
    expect(() => flushPathNotifications()).toThrow("a watcher threw");
    expect(button.disabled).toBe(true);

    state.answer = true;
    notifyPathChange("some.path");
    flushPathNotifications();
    expect(button.disabled).toBe(false);
    watcher.remove();
  });

  for (const how of ["ends", "throws"]) {
    test(`a real gesture that ${how} keeps the flush off until its end, which asks once`, async () => {
      const ctx = makeCtx();
      const button = mounted(ctx).tool("can_run_test.gated()")!;
      button.update();
      const op = new GestureStepTool();
      await ctx.toolstack.execTool(ctx, op);
      const handler = ctx.toolstack.gestureOf(op)!;
      flushPathNotifications();
      const asked = state.asked;

      state.answer = false;
      notifyPathChange("stroke.dab");
      flushPathNotifications();
      expect(state.asked).toBe(asked);

      if (how === "ends") {
        handler.end();
      } else {
        handler.apply();
      }
      await handler.done;
      await ctx.toolstack.idle();
      expect(ctx.toolstack.activeHandler).toBeUndefined();
      flushPathNotifications();
      expect(state.asked).toBe(asked + 1);
      expect(button.disabled).toBe(true);
    });
  }

  test("while a widget's modal holds the input, the flush asks nothing; its end asks", () => {
    _setModalAreaClass({ lock() {}, unlock() {} });
    const button = mounted(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;

    const modal = pushModalLight({});
    state.answer = false;
    notifyPathChange("slider.value");
    flushPathNotifications();
    expect(state.asked).toBe(asked);

    popModalLight(modal);
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
    expect(button.disabled).toBe(true);
  });

  test("a button put back in the document follows again without an update()", async () => {
    const ctx = makeCtx();
    const con = mounted(ctx);
    const button = con.tool("can_run_test.needs_redo()")!;
    button.update();
    await ctx.toolstack.execTool(ctx, new StepTool());
    flushPathNotifications();

    con.remove();
    notifyPathChange("some.path");
    flushPathNotifications();
    expect(followerCount()).toBe(0);

    document.body.appendChild(con);
    expect(followerCount()).toBe(1);
    await ctx.toolstack.undo();
    flushPathNotifications();
    expect(button.disabled).toBe(false);
  });

  test("a hidden window flushes on a timer, since it runs no animation frames", async () => {
    setActivityTracking(true);
    const button = mounted(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    // a frame asked for before the window was hidden would flush; wait it out first
    expect((await whenSettled(500)).settled).toBe(true);
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);

    state.answer = false;
    notifyPathChange("some.path");
    const settled = await whenSettled(500);
    vi.unstubAllGlobals();
    expect(settled.settled).toBe(true);
    expect(button.disabled).toBe(true);
  });

  test("a window hidden while a frame is awaited flushes from a timer", async () => {
    setActivityTracking(true);
    const button = mounted(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    expect((await whenSettled(500)).settled).toBe(true);
    vi.stubGlobal("requestAnimationFrame", () => 0);

    // visible: the flush waits on a frame that will not come
    state.answer = false;
    notifyPathChange("some.path");
    expect((await whenSettled(50)).settled).toBe(false);

    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    const settled = await whenSettled(500);
    vi.unstubAllGlobals();
    expect(settled.settled).toBe(true);
    expect(button.disabled).toBe(true);
  });

  test("while its toolstack runs a gesture, the flush leaves the button to update()", () => {
    const ctx = makeCtx();
    const button = mounted(ctx).tool("can_run_test.gated()")!;
    button.update();
    const asked = state.asked;

    const running = vi
      .spyOn(ctx.toolstack, "activeHandler", "get")
      .mockReturnValue(new ToolHandler());
    notifyPathChange("stroke.dab");
    flushPathNotifications();
    expect(state.asked).toBe(asked);

    running.mockRestore();
    ctx.toolstack.touch();
    flushPathNotifications();
    expect(state.asked).toBe(asked + 1);
  });

  test("a button taken out of the document is dropped at the next flush and not asked", () => {
    const con = mounted(makeCtx());
    const button = con.tool("can_run_test.gated()")!;
    button.update();
    expect(followerCount()).toBe(1);
    const asked = state.asked;

    con.remove();
    notifyPathChange("some.path");
    flushPathNotifications();
    expect(followerCount()).toBe(0);
    expect(state.asked).toBe(asked);
  });

  test("a button never connected still follows through update()", () => {
    const button = container(makeCtx()).tool("can_run_test.gated()")!;
    button.update();
    expect(followerCount()).toBe(0);

    state.answer = false;
    notifyPathChange("some.path");
    flushPathNotifications();
    expect(button.disabled).toBe(false);
    button.update();
    expect(button.disabled).toBe(true);
  });
});

describe("a tool() button's icon", () => {
  beforeAll(() => {
    // no icon sheet loads in this environment, so each gets a stand-in image
    const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
    for (const sheet of sheets) {
      sheet.image ||= { src: "" };
    }
  });

  test("the object form's icon draws an icon button for a tool with none", () => {
    const button = container(makeCtx()).tool("can_run_test.gated()", {
      packflag: PackFlags.USE_ICONS,
      icon    : 7,
    })!;
    expect(button.tagName.toLowerCase()).toMatch(/^iconbutton-x/);
    expect((button as unknown as { icon: number }).icon).toBe(7);
    // the button still follows canRun
    state.answer = false;
    button.update();
    expect(button.disabled).toBe(true);
  });

  test("without an icon, a tool with none draws a text button", () => {
    const button = container(makeCtx()).tool("can_run_test.gated()", PackFlags.USE_ICONS)!;
    expect(button.tagName.toLowerCase()).toMatch(/^button-x/);
  });
});
