import { type MachineStep } from "../uxmodel/machine";
import { type Model } from "../uxmodel/model";
import { type Term } from "../uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../uxmodel/trace";
import { type Waiting } from "../uxmodel/trace_settle";
import {
  activityOn,
  onPathNotify,
  onToolEvent,
  setActivityTracking,
  settleState,
  type SettleState,
  type ToolEvent,
} from "../path-controller/toolsys/activity";
import { haveModal } from "../path-controller/util/simple_events";
import { menuWrangler } from "../menu/wrangler";
import { setKeyDispatchProbe, type KeyDispatch } from "../screen/key_probe";
import { commandId } from "./commands";
import { setInputTap } from "./input_tap";
import { areaOf, InUseTracker } from "./in_use";
import { setNoteSink } from "./notes";
import { instanceAreas, instanceId, instanceOfArea } from "./instances";
import { areaDef, type AdapterContext, type AreaLike } from "./read_app";
import { stateKey, traceStateOf } from "./recorder_state";
import {
  eventChord,
  keyArrivalTaker,
  keyScope,
  keyTaker,
  modalToolpath,
  pressTarget,
  type PressTarget,
} from "./recorder_target";
import { readLive } from "./snapshot";
import { writtenPath } from "./terms";
import { type FamilyDecl } from "./types";

/**
 * Records a running app as a trace of the UX model: one input for each key press, press on a
 * control or a menu row, and pointer event on a surface, each with the state before and after it.
 * documentation/uxrecorder.md says what each field holds and what cannot be known.
 */

export interface RecorderOptions {
  readonly model: Model;
  readonly families?: readonly FamilyDecl[];
  /** Milliseconds an input may stay open before the state after it is read anyway. */
  readonly timeout?: number;
  /** Names the surface under a press in an area; undefined where the press is on none. */
  readonly surfaceOf?: (target: Element, area: AreaLike, scope: string) => string | undefined;
  /**
   * The tracker of the instance in use to carry on from. The recorder notes each input on it
   * after reading the state before the input, so it must not be listening itself.
   */
  readonly tracker?: InUseTracker;
}

/** How the state after an input was read. */
export type ClosedBy = "settled" | "next input" | "timeout" | "stop";

/** A tool an input started, as the tool events told it. */
export interface ToolNote {
  readonly id: number;
  /** The toolpath with its arguments as the caller wrote it, or the class's toolpath. */
  readonly written?: string;
  /** Whether the model declares it as a command. */
  readonly declared: boolean;
  readonly route: string;
  ended?: string;
  reason?: string;
}

/** What the recorder knows of one input beyond the trace's fields. */
export interface InputNote {
  closedBy?: ClosedBy;
  readonly startedAt: number;
  closedAt?: number;
  /** The tools the input started, top level only, in order, with how each ended once it did. */
  readonly tools: ToolNote[];
  /** What the state reads left out. */
  readonly leftOut: string[];
}

/** The time an input may stay open unless the options say otherwise, in milliseconds. */
export const RECORDER_TIMEOUT = 3000;

interface OpenInput {
  readonly index: number;
  readonly input: string;
  readonly scope?: string;
  readonly instance?: string;
  takenBy: string;
  readonly before: TraceState;
  command?: string;
  commandTool?: number;
  step?: MachineStep;
  facts?: ReadonlyMap<Term, unknown>;
  readonly notified: Set<string>;
  readonly note: InputNote;
  /** What held a key when it arrived, until the screen reports what it did with it. */
  arrival?: string;
  /** When the input began, or when a press on a control was released; the timeout counts from it. */
  since: number;
  /** The screen's update passes ended when the input first read as settled, and one in progress. */
  mark?: { ended: number; running: boolean };
  quiet: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** A pointer held down since a press the recorder saw. */
interface Held {
  readonly pointerId: number;
  readonly target: PressTarget;
  readonly instance?: string;
  readonly input: OpenInput;
}

export class Recorder {
  readonly trace: TraceEvent[] = [];
  readonly notes: InputNote[] = [];
  /** How many times the state was read, and how many reads differed from the read before. */
  readonly reads = { total: 0, distinct: 0 };
  /** Notifications that came while no input was open. */
  readonly between = { notified: new Set<string>() };

