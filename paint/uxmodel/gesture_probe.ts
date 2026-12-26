import { Enum, ToolPropertyBase, type CanRunResult, type ContextLike } from "path.ux";
import { onToolEvent, setActivityTracking, type ToolEvent } from "path.ux/uxadapter";

import { addGestureListener, type GestureFacts, type GestureReport } from "../core/gesture_report";
import { guardHolds, IDLE, type GuardEnv, type GestureTable } from "../core/gestures";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import { BoxSelectHandler } from "../ops/shape_gestures";
import { StrokeHandler } from "../ops/stroke";
import { PAINT_GESTURES } from "../toolmodes/paint_mode";
import { SHAPE_GESTURES } from "../toolmodes/shape_mode";
import { CANVAS_GESTURES } from "./machines";

// holds each gesture report to the table it names, to the machine state the reports before it
// left its canvas in, and to the pointer events the canvas was sent; the page that loads it puts
// `gestureProbe` on the window

/** A report as the probe kept it, with what was wrong with it. */
export interface ProbeRecord {
  /** The report, less its cause. */
  readonly report: Omit<GestureReport, "cause">;
  /** The index in `inputs` of the input the report was attributed to. */
  readonly input?: number;
  /** How many inputs the probe had heard when the report came. */
  readonly arrival: number;
  /** The command of the row the report names. */
  readonly command?: string;
  readonly problems: readonly string[];
}

/** A pointer or key event sent to a canvas, and the reports that followed it before the next. */
interface Input {
  readonly type: string;
  readonly instance: number | undefined;
  /** The state the canvas's machine was in when the event arrived. */
  readonly state: string;
  /** For a press, whether something else held the app, read here before the canvas heard it. */
  readonly blocked?: boolean;
  /** The pointer of a pointer event. */
  readonly pointerId?: number;
  /** True for an event of a pointer other than the one whose press started the canvas's gesture. */
  readonly foreign?: boolean;
  reports: number;
}

type ToolClass = { canRun(ctx: unknown, toolop?: unknown): CanRunResult | Promise<CanRunResult> };
type ProbeApi = {
  parseToolPath(path: string): ToolClass;
  createTool(ctx: unknown, path: string): unknown;
  getValue(ctx: unknown, path: string): unknown;
  resolvePath(
    ctx: unknown,
    path: string
  ): { value: unknown; prop?: unknown; dpath?: { data: unknown } };
};
type ToolStackLike = { activeHandler: unknown; locked: boolean; lockQueueLength: number };
type ListData = {
  getIter?(api: unknown, owner: unknown): Iterable<unknown>;
  getKey(api: unknown, owner: unknown, item: unknown): unknown;
};

const POINTER_EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel"];

function ctxOf(): ContextLike {
  return (window as unknown as { C: ContextLike }).C;
}

function canvases(): CanvasEditor[] {
  const screen = (ctxOf() as unknown as { screen: { sareas: { area?: unknown }[] } }).screen;
  return screen.sareas
    .map((sarea) => sarea.area)
    .filter((area): area is CanvasEditor => area instanceof CanvasEditor);
}

/** The Area id of the canvas whose view `e` was sent to, read from the page and not a report. */
function canvasUnder(e: Event): number | undefined {
  const path = e.composedPath();
  return canvases().find((editor) => editor.view && path.includes(editor.view.canvas))?._area_id;
}

/** Whether the question before New or Open is up: a popup with its Discard button showing. */
function questionUp(): boolean {
  const all = (root: ParentNode): Element[] =>
    Array.from(root.querySelectorAll("*")).flatMap((el) => [
      el,
      ...(el.shadowRoot ? all(el.shadowRoot) : []),
    ]);
  return Array.from(document.querySelectorAll("screen-popup-x"))
    .flatMap((popup) => all(popup))
    .some((el) => {
      const symbol = Object.getOwnPropertySymbols(el).find((s) => s.description === "uxMeta");
      const tags = symbol && (el as unknown as Record<symbol, Map<string, unknown>>)[symbol];
      const tools = [...(tags?.values() ?? [])].flatMap(
        (tag) => (tag as { tools?: { fullPath?: string }[] }).tools ?? []
      );
      return (
        el.checkVisibility() && tools.some((t) => t.fullPath?.startsWith("paint.discard_and_"))
      );
    });
}

