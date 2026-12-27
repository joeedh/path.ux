import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  haveModal,
  modalstack,
  popModalLight,
  _setModalAreaClass,
} from "../scripts/path-controller/util/simple_events";
import { IntProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolOp, UndoFlags, type ToolDef } from "../scripts/path-controller/toolsys/toolop";
import {
  ToolHandler,
  type AnyToolHandler,
  type ToolHandlerClass,
} from "../scripts/path-controller/toolsys/toolhandler";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import "../scripts/pathux";

// A macro whose members run gestures: the order of the steps, which members undo and redo cover, and
// how a member that is cancelled or throws ends the macro

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

/** The document: the numbers that have been added, in order. */
let added: number[] = [];
/** The amounts of the ops whose undo data was dropped, in order. */
let dropped: number[] = [];
let hooks: string[] = [];
let errors: ReturnType<typeof vi.spyOn>;
let warnings: ReturnType<typeof vi.spyOn>;

class HookStack extends ToolStack {
  override onGestureStart(op: ToolOp) {
    hooks.push(`start ${op.constructor.name}`);
  }
  override onGestureEnd(op: ToolOp, _handler: unknown, cancelled: boolean) {
    hooks.push(`${cancelled ? "cancel" : "end"} ${op.constructor.name}`);
  }
}

let stack: HookStack;
let ctx: ContextLike;

beforeEach(() => {
  added = [];
  dropped = [];
  hooks = [];
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  const base = { state: {}, api: {}, screen: document.body };
  ctx = base as unknown as ContextLike;
  stack = new HookStack(ctx);
  (base as unknown as { toolstack: ToolStack }).toolstack = stack;
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  vi.restoreAllMocks();
});

/** Adds `amount` to the end of the document. Undoing it takes off only that number. */
class AddOp extends ToolOp<{ amount: IntProperty }, { sum: IntProperty }> {
  before: number[] = [];

  constructor(amount?: number) {
    super();
    if (amount !== undefined) {
      this.inputs.amount.setValue(amount);
    }
  }
  static tooldef(): ToolDef {
    return {
      toolpath: "macro_gesture.add",
      uiname  : "Add",
      inputs  : { amount: new IntProperty(0) },
      outputs : { sum: new IntProperty(0) },
    };
  }
  override undoPre() {
    this.before = [...added];
  }
  override undo(): void | Promise<void> {
    if (added.length > this.before.length) {
      added.splice(this.before.length, 1);
    }
  }
  override exec(): void | Promise<void> {
    added = [...this.before, this.inputs.amount.getValue()];
    this.outputs.sum.setValue(added.reduce((a, b) => a + b, 0));
  }
  override calcUndoMem() {
    return this.before.length * 8;
  }
  override onUndoDestroy() {
    dropped.push(this.inputs.amount.getValue());
  }
}

/** Drags the amount it adds. */
class DragOp extends AddOp {
  static override tooldef(): ToolDef {
    return {
      ...super.tooldef(),
      toolpath: "macro_gesture.drag",
      modal   : DragHandler as ToolHandlerClass,
      inputs  : { dragged: new IntProperty(0), amount: new IntProperty(0) },
    };
  }
}

