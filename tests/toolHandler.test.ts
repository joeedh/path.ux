import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
} from "../scripts/path-controller/util/simple_events";
import { IntProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolOp, UndoFlags, type ToolExecPhase } from "../scripts/path-controller/toolsys/toolop";
import {
  ToolHandler,
  type GestureStart,
  type ToolHandlerClass,
} from "../scripts/path-controller/toolsys/toolhandler";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { TempGeometry } from "../scripts/util/temp_geometry";
import "../scripts/pathux";

// A gesture run by a ToolHandler: how it starts, re-runs its op and ends, on a free toolstack and
// on one whose lock is held

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

let errors: ReturnType<typeof vi.spyOn>;
let warnings: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/** The document: one number, and a log of what ran on it. */
const model = { value: 0, log: [] as string[], thrown: [] as string[] };

/** Records the hooks. */
class HookStack extends ToolStack {
  hooks: string[] = [];

  override onGestureStart() {
    this.hooks.push("start");
  }

  override onGestureEnd(_op: unknown, _handler: unknown, cancelled: boolean) {
    this.hooks.push(cancelled ? "cancelled" : "ended");
  }
}

let stack: HookStack;
let ctx: ContextLike;

beforeEach(() => {
  model.value = 0;
  model.log.length = model.thrown.length = 0;
  const base = { state: {}, api: {}, screen: document.body };
  ctx = base as unknown as ContextLike;
  stack = new HookStack(ctx);
  (base as unknown as { toolstack: ToolStack }).toolstack = stack;
});

/** Adds `amount` to the number the op began with. */
class AddOp extends ToolOp<{ amount: IntProperty }, {}> {
  before = 0;

  static tooldef() {
    return {
      toolpath: "test_handler.add",
      uiname  : "Add",
      modal   : AddHandler as ToolHandlerClass,
      inputs  : { amount: new IntProperty(0) },
      outputs : {},
    };
  }

  override undoPre() {
    this.before = model.value;
  }

  override undo() {
    model.log.push("undo");
    model.value = this.before;
  }

  override onExecError(_ctx: ContextLike, _error: unknown, phase: ToolExecPhase) {
    model.thrown.push(phase);
  }

  override exec(): void | Promise<void> {
    model.log.push("exec");
    model.value = this.before + this.inputs.amount.getValue();
  }
}

class AddHandler extends ToolHandler<AddOp> {
  /** Sets the amount and applies it, as a pointer move would. */
  move(amount: number) {
    this.inputs.amount.setValue(amount);
    this.apply();
  }
}

/** Starts `op` and returns its handler. */
async function begin<Op extends AddOp>(op: Op, handler = new AddHandler()) {
  await stack.execTool(ctx, op, undefined, { handler });
  return handler;
}

