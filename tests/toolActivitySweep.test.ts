import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import {
  flushPathNotifications,
  notifyPathChange,
} from "../scripts/path-controller/controller/pathwatch";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import {
  activityOn,
  clearToolRoute,
  onPathNotify,
  onToolEvent,
  openTools,
  pendingCanRun,
  setActivityTracking,
  setToolRoute,
  settleState,
  whenSettled,
  type ToolEnding,
  type ToolEvent,
} from "../scripts/path-controller/toolsys/activity";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolHandler, type ToolHandlerClass } from "../scripts/path-controller/toolsys/toolhandler";
import { ToolOp, type CanRunResult, type ToolDef } from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";

// Every way a tool can be started, crossed with every way it can end: each start has exactly
// one end, with the right ending, and nothing is left open, counted or routed afterwards. Each
// case is also run with tracking off, and the library must do the same both ways

type Phase = "canRun" | "undoPre" | "exec" | "undo" | "modalStart";

/** Each phase the sweep's ops saw called, in order, as `Class:phase`. */
let calls: string[] = [];
/** The paths a notify listener heard since the case's call, where one is listening. */
let heard: (string | undefined)[] = [];

/** How the sweep's ops behave in the case being run. */
const behave: {
  canRun: () => CanRunResult | Promise<CanRunResult>;
  fail?: Phase;
  modalRejects?: boolean;
  handler?: () => unknown;
} = { canRun: () => true };

function failAt(who: string, phase: Phase) {
  calls.push(`${who}:${phase}`);
  if (behave.fail === phase) {
    throw new Error(`${phase} failed`);
  }
}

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

class SweepOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return { toolpath: "sweep.op", uiname: "Sweep", inputs: {}, outputs: {} };
  }
  static override canRun() {
    failAt(this.name, "canRun");
    return behave.canRun();
  }
  undoPre() {
    failAt(this.constructor.name, "undoPre");
  }
  undo() {
    failAt(this.constructor.name, "undo");
  }
  override execPre() {
    calls.push(`${this.constructor.name}:execPre`);
  }
  exec() {
    failAt(this.constructor.name, "exec");
    // a tool that writes the model notifies its path
    notifyPathChange("model.x");
    calls.push(`${this.constructor.name}:notified`);
  }
  override execPost() {
    calls.push(`${this.constructor.name}:execPost`);
  }
}

/** A modal op that ends only when the test calls `modalEnd`. */
class SweepModal extends SweepOp {
  started = false;
  private _end?: () => void;
  constructor() {
    super();
    this.is_modal = true;
  }
  static tooldef() {
    return { toolpath: "sweep.modal", uiname: "Sweep", is_modal: true, inputs: {}, outputs: {} };
  }
  override modalStart(): Promise<unknown> {
    failAt(this.constructor.name, "modalStart");
    this.started = true;
    if (behave.modalRejects) {
      return Promise.reject(new Error("modalStart rejected"));
    }
    return new Promise((accept) => (this._end = () => accept(undefined)));
  }
  override modalEnd(wasCancelled?: boolean) {
    calls.push(`${this.constructor.name}:modalEnd(${!!wasCancelled})`);
    if (wasCancelled && this._on_cancel) {
      const onCancel = this._on_cancel;
      this._on_cancel = undefined;
      onCancel(this);
    }
    this._end?.();
  }
}

/** A modal op with the library's own `modalStart`, whose keydown handler returns `behave.handler`. */
class SweepCapture extends SweepOp {
  constructor() {
    super();
    this.is_modal = true;
  }
  static tooldef() {
    return {
      toolpath: "sweep.capture",
      uiname  : "Sweep",
      is_modal: true,
      inputs  : {},
      outputs : {},
    };
  }
  on_keydown() {
    calls.push("SweepCapture:on_keydown");
    return behave.handler?.();
  }
}

/** An op with a gesture that ends only when the test ends it. */
class SweepGesture extends SweepOp {
  static override tooldef(): ToolDef {
    return {
      toolpath: "sweep.gesture",
      uiname  : "Sweep",
      modal   : SweepHandler as ToolHandlerClass,
      inputs  : {},
      outputs : {},
    };
  }
}

class SweepHandler extends ToolHandler<SweepGesture> {
  override start(...args: Parameters<ToolHandler<SweepGesture>["start"]>) {
    failAt("SweepGesture", "modalStart");
    if (behave.modalRejects) {
      return Promise.reject(new Error("modalStart rejected"));
    }
    return super.start(...args);
  }
}