class DragHandler extends ToolHandler<DragOp> {
  move(amount: number) {
    this.inputs.amount.setValue(amount);
    this.apply();
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const drag = (op: ToolOp) => stack.gestureOf(op) as DragHandler;

function macroOf(...tools: ToolOp[]) {
  const macro = new ToolMacro();
  for (const tool of tools) {
    macro.add(tool);
  }
  return macro;
}

/** Starts a macro of `tools` and returns it with its handler. */
async function begin(...tools: ToolOp[]) {
  const macro = macroOf(...tools);
  await stack.execTool(ctx, macro);
  return { macro, handler: stack.gestureOf(macro) as AnyToolHandler };
}

describe("the members run in order", () => {
  test("steps, then a gesture, then steps make one undo entry", async () => {
    const move = new DragOp();
    const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
    expect(added).toEqual([1]);
    expect(stack.activeHandler).toBe(drag(move));
    expect(stack.locked).toBe(false);

    drag(move).move(2);
    drag(move).move(5);
    expect(added).toEqual([1, 5]);
    drag(move).end();
    expect(await handler.done).toEqual({ cancelled: false });

    expect(added).toEqual([1, 5, 3]);
    expect([...stack]).toEqual([macro]);
    expect(stack.activeHandler).toBeUndefined();
    expect(haveModal()).toBe(false);
    expect(hooks).toEqual(["start ToolMacro", "start DragOp", "end DragOp", "end ToolMacro"]);

    await stack.undo();
    expect(added).toEqual([]);
    await stack.redo();
    expect(added).toEqual([1, 5, 3]);
    await stack.rerun(macro as never);
    expect(added).toEqual([1, 5, 3]);
  });

  test("one gesture follows another, and neither has a pointer of its own", async () => {
    const [first, second] = [new DragOp(), new DragOp()];
    const macro = macroOf(first, second);
    const press = new PointerEvent("pointerdown", { pointerId: 7 });
    await stack.execTool(ctx, macro, press);
    const { done } = stack.gestureOf(macro)!;
    expect(drag(first).ownPointer).toBeUndefined();
    expect(stack.gestureOf(second)).toBeUndefined();

    drag(first).move(1);
    drag(first).end();
    await settled();
    expect(stack.gestureOf(first)).toBeUndefined();
    expect(stack.activeHandler).toBe(drag(second));
    expect(modalstack).toHaveLength(1);
    drag(second).move(2);
    drag(second).end();
    await done;
    expect(added).toEqual([1, 2]);
    expect(stack).toHaveLength(1);
  });

  test("a gesture's results reach the step connected to it", async () => {
    const [move, add] = [new DragOp(), new AddOp()];
    const macro = macroOf(move, add);
    macro.connect(move, "sum", add, "amount");
    await stack.execTool(ctx, macro);
    const { done } = stack.gestureOf(macro)!;
    drag(move).move(4);
    drag(move).end();
    await done;
    expect(added).toEqual([4, 4]);
  });

  test("a gesture that never applied counts as run", async () => {
    const move = new DragOp();
    const { macro, handler } = await begin(move, new AddOp(3));
    drag(move).end();
    await handler.done;
    expect(added).toEqual([3]);
    expect(macro.ranTools).toHaveLength(2);
  });

  test("a tool queued during the gesture runs after the steps that follow it", async () => {
    const move = new DragOp();
    const { handler } = await begin(move, new AddOp(3));
    drag(move).move(2);
    drag(move).end();
    const later = stack.execTool(ctx, new AddOp(9));
    await Promise.all([handler.done, later]);
    expect(added).toEqual([2, 3, 9]);
    expect(stack).toHaveLength(2);
  });

  test("a macro inside a macro runs its members' gestures", async () => {
    const [inner, last] = [new DragOp(), new DragOp()];
    const { handler } = await begin(new AddOp(1), macroOf(inner, new AddOp(3)), last);
    drag(inner).move(2);
    drag(inner).end();
    await settled();
    drag(last).move(4);
    drag(last).end();
    await handler.done;
    expect(added).toEqual([1, 2, 3, 4]);
    await stack.undo();
    expect(added).toEqual([]);
  });

  test("the type class has a gesture when any member has", () => {
    const modalOf = (macro: ToolMacro<ContextLike>) => macro._getTypeClass().tooldef().modal;
    expect(modalOf(macroOf(new AddOp(), new DragOp()))).toBe(macroOf(new DragOp()).handlerClass());
    expect(modalOf(macroOf(new AddOp()))).toBeUndefined();
  });

  test("{ modal: false } runs every member once from its inputs", async () => {
    await stack.execTool(ctx, macroOf(new AddOp(1), new DragOp(2)), undefined, { modal: false });
    expect(added).toEqual([1, 2]);
    expect(hooks).toEqual([]);
  });
});

test("an undo during a gesture takes back the member that is running too", async () => {
  const move = new DragOp();
  const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
  drag(move).move(2);
  await stack.undo();
  expect(added).toEqual([]);
  drag(move).end();
  await handler.done;
  expect(added).toEqual([]);
  expect(macro.ranTools).toHaveLength(2);
  await stack.redo();
  expect(added).toEqual([1, 2]);
  await stack.undo();
  expect(added).toEqual([]);
});

test("a cancelled macro runs in full when it is run again", async () => {
  const move = new DragOp(2);
  const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
  drag(move).end(true);
  await handler.done;
  await stack.undo();
  await stack.execTool(ctx, macro, undefined, { modal: false });
  expect(added).toEqual([1, 2, 3]);
});

describe("a macro with NO_UNDO", () => {
  test("is not undone by a cancel, as no op with NO_UNDO is", async () => {
    const macro = macroOf(new AddOp(1), new DragOp());
    macro.undoflag |= UndoFlags.NO_UNDO;
    await stack.execTool(ctx, macro);
    const handler = stack.gestureOf(macro)!;
    handler.end(true);
    expect(await handler.done).toEqual({ cancelled: true });
    expect(added).toEqual([1]);
    expect(stack).toHaveLength(0);
  });

  test("runs no more steps once the toolstack was reset", async () => {
    const move = new DragOp();
    const macro = macroOf(move, new AddOp(3));
    macro.undoflag |= UndoFlags.NO_UNDO;
    await stack.execTool(ctx, macro);
    const [handler, moving] = [stack.gestureOf(macro)!, drag(move)];
    stack.reset();
    moving.end();
    await handler.done;
    expect(added).toEqual([]);
  });
});

describe("a macro inside a macro", () => {
  test("a cancel in the inner one ends both", async () => {
    const move = new DragOp();
    const inner = macroOf(new AddOp(1), move, new AddOp(2));
    const { macro, handler } = await begin(inner, new AddOp(3));
    drag(move).move(5);
    drag(move).end(true);
    expect(await handler.done).toEqual({ cancelled: false });
    expect(added).toEqual([1]);
    expect(macro.endedEarly).toBe(true);
    expect(macro.isUnusedInput(move.inputs.dragged)).toBe(true);
    await stack.undo();
    expect(added).toEqual([]);
  });

  test("a cancel that leaves nothing takes the outer one off the stack", async () => {
    const move = new DragOp();
    const { handler } = await begin(macroOf(move), new AddOp(3));
    drag(move).end(true);
    await handler.done;
    expect(added).toEqual([]);
    expect(stack).toHaveLength(0);
  });

  test("a throw after the inner one ended as it started still rejects execTool", async () => {
    // an inner macro whose members have no gesture ends within its own start
    const inner = macroOf(new AddOp(2));
    const cls = macroOf(new DragOp()).handlerClass();
    inner.handlerClass = () => cls;
    const bad = new AddOp(1);
    bad.exec = () => {
      throw new Error("exec failed");
    };
    await expect(stack.execTool(ctx, macroOf(inner, bad))).rejects.toThrow("exec failed");
    expect(stack.activeHandler).toBeUndefined();
    expect(errors).not.toHaveBeenCalled();
  });

  test("its members are run with the locked context", async () => {
    const locked = { ...ctx, locked: true } as unknown as ContextLike;
    ctx.toLocked = () => locked;
    const seen: unknown[] = [];
    const [add, move] = [new AddOp(1), new DragOp()];
    for (const op of [add, move]) {
      const { undoPre } = op;
      op.undoPre = (c?: ContextLike) => {
        seen.push(c);
        undoPre.call(op);
      };
    }
    const { handler } = await begin(macroOf(add, move));
    drag(move).end();
    await handler.done;
    expect(seen).toEqual([locked, locked]);
    expect(seen.every((c) => c === locked)).toBe(true);
  });
});

describe("a cancelled member ends the macro", () => {
  test("the members before it stay, and undo, redo, rerun and replay cover only those", async () => {
    const move = new DragOp();
    const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
    drag(move).move(2);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(await handler.done).toEqual({ cancelled: false });
    expect(added).toEqual([1]);
    expect([...stack]).toEqual([macro]);
    expect(hooks.slice(2)).toEqual(["cancel DragOp", "end ToolMacro"]);
    expect(macro.isUnusedInput(move.inputs.dragged)).toBe(true);

    await stack.undo();
    expect(added).toEqual([]);
    await stack.redo();
    expect(added).toEqual([1]);
    await stack.rerun(macro as never);
    expect(added).toEqual([1]);
    await stack.replay();
    expect(added).toEqual([1]);
  });

  test("with none before it, the macro leaves the stack and the redo entries return", async () => {
    await stack.execTool(ctx, new AddOp(8));
    await stack.undo();
    const move = new DragOp();
    const { handler } = await begin(move, new AddOp(3));
    drag(move).move(2);
    drag(move).end(true);
    expect(await handler.done).toEqual({ cancelled: false });
    expect(added).toEqual([]);
    expect(stack).toHaveLength(1);
    await stack.redo();
    expect(added).toEqual([8]);
  });

  test("its inputs are not saved as defaults, and those of the members before it are", async () => {
    // a shape no other test here saves defaults for
    const move = new DragOp();
    const { macro, handler } = await begin(new AddOp(6), new AddOp(6), move);
    drag(move).inputs.dragged.setValue(5);
    drag(move).end(true);
    await handler.done;
    expect(macro.hasDefault(macro.inputs.dragged, "dragged")).toBe(false);

    const again = new DragOp();
    const next = await begin(new AddOp(6), new AddOp(6), again);
    drag(again).inputs.dragged.setValue(5);
    drag(again).end();
    await next.handler.done;
    expect(next.macro.hasDefault(macro.inputs.dragged, "dragged")).toBe(true);
  });

  test("one with NO_UNDO is not undone", async () => {
    const move = new DragOp();
    move.undoflag |= UndoFlags.NO_UNDO;
    const undo = vi.spyOn(move, "undo");
    const { handler } = await begin(new AddOp(1), move);
    drag(move).end(true);
    await handler.done;
    await stack.undo();
    expect(undo).not.toHaveBeenCalled();
    expect(added).toEqual([]);
  });

  test("a member whose undo throws is still covered by the macro's undo", async () => {
    const move = new DragOp();
    const { macro, handler } = await begin(new AddOp(1), move);
    drag(move).move(2);
    const undo = vi.spyOn(move, "undo").mockImplementationOnce(() => {
      throw new Error("undo failed");
    });
    drag(move).end(true);
    expect(await handler.done).toMatchObject({ error: { message: "undo failed" } });
    expect(macro.ranTools).toHaveLength(2);
    await stack.undo();
    expect(undo).toHaveBeenCalledTimes(2);
    expect(added).toEqual([]);
  });

  test("a member that declines to start ends the macro too", async () => {
    class DecliningHandler extends DragHandler {
      override start() {
        this.end(true);
      }
    }
    const move = new DragOp();
    move.handlerClass = () => DecliningHandler;
    await stack.execTool(ctx, macroOf(new AddOp(1), move, new AddOp(3)));
    expect(added).toEqual([1]);
    expect(stack.activeHandler).toBeUndefined();
    expect(stack).toHaveLength(1);
  });
});

describe("the macro's own handler", () => {
  test("a cancel undoes every member and takes the macro off the stack", async () => {
    const move = new DragOp();
    const { handler } = await begin(new AddOp(1), move, new AddOp(3));
    drag(move).move(2);
    handler.end(true);
    expect(haveModal()).toBe(false);
    expect(await handler.done).toEqual({ cancelled: true });
    expect(added).toEqual([]);
    expect(stack).toHaveLength(0);
    expect(hooks.slice(2)).toEqual(["cancel DragOp", "cancel ToolMacro"]);
  });

  test("an end ends the member, and the macro goes on", async () => {
    const [first, second] = [new DragOp(), new DragOp()];
    const { handler } = await begin(first, second);
    drag(first).move(1);
    handler.end();
    await settled();
    expect(handler.running).toBe(true);
    expect(stack.activeHandler).toBe(drag(second));
    handler.end();
    expect(await handler.done).toEqual({ cancelled: false });
    expect(added).toEqual([1]);
  });

  test("a cancel while a step runs takes effect after it", async () => {
    let open!: () => void;
    const slow = new AddOp(3);
    slow.execPost = () => new Promise<void>((resolve) => (open = resolve));
    const move = new DragOp();
    const { handler } = await begin(move, slow, new DragOp());
    drag(move).move(2);
    drag(move).end();
    await settled();
    handler.end(true);
    expect(handler.running).toBe(true);
    open();
    expect(await handler.done).toEqual({ cancelled: true });
    expect(added).toEqual([]);
    expect(stack).toHaveLength(0);
  });
});

describe("a member that throws ends the macro", () => {
  test("a gesture whose re-run throws is undone, and the members before it stay", async () => {
    const move = new DragOp();
    const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
    drag(move).move(2);
    vi.spyOn(move, "exec").mockImplementationOnce(() => {
      throw new Error("exec failed");
    });
    drag(move).move(3);
    expect(await handler.done).toMatchObject({
      cancelled: false,
      error    : { message: "exec failed" },
    });
    expect(added).toEqual([1]);
    expect(macro.ranTools).toHaveLength(1);
    expect(errors).toHaveBeenCalledTimes(1);
  });

  test("the first member's throw drops the macro and rejects execTool", async () => {
    const bad = new AddOp(1);
    bad.exec = () => {
      throw new Error("exec failed");
    };
    const macro = macroOf(bad, new DragOp());
    const phases: string[] = [];
    macro.onExecError = (_ctx, _error, phase) => void phases.push(phase);
    await expect(stack.execTool(ctx, macro)).rejects.toThrow("exec failed");
    expect(stack).toHaveLength(0);
    expect(stack.activeHandler).toBeUndefined();
    expect(phases).toEqual(["modalStart"]);
    expect(hooks).toEqual(["start ToolMacro", "cancel ToolMacro"]);
  });
});

describe("a macro dropped by the memory limit", () => {
  /** Puts enough ops on top of what is there for the limit to drop it. */
  const dropOldest = async () => {
    for (let i = 0; i < 3; i++) {
      await stack.execTool(ctx, new AddOp(100 + i));
    }
    stack.limitMemory(0);
    expect(stack).toHaveLength(3);
  };

  test("tells each member to free its undo data, also in a macro inside it", async () => {
    await stack.execTool(ctx, macroOf(new AddOp(1), macroOf(new AddOp(2), new AddOp(3))));
    await dropOldest();
    expect(dropped).toEqual([1, 2, 3]);
  });

  test("leaves out the members that did not run", async () => {
    const move = new DragOp();
    const { handler } = await begin(new AddOp(1), move, new AddOp(3));
    drag(move).end(true);
    await handler.done;
    await dropOldest();
    expect(dropped).toEqual([1]);
  });
});

test("the macro ends where it is once something else is on top of it", async () => {
  const move = new DragOp();
  const { macro, handler } = await begin(new AddOp(1), move, new AddOp(3));
  await stack.execTool(ctx, new AddOp(9));
  drag(move).end();
  await handler.done;
  expect(added).toEqual([1, 9]);
  expect(macro.ranTools).toHaveLength(2);
  expect(stack).toHaveLength(2);
  expect(warnings).toHaveBeenCalledWith(expect.stringContaining("no longer at the head"), macro);
});