  private open: OpenInput | undefined;
  private owner: string | undefined;
  private last: { state: TraceState; key: string } | undefined;
  // the event being dispatched and the input it belongs to, until the macrotask after it
  private dispatching: { input: OpenInput | undefined } | undefined;
  private held: Held | undefined;
  // a press on a control whose click, if one comes, completes it rather than being an input
  private lastPress: OpenInput | undefined;
  private stops: (() => void)[] = [];
  private readonly tools = new Map<number, number>();
  private readonly passes = { ended: 0, gen: undefined as object | undefined };
  private readonly inUseTracker: InUseTracker;
  private readonly timeout: number;
  private wasTracking = false;

  constructor(
    private readonly ctx: AdapterContext,
    private readonly options: RecorderOptions
  ) {
    this.inUseTracker = options.tracker ?? new InUseTracker(ctx);
    this.timeout = options.timeout ?? RECORDER_TIMEOUT;
  }

  get recording(): boolean {
    return this.stops.length > 0;
  }

  /** The instance in use, as the recorder tracks it. */
  inUse(): string | undefined {
    return this.inUseTracker.current(this.options.model);
  }

  /** Starts recording: turns tool tracking on and hears every input ahead of the app. */
  start(): void {
    if (this.recording) {
      return;
    }
    this.wasTracking = activityOn;
    setActivityTracking(true);
    // the tap's listeners run ahead of the app's when the page imported it first
    setInputTap((e) => this.hear(e));
    this.stops.push(() => setInputTap(undefined));
    this.stops.push(onToolEvent((event) => this.onTool(event)));
    this.stops.push(onPathNotify((path, prop) => this.onNotify(path, prop)));
    setKeyDispatchProbe((dispatch) => this.onKeyDispatch(dispatch));
    this.stops.push(() => setKeyDispatchProbe(undefined));
    setNoteSink(this);
    this.stops.push(() => setNoteSink(undefined));
  }

  /** Stops recording, reading the state after an input still open. */
  stop(): void {
    if (this.open !== undefined) {
      this.close("stop");
    }
    for (const stop of this.stops.splice(0)) {
      stop();
    }
    if (!this.wasTracking) {
      setActivityTracking(false);
    }
  }

  /** Notes the machine row the open input fired, and the facts the app computed for it. */
  noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>): void {
    if (this.open !== undefined) {
      this.open.step = step;
      this.open.facts = facts;
    }
  }

  /** Notes the machine that holds the input from now on; undefined when none does. */
  noteOwner(machine: string | undefined): void {
    this.owner = machine;
  }

  /** Reads the state now, sharing the last state read where nothing differs from it. */
  readNow(leftOut: string[] = []): TraceState {
    const live = readLive(this.ctx, {
      model   : this.options.model,
      families: this.options.families,
      inUse   : () => this.inUse(),
      measure : false,
    });
    leftOut.push(...live.leftOut);
    const state = traceStateOf(this.options.model, live, this.owner, leftOut);
    const key = stateKey(state);
    this.reads.total++;
    if (this.last?.key === key) {
      return this.last.state;
    }
    this.reads.distinct++;
    this.last = { state, key };
    return state;
  }

  private hear(e: Event): void {
    switch (e.type) {
      case "keydown":
        return this.onKey(e as KeyboardEvent);
      case "keyup":
        return this.onKeyUp(e as KeyboardEvent);
      case "click":
        return this.onClick(e as MouseEvent);
      case "pointerdown":
        return this.onPress(e as PointerEvent);
      case "pointermove":
        return this.onPointer(e as PointerEvent, "move");
      case "pointerup":
        return this.onPointer(e as PointerEvent, "up");
      case "pointercancel":
        return this.onPointer(e as PointerEvent, "cancel");
      case "wheel":
        return this.onWheel(e as WheelEvent);
    }
  }

  // an event's dispatch lasts until the event and the microtasks it queued are done
  private dispatch(input: OpenInput | undefined): void {
    const current = { input };
    this.dispatching = current;
    setTimeout(() => {
      if (this.dispatching === current) {
        this.dispatching = undefined;
      }
    }, 0);
  }