for (const cls of [SweepOp, SweepModal, SweepCapture, SweepGesture]) {
  if (!ToolOp.isRegistered(cls as never)) {
    ToolOp.register(cls as never);
  }
}

type Entry =
  "exec" | "fold" | "execOrRedo" | "undo" | "redo" | "rerun" | "modal" | "macro" | "modal child";

type Outcome =
  | "runs"
  | "refuses false"
  | "refuses a string"
  | "refuses through a promise"
  | "canRun rejects"
  | "canRun throws"
  | "undoPre throws"
  | "exec throws"
  | "undo throws"
  | "modalStart throws"
  | "modalStart rejects"
  | "cancelled";

/** How the case's outer tool ends, and its child's when it has one. */
type Expect = { top: ToolEnding; child?: ToolEnding };

const DIRECT: Partial<Record<Outcome, Expect>> = {
  "runs"                     : { top: "ran" },
  "refuses false"            : { top: "refused" },
  "refuses a string"         : { top: "refused" },
  "refuses through a promise": { top: "refused" },
  "canRun rejects"           : { top: "threw" },
  "canRun throws"            : { top: "threw" },
  "undoPre throws"           : { top: "threw" },
  "exec throws"              : { top: "threw" },
};

const REFUSALS: Partial<Record<Outcome, Expect>> = {
  "refuses false"            : { top: "refused" },
  "refuses a string"         : { top: "refused" },
  "refuses through a promise": { top: "refused" },
  "canRun rejects"           : { top: "threw" },
  "canRun throws"            : { top: "threw" },
};

/** The table: a missing cell is a case that cannot happen, such as a refused undo. */
const TABLE: Record<Entry, Partial<Record<Outcome, Expect>>> = {
  "exec"       : DIRECT,
  "fold"       : DIRECT,
  "execOrRedo" : DIRECT,
  // history calls never ask canRun
  "undo"       : { "runs": { top: "ran" }, "undo throws": { top: "threw" } },
  "redo": {
    "runs"          : { top: "ran" },
    "undoPre throws": { top: "threw" },
    "exec throws"   : { top: "threw" },
  },
  "rerun": {
    "runs"          : { top: "ran" },
    "undo throws"   : { top: "threw" },
    "undoPre throws": { top: "threw" },
    "exec throws"   : { top: "threw" },
  },
  "modal": {
    ...REFUSALS,
    "runs"              : { top: "ran" },
    "undoPre throws"    : { top: "threw" },
    "modalStart throws" : { top: "threw" },
    "modalStart rejects": { top: "threw" },
    "cancelled"         : { top: "cancelled" },
  },
  "macro": {
    ...REFUSALS,
    "runs"          : { top: "ran", child: "ran" },
    "undoPre throws": { top: "threw", child: "threw" },
    "exec throws"   : { top: "threw", child: "threw" },
  },
  "modal child": {
    ...REFUSALS,
    "runs"              : { top: "ran", child: "ran" },
    "undoPre throws"    : { top: "threw", child: "threw" },
    "modalStart throws" : { top: "threw", child: "threw" },
    "modalStart rejects": { top: "threw", child: "threw" },
    // a cancelled child ends the macro, which is not cancelled itself
    "cancelled"         : { top: "ran", child: "cancelled" },
  },
};

let ctx: Ctx;
let events: ToolEvent[] = [];
let stopListening = () => {};

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

/** A fresh context, toolstack and ops' behaviour, with tracking on. */
function fresh() {
  behave.canRun = () => true;
  behave.fail = undefined;
  behave.modalRejects = false;
  behave.handler = undefined;
  calls = [];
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
  setActivityTracking(true);
  events = [];
}

beforeEach(() => {
  fresh();
  stopListening = onToolEvent((e) => events.push(e));
});

afterEach(() => {
  stopListening();
  setActivityTracking(false);
});