/** How many of the library's loads have begun and not ended, counted from its own hook calls. */
let loadsOpen = 0;

type LoadHook = { fileLoading(loading: boolean): void };

/**
 * Counts the library's `fileLoading` calls on the app state, ahead of the app's own override,
 * and returns what puts the hook back.
 */
function watchLoads(): () => void {
  const state = (ctxOf() as unknown as { state: LoadHook }).state;
  const own = state.fileLoading;
  state.fileLoading = function (this: LoadHook, loading: boolean) {
    // a load begun before `start` ends at zero
    loadsOpen = Math.max(0, loadsOpen + (loading ? 1 : -1));
    own.call(this, loading);
  };
  return () => {
    delete (state as Partial<LoadHook>).fileLoading;
  };
}

/**
 * What `pointer.blocked` should be at a press, read from the toolstack, the library's load hook
 * and the page. It is written apart from `CanvasEditor.pressBlocked`: it counts the hook's calls
 * itself rather than reading the app's count, and finds the question by its Discard button rather
 * than by the press the question noted, so that the two can disagree and the probe can report it.
 */
function blockedNow(): boolean {
  const stack = (ctxOf() as unknown as { toolstack: ToolStackLike }).toolstack;
  const busy = stack.activeHandler !== undefined || stack.locked || stack.lockQueueLength > 0;
  return busy || loadsOpen > 0 || questionUp();
}

/** Reads a term as the model holds it: a list by its members' keys, an enum by its name. */
function termValue(path: string): unknown {
  const ctx = ctxOf();
  const api = ctx.api as unknown as ProbeApi;
  const found = api.resolvePath(ctx, path);
  const list = found.dpath?.data as ListData | undefined;
  if (typeof list?.getIter === "function") {
    return Array.from(list.getIter(api, found.value), (item) =>
      list.getKey(api, found.value, item)
    );
  }
  const raw = api.getValue(ctx, path);
  const names: Record<string, unknown> =
    found.prop instanceof ToolPropertyBase && found.prop.has(Enum) ? found.prop.enum.values : {};
  return Object.keys(names).find((name) => names[name] === raw) ?? raw;
}

const env: GuardEnv = {
  term  : termValue,
  canRun: (op) => {
    const ctx = ctxOf();
    const api = ctx.api as unknown as ProbeApi;
    const answer = api.parseToolPath(op).canRun(ctx, api.createTool(ctx, op));
    if (answer instanceof Promise) {
      throw new Error(`${op} answers canRun later, which a guard cannot read`);
    }
    return answer === true;
  },
};

/** What is wrong with `report` against `table`, at the moment it was made. */
function problemsOf(table: GestureTable | undefined, report: GestureReport): string[] {
  if (table === undefined) {
    return [`no table is the machine ${report.machine}`];
  }
  const out: string[] = [];
  const fires = (i: number) => {
    const row = table.rows[i];
    if (row.from !== report.from || row.on !== report.on) {
      return false;
    }
    return row.when === undefined ? true : guardHolds(row.when, report.facts, env);
  };
  const earlier = (end: number) =>
    table.rows.slice(0, end).flatMap((row, i) => (fires(i) === true ? [row.name] : []));

  if (report.row === undefined) {
    const matched = earlier(table.rows.length);
    if (matched.length > 0) {
      out.push(`held ${report.on} in ${report.from}, which the row ${matched[0]} takes`);
    }
    if (report.to !== report.from) {
      out.push(`held ${report.on}, and moved from ${report.from} to ${report.to}`);
    }
    return out;
  }
  const row = table.rows[report.index];
  if (row === undefined || row.name !== report.row) {
    return [`the table has no row ${report.row} at ${report.index}`];
  }
  if (row.from !== report.from) {
    out.push(`${row.name} leaves ${row.from}, and the machine was in ${report.from}`);
  }
  if (row.on !== report.on) {
    out.push(`${row.name} is on ${row.on}, and was reported on ${report.on}`);
  }
  if (row.to !== report.to) {
    out.push(`${row.name} goes to ${row.to}, and was reported going to ${report.to}`);
  }
  if (row.when !== undefined && guardHolds(row.when, report.facts, env) !== true) {
    out.push(`${row.name}: the guard does not hold on ${JSON.stringify(report.facts)}`);
  }
  const before = earlier(report.index);
  if (before.length > 0) {
    out.push(`${row.name} was taken, and the earlier row ${before[0]} matches`);
  }
  return out;
}

