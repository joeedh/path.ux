import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { Container } from "../scripts/core/ui";
import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { notifyPathChange } from "../scripts/path-controller/controller/pathwatch";
import { ToolOp, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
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

function makeCtx(): IContextBase & { toolstack: ToolStack } {
  const registry = new ToolRegistry(undefined, "can_run_test_registry");
  for (const cls of [GatedTool, StepTool, NeedsHistoryTool, PlainTool]) {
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
    button.onclick?.(new MouseEvent("click") as PointerEvent);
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