  private begin(
    input: string,
    where: { scope?: string; instance?: string },
    takenBy: string,
    e?: Event,
    arrival?: string
  ): OpenInput {
    const leftOut: string[] = [];
    const before = this.readNow(leftOut);
    if (this.open !== undefined) {
      this.close("next input", before);
    }
    this.lastPress = undefined;
    // the input's own instance becomes the one in use once the state before it is read
    const area = e === undefined ? undefined : this.inUseTracker.note(e);
    const instance =
      (area === undefined ? undefined : instanceOfArea(this.options.model, area)) ??
      where.instance ??
      this.inUse();
    const now = Date.now();
    const note: InputNote = { startedAt: now, tools: [], leftOut };
    const open: OpenInput = {
      index: this.trace.length,
      input,
      ...(where.scope === undefined ? {} : { scope: where.scope }),
      ...(instance === undefined ? {} : { instance }),
      takenBy,
      before,
      notified: new Set(),
      note,
      ...(arrival === undefined ? {} : { arrival }),
      since: now,
      quiet: false,
    };
    this.open = open;
    this.dispatch(open);
    this.schedule();
    return open;
  }

  private onKey(e: KeyboardEvent): void {
    const { scope } = keyScope(this.ctx, this.options.model);
    const menuOpen = menuWrangler.menustack.length > 0;
    const modal = haveModal() ? modalToolpath(settleState().tools) : undefined;
    const arrival = keyArrivalTaker(menuOpen ? scope : undefined, menuOpen, this.owner, modal);
    this.begin(`key ${eventChord(e)}`, { scope }, arrival, e, arrival);
  }

  private onKeyDispatch(dispatch: KeyDispatch): void {
    const open = this.open;
    if (open?.arrival === undefined) {
      return;
    }
    const modal = haveModal() ? modalToolpath(settleState().tools) : undefined;
    open.takenBy = keyTaker(dispatch, open.arrival, open.before.focus, open.before.owner, modal);
    open.arrival = undefined;
  }

  // a key's release belongs to the key input still open, and is a thing of its own otherwise
  private onKeyUp(e: KeyboardEvent): void {
    if (this.open?.input.startsWith("key ") === true) {
      this.dispatch(this.open);
      return;
    }
    this.begin(
      `other keyup ${eventChord(e)}`,
      {},
      "unknown a key's release is no input of the model, and nothing says what heard it",
      e
    );
  }

  private pointerTaker(target: PressTarget): string {
    if (this.owner !== undefined) {
      return `machine ${this.owner}`;
    }
    const modal = haveModal() ? modalToolpath(settleState().tools) : undefined;
    if (haveModal()) {
      return modal === undefined
        ? `unknown a modal handler that is no tool holds the pointer, over ${target.node}`
        : `unknown the modal tool ${modal} holds the pointer, over ${target.node}, and no machine is noted for it`;
    }
    return `unknown no machine is noted for ${target.node}, and the app's listeners do not say whether they took it`;
  }

  private findTarget(e: Event): PressTarget | undefined {
    const target = e.composedPath()[0];
    return target instanceof Element
      ? pressTarget(
          this.ctx,
          this.options.model,
          target,
          this.options.families ?? [],
          this.options.surfaceOf ?? (() => undefined)
        )
      : undefined;
  }

  private onPress(e: PointerEvent): void {
    const found = this.findTarget(e);
    if (found === undefined) {
      // a press on no control or surface is no input of the model, though it may move the instance in use
      this.inUseTracker.note(e);
      this.dispatch(undefined);
      return;
    }
    const scope = found.scope;
    const open =
      found.kind === "pointer"
        ? this.begin(`pointer down ${found.node}`, { scope }, this.pointerTaker(found), e)
        : this.begin(`${found.kind} ${found.node}`, { scope }, found.takenBy, e);
    if (found.kind !== "pointer") {
      this.lastPress = open;
    }
    this.held = { pointerId: e.pointerId, target: found, instance: open.instance, input: open };
  }