let records: ProbeRecord[] = [];
let events: ToolEvent[] = [];
let inputs: Input[] = [];
/** The input each event was recorded as, which a report's `cause` finds. */
let inputOf = new WeakMap<Event, Input>();
/** Each canvas's machine and the state its reports left it in, by Area id. */
let machines = new Map<number, { machine: string; state: string; row: string }>();
/** The canvas each pressed pointer was sent to, which keeps its events while it is down. */
let pointers = new Map<number, number>();
/** The pointer whose press started each canvas's open gesture, by Area id. */
let gesturePointers = new Map<number, number>();
/** The reports that came after an input on another canvas than theirs. */
let strays: string[] = [];
let stopEvents = () => {};

const stateOf = (instance: number | undefined) =>
  instance === undefined ? IDLE : (machines.get(instance)?.state ?? IDLE);

function onInput(e: Event) {
  if (!(e instanceof PointerEvent)) {
    // a key goes to the gesture open on a canvas, through its handler
    const open = [...machines].filter(([, held]) => held.state !== IDLE).map(([id]) => id);
    if (open.length > 1) {
      strays.push(
        `a ${e.type} came with ${open.length} gestures open, which the probe cannot split`
      );
    }
    const input = { type: e.type, instance: open[0], state: stateOf(open[0]), reports: 0 };
    inputs.push(input);
    inputOf.set(e, input);
    return;
  }
  const instance = pointers.get(e.pointerId) ?? canvasUnder(e);
  if (e.type === "pointerdown" && instance !== undefined) {
    pointers.set(e.pointerId, instance);
  } else if (e.type === "pointerup" || e.type === "pointercancel") {
    pointers.delete(e.pointerId);
  }
  const owner = instance === undefined ? undefined : gesturePointers.get(instance);
  const input = {
    type: e.type,
    instance,
    state    : stateOf(instance),
    pointerId: e.pointerId,
    ...(e.type === "pointerdown" ? { blocked: blockedNow() } : {}),
    ...(e.type !== "pointerdown" && owner !== undefined && owner !== e.pointerId
      ? { foreign: true }
      : {}),
    reports: 0,
  };
  inputs.push(input);
  inputOf.set(e, input);
}