/** Sets up the outcome's failure, where it is set before the call rather than at the end. */
function arrange(outcome: Outcome) {
  switch (outcome) {
    case "refuses false":
      behave.canRun = () => false;
      break;
    case "refuses a string":
      behave.canRun = () => "nothing to sweep" as unknown as CanRunResult;
      break;
    case "refuses through a promise":
      behave.canRun = () => Promise.resolve(false);
      break;
    case "canRun rejects":
      behave.canRun = () => Promise.reject(new Error("canRun rejected"));
      break;
    case "canRun throws":
      behave.fail = "canRun";
      break;
    case "undoPre throws":
      behave.fail = "undoPre";
      break;
    case "exec throws":
      behave.fail = "exec";
      break;
    case "undo throws":
      behave.fail = "undo";
      break;
    case "modalStart throws":
      behave.fail = "modalStart";
      break;
    case "modalStart rejects":
      behave.modalRejects = true;
      break;
  }
}

/** What the library did in a case, which must not depend on tracking. */
interface Observed {
  /** What the call resolved with, or what it rejected with. */
  outcome: string;
  /** The undo stack's entries and cursor, and the toolstack's lock and modal flag. */
  stack: { entries: string[]; cur: number; locked: boolean; modalRunning: boolean };
  calls: string[];
  unhandled: string[];
}

/** Names a value the sweep's ops could leave on the stack or resolve with. */
function label(value: unknown, op: SweepOp, modal: SweepModal): string {
  if (value === op) return "op";
  if (value === modal) return "modal";
  if (value instanceof SweepGesture) return "gesture";
  if (value instanceof ToolMacro) {
    return `macro(${value.tools.map((tool) => label(tool, op, modal)).join(", ")})`;
  }
  return value !== null && typeof value === "object" ? value.constructor.name : String(value);
}

/** Waits a bounded number of microtasks for `ready`. */
async function until(ready: () => boolean) {
  for (let i = 0; i < 200 && !ready(); i++) {
    await Promise.resolve();
  }
}

/**
 * Runs `fn`, holding back the unhandled rejections it leaves, and returns them.
 */