  private onPointer(e: PointerEvent, name: "move" | "up" | "cancel"): void {
    const held = this.held?.pointerId === e.pointerId ? this.held : undefined;
    if (name !== "move" && held !== undefined) {
      this.held = undefined;
      held.input.since = Date.now();
    }
    if (held !== undefined && held.target.kind !== "pointer") {
      // the moves and the release of a press on a control belong to the press, while it is open
      this.dispatch(held.input === this.open ? held.input : undefined);
      if (name !== "move") {
        // the click that follows a release comes in the same task, or not at all
        const press = this.lastPress;
        setTimeout(() => {
          if (this.lastPress === press) {
            this.lastPress = undefined;
          }
        }, 0);
      }
      return;
    }
    if (held !== undefined) {
      const { node, scope } = held.target;
      this.begin(
        `pointer ${name} ${node}`,
        { scope, instance: held.instance },
        this.pointerTaker(held.target),
        e
      );
      return;
    }
    const surface = this.surfaceUnder(e);
    if (surface === undefined) {
      this.dispatch(undefined);
      return;
    }
    this.begin(`pointer ${name} ${surface.node}`, surface, this.pointerTaker(surface), e);
  }

  // a click completes the press it ends, and with no press seen (a key on a focused button, or
  // code) is an input of its own
  private onClick(e: MouseEvent): void {
    const press = this.lastPress;
    if (press !== undefined) {
      this.lastPress = undefined;
      this.dispatch(press === this.open ? press : undefined);
      return;
    }
    const found = this.findTarget(e);
    if (found === undefined) {
      this.dispatch(undefined);
    } else if (found.kind === "pointer") {
      const open = this.open;
      const onSurface = open?.input.startsWith("pointer ") === true && open.scope === found.scope;
      this.dispatch(onSurface ? open : undefined);
    } else {
      this.begin(`${found.kind} ${found.node}`, { scope: found.scope }, found.takenBy, e);
    }
  }

  private onWheel(e: WheelEvent): void {
    const surface = this.surfaceUnder(e);
    if (surface === undefined) {
      this.dispatch(undefined);
      return;
    }
    this.begin(`pointer wheel ${surface.node}`, surface, this.pointerTaker(surface), e);
  }

  // the surface an unpressed pointer is over, found without walking the controls
  private surfaceUnder(e: Event): (PressTarget & { instance?: string }) | undefined {
    const target = e.composedPath()[0];
    if (!(target instanceof Element) || this.options.surfaceOf === undefined) {
      return undefined;
    }
    const area = areaOf(this.ctx, target);
    if (area === undefined) {
      return undefined;
    }
    const scope = areaDef(area).areaname;
    const node = this.options.model.scopes.has(scope)
      ? this.options.surfaceOf(target, area, scope)
      : undefined;
    return node === undefined
      ? undefined
      : {
          kind: "pointer",
          node,
          scope,
          area,
          takenBy : "",
          instance: instanceOfArea(this.options.model, area),
        };
  }

  private onTool(event: ToolEvent): void {
    if (event.phase === "end") {
      this.toolEnded(event);
      return;
    }
    if (event.parent !== undefined) {
      const owner = this.tools.get(event.parent);
      if (owner !== undefined) {
        this.tools.set(event.id, owner);
      }
      return;
    }
    const written = event.command ?? event.toolpath;
    const route = `${event.route.kind}${event.route.detail === undefined ? "" : ` ${event.route.detail}`}`;
    // a tool belongs to the input whose event was being dispatched when it started; one that
    // started outside every input's dispatch, from a timer or from code, is recorded on its own
    let open = this.open;
    if (open === undefined || this.dispatching?.input !== open) {
      open = this.begin(
        `other tool ${written ?? "an undo or redo"}`,
        {},
        `unknown the tool started outside the dispatch of any input, by ${route}`
      );
    }
    const id = written === undefined ? undefined : commandId(written);
    const declared = id !== undefined && this.options.model.commands.has(id);
    open.note.tools.push({ id: event.id, written, declared, route });
    this.tools.set(event.id, open.index);
    if (open.command === undefined && declared) {
      open.command = id;
      open.commandTool = event.id;
    }
  }