function onReport(report: GestureReport) {
  const table = CANVAS_GESTURES.find((t) => t.machine === report.machine);
  const command = report.row === undefined ? undefined : table?.rows[report.index]?.command;
  const problems = problemsOf(table, report);
  const label = report.row ?? `held ${report.on}`;

  // the machine of this canvas, as the reports before this one left it
  const held = machines.get(report.instance);
  const state = held?.state ?? IDLE;
  if (held !== undefined && held.machine !== report.machine && state !== IDLE) {
    problems.push(
      `canvas ${report.instance} is in ${state} of ${held.machine}, and ${label} is of ${report.machine}`
    );
  } else if (report.from !== state) {
    problems.push(
      `canvas ${report.instance} is in ${state}, and ${label} was reported from ${report.from}`
    );
  }
  machines.set(report.instance, { machine: report.machine, state: report.to, row: label });

  // a report names the event that caused it; one that names none goes to the latest input
  const input = report.cause === undefined ? inputs.at(-1) : inputOf.get(report.cause);
  if (input === undefined) {
    const when = report.cause === undefined ? "before any input" : "from an event it did not hear";
    strays.push(`${label} on canvas ${report.instance} came ${when}`);
  } else if (input.instance === report.instance) {
    input.reports++;
  } else {
    const on =
      input.instance === undefined ? "with no gesture open" : `on canvas ${input.instance}`;
    strays.push(`${label} on canvas ${report.instance} came after a ${input.type} ${on}`);
  }
  const { machine, instance, run, from, on, row, index, to, facts } = report;
  const plain = { machine, instance, run, from, on, row, index, to, facts };
  const blocked = report.facts["pointer.blocked"];
  if (report.on === "press" && input?.blocked !== undefined && blocked !== input.blocked) {
    problems.push(`pointer.blocked is ${String(blocked)}, and the probe read ${input.blocked}`);
  }
  if (report.to === IDLE) {
    gesturePointers.delete(report.instance);
  } else if (report.from === IDLE && input?.pointerId !== undefined) {
    gesturePointers.set(report.instance, input.pointerId);
  }
  const at = input === undefined ? -1 : inputs.indexOf(input);
  records.push({
    report : plain,
    arrival: inputs.length,
    ...(at < 0 ? {} : { input: at }),
    ...(command === undefined ? {} : { command }),
    problems,
  });
}

/**
 * The inputs not accounted for. A press on a canvas takes one row, held or not; while the
 * canvas's machine runs a gesture every event of the pointer that started it and every key
 * pressed takes one; another pointer's moves and release take none, since the handler hears
 * its own pointer alone; a key's release takes none, since no handler reports it; and outside a
 * gesture nothing does, since hover, a stray release and the canvas's keys are its raw handlers,
 * which no machine describes.
 */
function unaccounted(): string[] {
  const out = [...strays];
  inputs.forEach((input, i) => {
    if (input.instance === undefined) {
      return;
    }
    const expected =
      input.type === "pointerdown" ||
      (input.state !== IDLE && input.type !== "keyup" && input.foreign !== true)
        ? 1
        : 0;
    if (input.reports !== expected) {
      out.push(
        `input ${i}, a ${input.type} on canvas ${input.instance} in ${input.state}, took ${input.reports} reports and should take ${expected}`
      );
    }
  });
  return out;
}

/** Starts recording reports, inputs and tool events, and drops what was recorded before. */
function start() {
  records = [];
  events = [];
  inputs = [];
  strays = [];
  machines = new Map();
  pointers = new Map();
  gesturePointers = new Map();
  inputOf = new WeakMap();
  stopEvents();
  loadsOpen = 0;
  const offLoads = watchLoads();
  setActivityTracking(true);
  const offTools = onToolEvent((event) => events.push(event));
  const types = [...POINTER_EVENTS, "keydown", "keyup"];
  for (const type of types) {
    // raw-listener: the probe counts the input the canvas is sent, and takes none of it
    window.addEventListener(type, onInput, { capture: true });
  }
  const offReports = addGestureListener(onReport);
  stopEvents = () => {
    offLoads();
    offReports();
    offTools();
    for (const type of types) {
      window.removeEventListener(type, onInput, { capture: true });
    }
  };
}

/**
 * The records since `start`, the canvases left out of their start state, and the inputs not
 * accounted for. A test calls it once the toolstack has settled, when no gesture is open.
 */
function finish() {
  const end = [...machines].flatMap(([instance, held]) =>
    held.state === IDLE
      ? []
      : [`canvas ${instance} ended in ${held.state}, where ${held.row} left it`]
  );
  const areas = canvases().map((editor) => editor._area_id);
  return { records, events, end, unaccounted: unaccounted(), areas, inputs };
}

/** The rows of both tables, as `machine row`. */
function tableRows() {
  return CANVAS_GESTURES.flatMap((t) => t.rows.map((row) => `${t.machine} ${row.name}`));
}

type Plant =
  "target" | "from" | "fact" | "silent" | "keys" | "swap" | "widen" | "late" | "held" | "keyed";