/** A promise and what settles it. */
function gate() {
  let open!: () => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { promise, open, fail };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A headless step that sets the number. */
class SetOp extends ToolOp<{ to: IntProperty }, {}> {
  before = 0;

  constructor(to = 0) {
    super();
    this.inputs.to.setValue(to);
  }

  static tooldef() {
    return {
      toolpath: "test_handler.set",
      uiname  : "Set",
      inputs  : { to: new IntProperty(0) },
      outputs : {},
    };
  }

  override undoPre() {
    this.before = model.value;
  }
  override undo() {
    model.value = this.before;
  }
  override exec(): void | Promise<void> {
    model.value = this.inputs.to.getValue();
  }
}

/** Holds the lock until its gate opens. */
class HoldLockOp extends ToolOp<{}, {}> {
  gate = gate();
  static tooldef() {
    return {
      toolpath: "test_handler.hold_lock",
      uiname  : "Hold",
      undoflag: UndoFlags.NO_UNDO,
      inputs  : {},
      outputs : {},
    };
  }
  override exec() {
    return this.gate.promise;
  }
}

async function holdLock() {
  const op = new HoldLockOp();
  const done = stack.execTool(ctx, op);
  await settled();
  expect(stack.locked).toBe(true);
  return {
    release: async () => {
      op.gate.open();
      await done;
      await stack.idle();
      await settled();
    },
  };
}

describe("a gesture on a free toolstack", () => {
  test("re-runs its op from the start data, at once, and leaves one entry", async () => {
    model.value = 10;
    const op = new AddOp();
    const handler = await begin(op);
    expect(stack.length).toBe(1);
    expect(stack.gestureOf(op)).toBe(handler);
    expect(stack.activeHandler).toBe(handler);

    const { revision } = stack;
    handler.move(1);
    expect(model.value).toBe(11);
    handler.move(5);
    expect(model.value).toBe(15);
    expect(stack.revision).toBe(revision);

    handler.end();
    expect(handler.running).toBe(false);
    expect(handler.ctx).toBeUndefined();
    expect(stack.gestureOf(op)).toBeUndefined();
    expect(stack.activeHandler).toBeUndefined();
    expect(stack.revision).toBeGreaterThan(revision);
    expect(await handler.done).toEqual({ cancelled: false });
    expect(stack.length).toBe(1);
    expect(stack.hooks).toEqual(["start", "ended"]);

    await stack.undo();
    expect(model.value).toBe(10);
    await stack.redo();
    expect(model.value).toBe(15);
  });

  test("a cancel undoes the op and puts the redo entries back", async () => {
    await stack.execTool(ctx, new SetOp(3));
    const undone = new SetOp(7);
    await stack.execTool(ctx, undone);
    await stack.undo();

    const handler = await begin(new AddOp());
    handler.move(4);
    expect(model.value).toBe(7);
    handler.end(true);
    expect(await handler.done).toEqual({ cancelled: true });

    expect(model.value).toBe(3);
    expect(stack.cur).toBe(0);
    expect(stack[1]).toBe(undone);
    expect(stack.hooks).toEqual(["start", "cancelled"]);
  });

  test("a second end does nothing", async () => {
    const handler = await begin(new AddOp());
    handler.move(4);
    handler.end();
    handler.end(true);
    await stack.idle();
    expect(model.value).toBe(4);
    expect(handler.cancelled).toBe(false);
    expect(stack.hooks).toEqual(["start", "ended"]);
  });

  test("one that never applies leaves no entry, and the redo entries come back", async () => {
    const undone = new SetOp(7);
    await stack.execTool(ctx, undone);
    await stack.undo();

    const handler = await begin(new AddOp());
    expect(stack[0]).not.toBe(undone);
    handler.end();
    await handler.done;
    expect(stack.cur).toBe(-1);
    expect(stack[0]).toBe(undone);
    expect(model.log).toEqual([]);
  });

  test("a cancelled one does not save its inputs as defaults", async () => {
    const save = vi.spyOn(ToolOp.prototype, "saveDefaultInputs");
    const cancelled = await begin(new AddOp());
    cancelled.move(4);
    cancelled.end(true);
    await cancelled.done;
    expect(save).not.toHaveBeenCalled();

    const kept = await begin(new AddOp());
    kept.move(4);
    kept.end();
    expect(save).toHaveBeenCalledTimes(1);
  });

  test("with another op at the head, a cancel only warns and a re-run is skipped", async () => {
    const handler = await begin(new AddOp());
    handler.move(4);
    await stack.execTool(ctx, new SetOp(20));

    handler.move(5);
    expect(model.value).toBe(20);
    handler.end(true);
    await handler.done;
    expect(model.value).toBe(20);
    expect(stack.length).toBe(2);
    const said = warnings.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(said.filter((text: string) => /at the head of the stack/.test(text))).toHaveLength(2);
  });

  test("a gesture inside a gesture is the active one until it ends", async () => {
    const outer = await begin(new AddOp());
    outer.move(1);
    const inner = await begin(new AddOp());
    expect(stack.activeHandler).toBe(inner);
    inner.end();
    await inner.done;
    expect(stack.activeHandler).toBe(outer);
    outer.end();
    expect(stack.activeHandler).toBeUndefined();
  });
});

describe("an op with its own reexec", () => {
  /** Adds to the number as it is, so a re-run undoes first. */
  class BumpOp extends AddOp {
    ran = false;
    static override tooldef() {
      return { ...super.tooldef(), toolpath: "test_handler.bump" };
    }
    override exec() {
      model.value += this.inputs.amount.getValue();
      this.ran = true;
    }
    override reexec() {
      if (this.ran) {
        this.undo();
      }
      this.exec();
    }
  }

  test("one that undoes first leaves what a single exec would", async () => {
    model.value = 10;
    const handler = await begin(new BumpOp());
    handler.move(1);
    handler.move(2);
    handler.move(3);
    expect(model.value).toBe(13);
    handler.end();
    await handler.done;
    await stack.undo();
    expect(model.value).toBe(10);
  });

  /** Answers later, when the gate of that run opens. */
  class LaterOp extends AddOp {
    gates: ReturnType<typeof gate>[] = [];
    static override tooldef() {
      return { ...super.tooldef(), toolpath: "test_handler.later" };
    }
    override async exec() {
      const opened = gate();
      this.gates.push(opened);
      const amount = this.inputs.amount.getValue();
      await opened.promise;
      model.value = this.before + amount;
    }
  }

  test("a later answer holds the lock, and the moves meanwhile make one more run", async () => {
    const op = new LaterOp();
    const handler = await begin(op);
    handler.move(1);
    expect(stack.locked).toBe(true);
    handler.move(2);
    handler.move(3);
    expect(op.gates).toHaveLength(1);

    op.gates[0].open();
    await settled();
    expect(model.value).toBe(1);
    expect(op.gates).toHaveLength(2);
    op.gates[1].open();
    await settled();
    expect(model.value).toBe(3);
    expect(stack.locked).toBe(false);
    handler.end();
    await handler.done;
  });

  test("an end during a pending run waits for it, and keeps the last move", async () => {
    const op = new LaterOp();
    const handler = await begin(op);
    handler.move(1);
    handler.move(2);
    handler.end();
    expect(modalstack).toHaveLength(0);
    expect(handler.running).toBe(true);
    expect(stack.gestureOf(op)).toBe(handler);

    op.gates[0].open();
    await settled();
    op.gates[1].open();
    expect(await handler.done).toEqual({ cancelled: false });
    expect(model.value).toBe(2);
    expect(stack.length).toBe(1);
  });

  test("a cancel during a pending run undoes after it", async () => {
    const op = new LaterOp();
    const handler = await begin(op);
    handler.move(1);
    handler.move(2);
    handler.end(true);

    op.gates[0].open();
    expect(await handler.done).toEqual({ cancelled: true });
    expect(op.gates).toHaveLength(1);
    expect(model.value).toBe(0);
    expect(stack.length).toBe(0);
  });

  test("a pending run that fails after an end still cancels", async () => {
    const op = new LaterOp();
    const handler = await begin(op);
    handler.move(1);
    handler.end();
    op.gates[0].fail(new Error("late"));
    expect(await handler.done).toMatchObject({ cancelled: true, error: { message: "late" } });
    expect(stack.length).toBe(0);
    expect(model.thrown).toEqual(["reexec"]);
    expect(stack.hooks).toEqual(["start", "cancelled"]);
  });

  test("a hand-over during a pending run starts the next after the undo", async () => {
    const op = new LaterOp();
    const handler = await begin(op);
    handler.move(1);

    const next = new AddOp();
    const taker = new AddHandler();
    const pointers = [{ pointerId: 1, pointerType: "touch", x: 0, y: 0 }];
    const handed = stack.handOver(ctx, handler, next, taker, pointers);
    await settled();
    expect(taker.running).toBe(false);

    op.gates[0].open();
    expect(await handed).toBe(true);
    expect(model.log).toEqual(["undo"]);
    expect(taker.running).toBe(true);
    expect(taker.ownPointer).toEqual({ id: 1, type: "touch" });
    expect([...stack]).toEqual([next]);
    taker.end(true);
    await taker.done;
  });

  test("an apply from start is awaited by execTool", async () => {
    class StartHandler extends AddHandler {
      override start(ctx: ContextLike, how?: GestureStart) {
        super.start(ctx, how);
        this.move(1);
        this.move(2);
      }
    }
    const op = new LaterOp();
    const started = stack.execTool(ctx, op, undefined, { handler: new StartHandler() });
    await settled();
    op.gates[0].open();
    await settled();
    op.gates[1].open();
    await started;
    expect(model.value).toBe(2);
    stack.gestureOf(op)!.end();
  });
});

describe("a gesture while the lock is held", () => {
  test("an apply waits for its turn, and an end keeps it", async () => {
    const handler = await begin(new AddOp());
    const lock = await holdLock();
    handler.move(1);
    handler.move(2);
    expect(model.value).toBe(0);
    handler.end();
    expect(handler.running).toBe(true);

    await lock.release();
    expect(await handler.done).toEqual({ cancelled: false });
    expect(model.log).toEqual(["exec"]);
    expect(model.value).toBe(2);
    expect(stack.length).toBe(1);
  });

  test("a cancel drops an apply that waits", async () => {
    const handler = await begin(new AddOp());
    handler.move(1);
    const lock = await holdLock();
    handler.move(2);
    handler.end(true);

    await lock.release();
    expect(await handler.done).toEqual({ cancelled: true });
    expect(model.log).toEqual(["exec", "undo"]);
    expect(model.value).toBe(0);
    expect(stack.length).toBe(0);
  });

  test("a waiter that has the next turn is not overtaken", async () => {
    const handler = await begin(new AddOp());
    handler.move(1);
    const later = stack.execTool(ctx, new SetOp(9));
    // the lock is free, and the step above has its turn
    expect(stack.locked).toBe(false);
    handler.move(2);
    expect(model.value).toBe(1);
    await later;
    await stack.idle();
    expect(model.value).toBe(9);
    handler.end(true);
    await handler.done;
  });
});

describe("what throws", () => {
  class FaultyOp extends AddOp {
    static override tooldef() {
      return { ...super.tooldef(), toolpath: "test_handler.faulty" };
    }
    override exec() {
      if (this.inputs.amount.getValue() < 0) {
        throw new Error("negative");
      }
      void super.exec();
    }
  }

  test("a re-run cancels the gesture and is reported", async () => {
    const handler = await begin(new FaultyOp());
    handler.move(4);
    handler.move(-1);
    expect(await handler.done).toMatchObject({ cancelled: true, error: { message: "negative" } });
    expect(modalstack).toHaveLength(0);
    expect(model.value).toBe(0);
    expect(stack.length).toBe(0);
    expect(model.thrown).toEqual(["reexec"]);
    expect(errors).toHaveBeenCalled();
    expect(stack.locked).toBe(false);
  });

  test("a due re-run cancels an ending gesture", async () => {
    const handler = await begin(new FaultyOp());
    handler.move(4);
    const lock = await holdLock();
    handler.move(-1);
    handler.end();
    await lock.release();
    expect(await handler.done).toMatchObject({ cancelled: true, error: { message: "negative" } });
    expect(model.value).toBe(0);
    expect(stack.length).toBe(0);
  });

  test("an apply in start rejects execTool and rolls the push back", async () => {
    class BadStart extends AddHandler {
      override start(ctx: ContextLike, how?: GestureStart) {
        super.start(ctx, how);
        this.move(-1);
      }
    }
    const undone = new SetOp(7);
    await stack.execTool(ctx, undone);
    await stack.undo();

    const handler = new BadStart();
    const started = stack.execTool(ctx, new FaultyOp(), undefined, { handler });
    await expect(started).rejects.toThrow("negative");
    expect(await handler.done).toMatchObject({ cancelled: true, error: { message: "negative" } });
    expect(modalstack).toHaveLength(0);
    expect(handler.running).toBe(false);
    expect(stack[0]).toBe(undone);
    expect(stack.cur).toBe(-1);
    expect(stack.hooks).toEqual(["start", "cancelled"]);
    expect(model.thrown).toEqual(["modalStart"]);
    expect(stack.activeHandler).toBeUndefined();
  });
});

describe("finish", () => {
  class FinishOp extends AddOp {
    onFinish: (cancelled: boolean) => void | Promise<void> = () => {};
    static override tooldef() {
      return { ...super.tooldef(), toolpath: "test_handler.finish" };
    }
    override finish(_ctx: ContextLike, cancelled: boolean) {
      model.log.push(`finish ${cancelled}`);
      return this.onFinish(cancelled);
    }
  }

  test("runs after the last apply, and before the undo of a cancel", async () => {
    const kept = await begin(new FinishOp());
    kept.move(1);
    kept.end();
    await kept.done;
    const dropped = await begin(new FinishOp());
    dropped.move(1);
    dropped.end(true);
    await dropped.done;
    expect(model.log).toEqual(["exec", "finish false", "exec", "finish true", "undo"]);
  });

  test("one that writes an input does so while the gesture still runs", async () => {
    const op = new FinishOp();
    const handler = await begin(op);
    let during: unknown;
    op.onFinish = () => {
      op.inputs.amount.setValue(12);
      during = stack.gestureOf(op);
    };
    handler.move(1);
    handler.end();
    expect(during).toBe(handler);
    expect(op.inputs.amount.getValue()).toBe(12);
    expect(model.log).toEqual(["exec", "finish false"]);
  });

  test("one that answers later holds the lock until it has", async () => {
    const op = new FinishOp();
    const handler = await begin(op);
    const opened = gate();
    op.onFinish = () => opened.promise;
    handler.move(1);
    handler.end();
    expect(stack.locked).toBe(true);
    expect(handler.running).toBe(true);
    opened.open();
    expect(await handler.done).toEqual({ cancelled: false });
    expect(stack.locked).toBe(false);
  });

  test("one that throws cancels the gesture, and a cancel's still undoes", async () => {
    for (const cancel of [false, true]) {
      model.log.length = model.thrown.length = 0;
      const op = new FinishOp();
      const handler = await begin(op);
      op.onFinish = (cancelled) => {
        if (cancelled === cancel) {
          throw new Error("finish");
        }
      };
      handler.move(1);
      handler.end(cancel);
      expect(await handler.done).toMatchObject({ cancelled: true, error: { message: "finish" } });
      expect(model.value).toBe(0);
      expect(stack.length).toBe(0);
      expect(model.thrown).toEqual(["finish"]);
      expect(model.log.at(-1)).toBe("undo");
    }
  });
});

describe("an async re-run that start asks for and does not wait for", () => {
  /** Adds nothing until its gate opens. */
  class GateOp extends AddOp {
    gates = [gate(), gate()];
    runs = 0;
    override async exec() {
      await this.gates[this.runs++].promise;
      await super.exec();
    }
  }
  const slowStart = gate();

  /** Applies as it starts, and then waits for something else. */
  class SlowHandler extends AddHandler {
    override async start(ctx: ContextLike, how?: GestureStart) {
      await super.start(ctx, how);
      this.move(3);
      this.move(4);
      await slowStart.promise;
      await settled();
    }
  }

  test("rejects execTool if it fails while start still waits", async () => {
    const op = new GateOp();
    const started = stack.execTool(ctx, op, undefined, { handler: new SlowHandler() });
    void started.catch(() => {});
    await settled();
    op.gates[0].fail(new Error("the re-run failed"));
    await settled();
    slowStart.open();
    await expect(started).rejects.toThrow("the re-run failed");
    expect(stack.length).toBe(0);
    expect(stack.activeHandler).toBeUndefined();
  });

  test("is followed by the one asked for meanwhile, and later ones still run", async () => {
    const op = new GateOp();
    op.gates.push(gate());
    const handler = new SlowHandler();
    const started = stack.execTool(ctx, op, undefined, { handler });
    for (const each of op.gates) {
      each.open();
    }
    slowStart.open();
    await started;
    expect(op.runs).toBe(2);
    expect(model.value).toBe(4);

    handler.move(9);
    await settled();
    expect(op.runs).toBe(3);
    expect(model.value).toBe(9);
    handler.end();
    await handler.done;
  });
});

describe("how a gesture starts", () => {
  test("a start that declines leaves nothing, and execTool resolves", async () => {
    class DecliningHandler extends AddHandler {
      override start() {
        this.end(true);
      }
    }
    const undone = new SetOp(7);
    await stack.execTool(ctx, undone);
    await stack.undo();

    const op = new AddOp();
    const handler = new DecliningHandler();
    await stack.execTool(ctx, op, undefined, { handler });
    expect(await handler.done).toEqual({ cancelled: true });
    expect(stack[0]).toBe(undone);
    expect(stack.cur).toBe(-1);
    expect(stack.gestureOf(op)).toBeUndefined();
    expect(stack.hooks).toEqual(["start", "cancelled"]);
    expect(model.thrown).toEqual([]);
  });

  test("one that ends inside start commits what it applied", async () => {
    class ClickHandler extends AddHandler {
      override start(ctx: ContextLike, how?: GestureStart) {
        super.start(ctx, how);
        this.move(6);
        this.end();
      }
    }
    const handler = await begin(new AddOp(), new ClickHandler());
    expect(await handler.done).toEqual({ cancelled: false });
    expect(model.value).toBe(6);
    expect(stack.length).toBe(1);
  });

  test("with no handler given, one of the op's class is made", async () => {
    const op = new AddOp();
    await stack.execTool(ctx, op);
    const handler = stack.gestureOf(op)!;
    expect(handler).toBeInstanceOf(AddHandler);
    expect(handler.op).toBe(op);
    handler.end(true);
  });

  test("modal: false runs the op once from its inputs", async () => {
    const op = new AddOp();
    op.inputs.amount.setValue(4);
    await stack.execTool(ctx, op, undefined, { modal: false });
    expect(model.value).toBe(4);
    expect(stack.hooks).toEqual([]);
    expect(modalstack).toHaveLength(0);
  });

  test("a handler for an op that runs no gesture is an error, before the push", async () => {
    const started = stack.execTool(ctx, new SetOp(1), undefined, { handler: new AddHandler() });
    await expect(started).rejects.toThrow(/takes no handler/);
    expect(stack.length).toBe(0);
  });

  test("a NO_UNDO gesture ends at once while its commit waits for the lock", async () => {
    class PreviewOp extends ToolOp<{}, {}> {
      static tooldef() {
        return {
          toolpath: "test_handler.preview",
          uiname  : "Preview",
          undoflag: UndoFlags.NO_UNDO,
          modal   : ToolHandler as ToolHandlerClass,
          inputs  : {},
          outputs : {},
        };
      }
    }
    const op = new PreviewOp();
    await stack.execTool(ctx, op);
    const handler = stack.gestureOf(op)!;
    const commit = stack.execTool(ctx, new SetOp(3));
    handler.end();
    expect(handler.running).toBe(false);
    expect(stack.hooks).toEqual(["start", "ended"]);
    await commit;
    expect(model.value).toBe(3);
    expect(stack.length).toBe(1);
  });
});

describe("a handler with no op", () => {
  test("starts itself, takes keys, and settles as it ends", async () => {
    const enter = new ToolHandler();
    void enter.start(ctx);
    expect(enter.running).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(enter.running).toBe(false);
    expect(await enter.done).toEqual({ cancelled: false });

    const escape = new ToolHandler();
    void escape.start(ctx);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(await escape.done).toEqual({ cancelled: true });
    expect(modalstack).toHaveLength(0);
  });

  test("has no inputs and nothing to apply", () => {
    const handler = new ToolHandler();
    expect(() => handler.inputs).toThrow(/no op/);
    expect(() => handler.apply()).toThrow(/no op/);
  });

  test("follows the pointer that pressed, and a cancelled one ends it", async () => {
    const moves: number[] = [];
    class DragHandler extends ToolHandler {
      override on_pointermove(e: PointerEvent) {
        moves.push(e.pointerId);
      }
    }
    const elem = document.createElement("div");
    document.body.appendChild(elem);
    elem.setPointerCapture = elem.releasePointerCapture = () => {};
    const handler = new DragHandler();
    void handler.start(ctx, { event: new PointerEvent("pointerdown", { pointerId: 4 }), elem });
    for (const pointerId of [4, 5]) {
      elem.dispatchEvent(new PointerEvent("pointermove", { pointerId }));
    }
    expect(moves).toEqual([4]);
    window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 4 }));
    expect(await handler.done).toEqual({ cancelled: true });
  });

  test("onTick reaches the handlers that hold the input", () => {
    let ticks = 0;
    class TickHandler extends ToolHandler {
      override on_tick() {
        ticks++;
      }
    }
    const handler = new TickHandler();
    ToolHandler.onTick();
    void handler.start(ctx);
    ToolHandler.onTick();
    handler.end();
    ToolHandler.onTick();
    expect(ticks).toBe(1);
  });
});

test("temporary geometry is drawn while a handler runs, and goes as it ends", async () => {
  class DrawHandler extends TempGeometry(ToolHandler) {}
  const screen = Object.assign(document.createElement("div"), { size: [100, 100], ctx });
  document.body.appendChild(screen);
  const handler = new DrawHandler();
  expect(() => handler.getOverdraw()).toThrow(/while the gesture runs/);
  void handler.start({ ...ctx, screen } as unknown as ContextLike);

  const line = handler.makeTempLine([0, 0], [10, 10], "red");
  const overdraw = handler.getOverdraw();
  expect(overdraw.contains(line) || overdraw.shadowRoot!.contains(line)).toBe(true);
  handler.resetTempGeom();
  expect(line.isConnected).toBe(false);

  const again = handler.makeTempLine([0, 0], [10, 10]);
  handler.end();
  expect(again.isConnected).toBe(false);
  expect(overdraw.isConnected).toBe(false);
  expect(handler.tempGeom).toEqual([]);
});