  // how a tool ended goes in its input's note; a record already written keeps what it said
  private toolEnded(event: ToolEvent): void {
    const index = this.tools.get(event.id);
    if (index === undefined) {
      return;
    }
    this.tools.delete(event.id);
    const note = this.notes[index] ?? this.open?.note;
    const tool = note?.tools.find((entry) => entry.id === event.id);
    if (tool !== undefined) {
      tool.ended = event.ended;
      tool.reason = event.reason;
    }
  }

  // whether the input's command ran, or with no command, whether a tool it started ran; a tool
  // that has not ended has no outcome yet, so it did not run
  private outcome(
    note: InputNote,
    command: string | undefined
  ): { ran: boolean; refusal?: string } {
    const tool =
      command === undefined
        ? undefined
        : note.tools.find(
            (entry) =>
              entry.declared && entry.written !== undefined && commandId(entry.written) === command
          );
    if (tool !== undefined) {
      return tool.ended === "refused" && tool.reason !== undefined
        ? { ran: false, refusal: tool.reason }
        : { ran: tool.ended === "ran" };
    }
    return { ran: note.tools.some((entry) => entry.ended === "ran") };
  }

  private onNotify(path: string | undefined, prop: string | undefined): void {
    const into = this.open?.notified ?? this.between.notified;
    const instances = new Map<string, number[]>();
    for (const { scope, area } of instanceAreas(this.ctx, this.options.model)) {
      instances.set(scope, [...(instances.get(scope) ?? []), area._area_id]);
    }
    for (const term of notifiedTerms(this.options.model, path, prop, instances)) {
      into.add(term);
    }
  }

  private schedule(): void {
    const open = this.open;
    if (open !== undefined) {
      open.timer = setTimeout(() => this.poll(open), 0);
    }
  }

  // counts the screen's update passes, which run from a timer and rebuild what a change showed
  private watchPasses(): { ended: number; running: boolean } {
    const gen = (this.ctx.screen as { _update_gen?: object })._update_gen;
    if (gen !== this.passes.gen) {
      if (this.passes.gen !== undefined) {
        this.passes.ended++;
      }
      this.passes.gen = gen;
    }
    return { ended: this.passes.ended, running: gen !== undefined };
  }

  // a change the input made is drawn once whole update passes have run after it settled
  private passesWaited(open: OpenInput): boolean {
    if (open.note.tools.length === 0 && open.notified.size === 0) {
      return true;
    }
    const mark = open.mark;
    return mark !== undefined && this.passes.ended - mark.ended - (mark.running ? 1 : 0) >= 2;
  }

  // a press on a control lasts until its release, which may still run its command
  private holding(open: OpenInput): boolean {
    return this.held?.input === open && this.held.target.kind !== "pointer";
  }

  private poll(open: OpenInput): void {
    if (this.open !== open) {
      return;
    }
    const passes = this.watchPasses();
    const state = settleState();
    if (!state.settled || this.holding(open)) {
      open.mark = undefined;
      open.quiet = false;
    } else if (open.mark === undefined) {
      open.mark = passes;
    } else if (open.quiet && this.passesWaited(open)) {
      this.close("settled");
      return;
    } else {
      open.quiet = true;
    }
    if (Date.now() - open.since > this.timeout) {
      this.close("timeout");
      return;
    }
    this.schedule();
  }