/**
 * Plants one error, so that a test can show the checks catch it: a row whose target state is
 * wrong, a row reported from a state it does not leave, a fact computed wrongly, a stroke's moves
 * or held keys not reported, the two canvases' Area ids swapped in their reports, or a guard
 * widened. `late` is no error: it starts the stroke 150 ms after its press, as a `canRun` that
 * answers late would, so the press is reported after the events that follow it. `held` starts it
 * once the next pointer move has been dispatched, so that move always comes before the report.
 * `keyed` starts it inside the dispatch of the next key pressed.
 */
function plant(which: Plant) {
  const row = (table: GestureTable, name: string) =>
    table.rows.find((r) => r.name === name) as { to: string; from: string; when: unknown };
  if (which === "late") {
    // the probe's guards ask canRun synchronously, so the start is delayed rather than the answer
    const started = StrokeHandler.prototype.start;
    StrokeHandler.prototype.start = function (this: StrokeHandler, ...args) {
      return new Promise<void>((resolve) => setTimeout(resolve, 150)).then(() =>
        started.apply(this, args)
      );
    };
  } else if (which === "keyed") {
    const started = StrokeHandler.prototype.start;
    StrokeHandler.prototype.start = function (this: StrokeHandler, ...args) {
      return new Promise<void>((resolve) => {
        // raw-listener: the plant waits for the key, and takes nothing from it
        window.addEventListener("keydown", () => resolve(), { once: true });
      }).then(() => started.apply(this, args));
    };
  } else if (which === "held") {
    const started = StrokeHandler.prototype.start;
    StrokeHandler.prototype.start = function (this: StrokeHandler, ...args) {
      return new Promise<void>((resolve) => {
        // raw-listener: the plant waits for the move, and takes nothing from it
        window.addEventListener("pointermove", () => setTimeout(resolve, 0), { once: true });
      }).then(() => started.apply(this, args));
    };
  } else if (which === "target") {
    row(PAINT_GESTURES, "stroke.release").to = "stroking";
  } else if (which === "from") {
    row(PAINT_GESTURES, "stroke.move").from = "panning";
  } else if (which === "widen") {
    row(SHAPE_GESTURES, "box.release.select").when = {
      any: [{ fact: "box.hits", is: true }, { nonEmpty: "doc.selection" }],
    };
  } else if (which === "fact") {
    const proto = BoxSelectHandler.prototype as unknown as {
      releaseFacts(e: PointerEvent): GestureFacts;
    };
    const computed = proto.releaseFacts;
    proto.releaseFacts = function (this: BoxSelectHandler, e: PointerEvent) {
      const facts = computed.call(this, e);
      return { ...facts, "box.hits": !facts["box.hits"] };
    };
  } else if (which === "silent") {
    const moved = StrokeHandler.prototype.on_pointermove;
    StrokeHandler.prototype.on_pointermove = function (this: StrokeHandler, e: PointerEvent) {
      const gesture = this.gesture;
      this.gesture = undefined;
      try {
        moved.call(this, e);
      } finally {
        this.gesture = gesture;
      }
    };
  } else if (which === "keys") {
    const pressed = StrokeHandler.prototype.on_keydown;
    StrokeHandler.prototype.on_keydown = function (this: StrokeHandler, e: KeyboardEvent) {
      if (e.key === "Escape") {
        pressed.call(this, e);
      }
    };
  } else {
    const [a, b] = canvases();
    const other = new Map([
      [a, b._area_id],
      [b, a._area_id],
    ]);
    const pressed = CanvasEditor.prototype.onViewPointerDown;
    CanvasEditor.prototype.onViewPointerDown = function (this: CanvasEditor, e: PointerEvent) {
      const own = this._area_id;
      this._area_id = other.get(this) ?? own;
      try {
        pressed.call(this, e);
      } finally {
        this._area_id = own;
      }
    };
  }
}

function stop() {
  stopEvents();
  stopEvents = () => {};
}

Object.assign(window, { gestureProbe: { start, finish, stop, plant, tableRows } });