async function catchingUnhandled(fn: () => Promise<unknown>): Promise<unknown[]> {
  const caught: unknown[] = [];
  const others = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", (reason) => caught.push(reason));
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

/** Runs one case, returning the events it sent and what the library did. */
async function runCase(
  entry: Entry,
  outcome: Outcome
): Promise<{ sent: ToolEvent[]; observed: Omit<Observed, "unhandled"> }> {
  const c = ctx as unknown as ContextLike;
  const stack = ctx.toolstack;
  const op = new SweepOp();
  const modal = new SweepModal();
  const gesture = new SweepGesture();

  // history calls need a stack to move over, built before the failure is set
  if (entry === "undo" || entry === "rerun") {
    await stack.execTool(c, op);
  } else if (entry === "redo") {
    await stack.execTool(c, op);
    await stack.undo();
  }
  events = [];
  calls = [];
  heard = [];
  arrange(outcome);

  const call: Record<Entry, () => Promise<unknown>> = {
    "exec"       : () => stack.execTool(c, op),
    "fold"       : () => stack.foldOrExec(c, op),
    "execOrRedo" : () => stack.execOrRedo(c, op),
    "undo"       : () => stack.undo(),
    "redo"       : () => stack.redo(),
    "rerun"      : () => stack.rerun(op),
    "modal"      : () => stack.execTool(c, modal),
    "macro"      : () => stack.execTool(c, new ToolMacro().add(op)),
    "modal child": () => stack.execTool(c, new ToolMacro().add(gesture)),
  };

  // started under a route, as a menu row would, to see it carried and then cleared
  setToolRoute("menu", "sweep");
  let run: Promise<unknown>;
  try {
    run = call[entry]();
  } finally {
    clearToolRoute();
  }
  const result = await run.then(
    (value) => `resolved ${label(value, op, modal)}`,
    (error: unknown) => `rejected ${String(error)}`
  );

  if (entry === "modal child" && (outcome === "runs" || outcome === "cancelled")) {
    stack.gestureOf(gesture)!.end(outcome === "cancelled");
  } else if (entry === "modal") {
    await until(() => modal.started || (activityOn && openTools().length === 0));
    if (outcome === "runs" || outcome === "cancelled") {
      modal.modalEnd(outcome === "cancelled");
    }
  }
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (activityOn) {
    await whenSettled(200);
  }
  const entries = Array.from({ length: stack.length }, (_, i) => label(stack[i], op, modal));
  const observed = {
    outcome: result,
    stack  : { entries, cur: stack.cur, locked: stack.locked, modalRunning: stack.modal_running },
    calls  : [...calls],
  };
  return { sent: events, observed };
}

const CASES = Object.entries(TABLE).flatMap(([entry, row]) =>
  Object.entries(row).map(([outcome, expected]) => ({
    entry  : entry as Entry,
    outcome: outcome as Outcome,
    expected,
  }))
);

describe("each start has exactly one end", () => {
  test.each(CASES)("$entry, $outcome", async ({ entry, outcome, expected }) => {
    let sent: ToolEvent[] = [];
    const unhandled = await catchingUnhandled(
      async () => ({ sent } = await runCase(entry, outcome))
    );
    expect(unhandled).toEqual([]);

    const top = sent.find((e) => e.phase === "start" && e.parent === undefined)!;
    const ids = [...new Set(sent.map((e) => e.id))];
    const ends = (id: number) => sent.filter((e) => e.id === id && e.phase === "end");
    for (const id of ids) {
      expect(sent.filter((e) => e.id === id && e.phase === "start")).toHaveLength(1);
      expect(ends(id)).toHaveLength(1);
    }

    const children = sent.filter((e) => e.phase === "start" && e.parent === top.id);
    expect(children).toHaveLength(expected.child ? 1 : 0);
    if (expected.child) {
      expect(ends(children[0].id)[0].ended).toBe(expected.child);
      // a tool inside a macro carries the route that started the macro
      expect(children[0].route).toEqual(top.route);
    }
    expect(top.route).toEqual({ kind: "menu", detail: "sweep" });

    expect(ends(top.id)[0].ended).toBe(expected.top);
    expect(openTools()).toEqual([]);
    expect(pendingCanRun()).toBe(0);
    expect(settleState()).toMatchObject({ settled: true, canRun: 0, locks: 0 });
    expect((await whenSettled(200)).settled).toBe(true);

    // the route went with the call that set it
    behave.fail = undefined;
    behave.canRun = () => true;
    await ctx.toolstack.execTool(ctx as unknown as ContextLike, new SweepOp());
    expect(events.at(-1)!.route).toEqual({ kind: "code" });
  });
});

describe("tracking changes nothing the library does", () => {
  test.each(CASES)("$entry, $outcome", async ({ entry, outcome }) => {
    const observe = async () => {
      let observed!: Omit<Observed, "unhandled">;
      const unhandled = await catchingUnhandled(
        async () => ({ observed } = await runCase(entry, outcome))
      );
      return { ...observed, unhandled: unhandled.map(String) };
    };
    // tracked, with a notify listener as a recorder adds one
    const stop = onPathNotify((path) => heard.push(path));
    let tracked: Awaited<ReturnType<typeof observe>>;
    let trackedHeard: (string | undefined)[];
    try {
      tracked = await observe();
      trackedHeard = [...heard];
    } finally {
      stop();
      flushPathNotifications();
    }
    fresh();
    setActivityTracking(false);
    const untracked = await observe();
    flushPathNotifications();
    expect(untracked).toEqual(tracked);
    // the listener heard each notification the case gave, and only those
    expect(trackedHeard.filter((path) => path === "model.x").length).toBe(
      tracked.calls.filter((c) => c === "SweepOp:notified").length
    );
    // a case that changes nothing would compare equal however the copies drifted
    expect(tracked.calls.length).toBeGreaterThan(0);
  });
});

describe("a modal handler's promise does the same both ways", () => {
  const HANDLERS: Record<string, () => unknown> = {
    "resolves": () => Promise.resolve(),
    "rejects" : () => Promise.reject(new Error("handler rejected")),
  };
  test.each(Object.keys(HANDLERS))("a handler that %s", async (name) => {
    const observe = async () => {
      behave.handler = HANDLERS[name];
      const capture = new SweepCapture();
      const c = ctx as unknown as ContextLike;
      const unhandled = await catchingUnhandled(async () => {
        await ctx.toolstack.execTool(c, capture);
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        capture.modalEnd(false);
      });
      return { calls: [...calls], unhandled: unhandled.map(String) };
    };
    const tracked = await observe();
    expect(settleState()).toMatchObject({ handlers: 0 });
    fresh();
    setActivityTracking(false);
    const untracked = await observe();
    expect(tracked).toEqual(untracked);
    expect(tracked.calls).toContain("SweepCapture:on_keydown");
  });
});