  private waiting(open: OpenInput, state: SettleState): Waiting[] {
    const out: Waiting[] = [];
    const model = this.options.model;
    let named = 0;
    const waitOn = (written: string | undefined, stage: string) => {
      const id = written === undefined ? undefined : commandId(written);
      if (id !== undefined && model.commands.has(id)) {
        const kind = stage === "canRun" ? "answer" : "tool";
        if (!out.some((w) => (w.kind === "answer" || w.kind === "tool") && w.command === id)) {
          out.push({ kind, command: id });
        }
        named += stage === "canRun" ? 1 : 0;
      } else {
        // the trace names a waited tool by its command, and this tool is none of the model's
        const name = `the tool ${written ?? "of an undo or redo"}, which the model does not declare`;
        if (!out.some((w) => w.kind === "timer" && w.name === name)) {
          out.push({ kind: "timer", name });
        }
      }
    };
    for (const tool of state.tools) {
      waitOn(tool.start.command ?? tool.start.toolpath, tool.stage);
    }
    // the input's own tools that have not ended, which a stopped tracker no longer lists
    for (const tool of open.note.tools.filter((entry) => entry.ended === undefined)) {
      waitOn(tool.written, "running");
    }
    if (state.canRun > named) {
      out.push({
        kind: "timer",
        name: `${state.canRun - named} canRun answers of tools the library does not name`,
      });
    }
    if (state.tools.length === 0 && state.locks > 0) {
      out.push({ kind: "timer", name: "the toolstack's lock" });
    }
    if (state.paths.flushScheduled || state.paths.dirty.length > 0) {
      out.push({ kind: "flush" });
    }
    if (state.paths.debounced.length > 0) {
      out.push({ kind: "timer", name: `the debounce of ${state.paths.debounced.join(", ")}` });
    }
    if (this.holding(open)) {
      out.push({ kind: "timer", name: "the release of the press, still held" });
    }
    if (state.settled && !this.passesWaited(open)) {
      out.push({ kind: "timer", name: "the screen's update pass" });
    }
    return out;
  }

  private close(by: ClosedBy, read?: TraceState): void {
    const open = this.open!;
    this.open = undefined;
    clearTimeout(open.timer);
    this.watchPasses();
    const state = settleState();
    const after = read ?? this.readNow(open.note.leftOut);
    open.note.closedBy = by;
    open.note.closedAt = Date.now();
    const unfinished = open.note.tools.some((entry) => entry.ended === undefined);
    const settled =
      !unfinished &&
      !this.holding(open) &&
      (by === "settled" || (state.settled && this.passesWaited(open)));
    const event: TraceEvent = {
      input: open.input,
      ...(open.scope === undefined ? {} : { scope: open.scope }),
      ...(open.instance === undefined ? {} : { instance: open.instance }),
      takenBy: open.takenBy,
      ...(open.command === undefined ? {} : { command: open.command }),
      ...this.outcome(open.note, open.command),
      ...(open.step === undefined ? {} : { step: open.step }),
      ...(open.facts === undefined ? {} : { facts: open.facts }),
      before: open.before,
      after,
      notified: [...open.notified].sort(),
      settled,
      ...(settled ? {} : { waitingOn: this.waiting(open, state) }),
    };
    this.trace[open.index] = event;
    this.notes[open.index] = open.note;
  }
}

/**
 * The model's terms a change notification reaches: by datapath, by property name, or all. A term
 * of an instance is named with its instance (`canvases[n].zoom@paint_canvas#3`): the one the path
 * names by its member's key, or else each open instance in `instances` (area ids by scope).
 */
export function notifiedTerms(
  model: Model,
  path?: string,
  prop?: string,
  instances: ReadonlyMap<string, readonly number[]> = new Map()
): string[] {
  const terms = [...model.terms.values()].filter((term) => !term.fact);
  const raw = path?.trim().replace(/^\//, "");
  let reached = terms;
  if (raw !== undefined) {
    const flat = writtenPath(raw).path;
    reached = terms.filter((term) => overlaps(term.path, flat));
  } else if (prop !== undefined) {
    reached = terms.filter((term) => term.path.slice(term.path.lastIndexOf(".") + 1) === prop);
  }
  return reached.flatMap((term) => {
    const scope = term.instanceOf;
    if (scope === undefined) {
      return [term.path];
    }
    const list = term.path.slice(0, term.path.indexOf("[n]"));
    const member =
      raw?.startsWith(`${list}[`) === true ? /^\[(\d+)\]/.exec(raw.slice(list.length)) : null;
    const ids = member !== null ? [Number(member[1])] : (instances.get(scope) ?? []);
    return ids.map((id) => `${term.path}@${instanceId(scope, id)}`);
  });
}

// one path lies on the other's subtree, as the path watcher matches them
function overlaps(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.startsWith(short) && (long[short.length] === "." || long[short.length] === "[");
}
