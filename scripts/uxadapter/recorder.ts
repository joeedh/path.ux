import { type MachineStep } from "../uxmodel/machine";
import { type Model } from "../uxmodel/model";
import { type Term } from "../uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../uxmodel/trace";
import {
  activityOn,
  onPathNotify,
  onToolEvent,
  setActivityTracking,
  settleState,
  type OpenTool,
  type SettleState,
  type ToolEvent,
} from "../path-controller/toolsys/activity";
import { haveModal } from "../path-controller/util/simple_events";
import { menuWrangler } from "../menu/wrangler";
import { setKeyDispatchProbe, type KeyDispatch } from "../screen/key_probe";
import { commandId } from "./commands";
import { setInputTap } from "./input_tap";
import { areaOf, InUseTracker } from "./in_use";
import { UpdatePasses, waitingOn, type PassMark, type Undrawn } from "./recorder_settle";
import { setNoteSink } from "./notes";
import { instanceId, instanceOfArea } from "./instances";
import { areaDef, type AdapterContext } from "./read_app";
import { stateKey, traceStateOf } from "./recorder_state";
import {
  eventChord,
  keyArrivalTaker,
  keyScope,
  keyTaker,
  modalToolpath,
  declaredSurface,
  pressTarget,
  type PressTarget,
} from "./recorder_target";
import { readLive } from "./snapshot";
import { writtenPath } from "./terms";
import { type FamilyDecl, type ShellDecl, type SurfaceDecl } from "./types";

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
  /** The declared surfaces, by which a pointer event on one is named. */
  readonly surfaces?: readonly SurfaceDecl[];
  /** The declared bars, sheets and popups. */
  readonly shell?: ShellDecl;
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
  /** For an `other gesture` record, the index of the input whose late report it is. */
  causedBy?: number;
}

/** The time an input may stay open unless the options say otherwise, in milliseconds. */
export const RECORDER_TIMEOUT = 3000;

interface OpenInput {
  readonly index: number;
  readonly input: string;
  readonly scope?: string;
  /** The instance the input went to; a key's is known once an area's keymap or handler takes it. */
  instance?: string;
  takenBy: string;
  readonly before: TraceState;
  command?: string;
  commandTool?: number;
  step?: MachineStep;
  facts?: ReadonlyMap<Term, unknown>;
  /** What a machine note said of the input, once one has. */
  taken?: string;
  readonly notified: Set<string>;
  readonly note: InputNote;
  /** What held a key when it arrived, until the screen reports what it did with it. */
  arrival?: string;
  /** When the input began, or when a press on a control was released; the timeout counts from it. */
  since: number;
  /** The screen's update passes when the input first read as settled. */
  mark?: PassMark;
  /** An earlier change not yet drawn when the input began, which it waits for too. */
  undrawn?: Undrawn;
  quiet: boolean;
  /** Tools another input started, seen running while this input was open, by id. */
  readonly foreign: Map<number, OpenTool>;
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
  // what waits for the open input's dispatch to be over: a late row, and the owners after it
  private deferred: (() => void)[] | undefined;
  // the machine holding each instance's input, by instance id ("" for none named)
  private readonly owners = new Map<string, string>();
  private last: { state: TraceState; key: string } | undefined;
  // the event being dispatched and the input it belongs to, until the macrotask after it
  private dispatching: { input: OpenInput | undefined; event: Event | undefined } | undefined;
  // the event the tap is handing the recorder, while it does
  private hearing: Event | undefined;
  // each pointer held down, by its id: a second pointer may press while the first is down
  private readonly held = new Map<number, Held>();
  // a press on a control whose click, if one comes, completes it rather than being an input
  private lastPress: OpenInput | undefined;
  private stops: (() => void)[] = [];
  // the input each heard event belongs to, which a note's cause finds
  private readonly inputOf = new WeakMap<Event, OpenInput>();
  /** Notes whose cause is an event the recorder did not hear, which go to no input. */
  readonly strays: string[] = [];
  private readonly tools = new Map<number, number>();
  private readonly passes: UpdatePasses;
  // a change not yet drawn when the last input closed, or made since, for the next input
  private undrawn: Undrawn | undefined;
  private readonly inUseTracker: InUseTracker;
  private readonly timeout: number;
  private wasTracking = false;

  constructor(
    private readonly ctx: AdapterContext,
    private readonly options: RecorderOptions
  ) {
    this.inUseTracker = options.tracker ?? new InUseTracker(ctx);
    this.passes = new UpdatePasses(ctx);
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
    this.flushDeferred();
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

  /** Notes the machine row an input fired: the one `cause` belongs to, or else the open one. */
  noteStep(step: MachineStep, facts?: ReadonlyMap<Term, unknown>, cause?: Event): void {
    this.assign(cause, `${step.machine} took row ${step.row}`, { step, facts });
  }

  /** Notes that `machine` held an input: it is taken, with no step and no command. */
  noteHeld(machine: string, cause?: Event): void {
    this.assign(cause, `${machine} held it`, { machine });
  }

  /**
   * A note goes to the input its cause belongs to while that input's record is open. A row that
   * comes after the record closed is recorded when it comes, as a record of its own
   * (`other gesture <machine> <row>`, its cause in the note); a hold that comes then is kept in
   * the closed input's note, since it changed nothing. A late row that comes inside another
   * input's dispatch is recorded once that dispatch is over, so the input keeps what its own
   * handlers did; the owners noted meanwhile wait with it.
   */
  private assign(
    cause: Event | undefined,
    what: string,
    by: { step: MachineStep; facts?: ReadonlyMap<Term, unknown> } | { machine: string }
  ): void {
    const input = cause === undefined ? this.open : this.inputOf.get(cause);
    if (input === undefined) {
      this.strays.push(
        `${what}, from ${cause === undefined ? "no input" : `a ${cause.type} not heard`}`
      );
      return;
    }
    if (this.trace[input.index] !== undefined) {
      if (!("step" in by)) {
        input.note.leftOut.push(`${what} after its record closed`);
        return;
      }
      const closed = input;
      const step = by;
      this.defer(() => this.take(this.lateRecord(closed, step.step), what, step));
      return;
    }
    this.take(input, what, by);
  }

  // the record of a row reported after its input's record closed
  private lateRecord(closed: OpenInput, step: MachineStep): OpenInput {
    const late = this.begin(
      `other gesture ${step.machine} ${step.row}`,
      {
        ...(closed.scope === undefined ? {} : { scope: closed.scope }),
        ...(closed.instance === undefined ? {} : { instance: closed.instance }),
      },
      ""
    );
    late.note.causedBy = closed.index;
    return late;
  }

  // runs `act` now, or once the dispatch of the open input is over, after what waits already
  private defer(act: () => void): void {
    if (this.deferred !== undefined) {
      this.deferred.push(act);
      return;
    }
    if (this.open === undefined || this.dispatching?.input !== this.open) {
      act();
      return;
    }
    this.deferred = [act];
    setTimeout(() => this.flushDeferred(), 0);
  }

  private flushDeferred(): void {
    const waiting = this.deferred ?? [];
    this.deferred = undefined;
    for (const act of waiting) {
      act();
    }
  }

  private take(
    input: OpenInput,
    what: string,
    by: { step: MachineStep; facts?: ReadonlyMap<Term, unknown> } | { machine: string }
  ): void {
    if (input.taken !== undefined) {
      input.note.leftOut.push(`${input.taken}, and then ${what}, which the trace keeps`);
    }
    input.taken = what;
    const step = "step" in by ? by.step : undefined;
    const facts = "step" in by ? by.facts : undefined;
    input.takenBy = `machine ${step?.machine ?? ("machine" in by ? by.machine : "")}`;
    input.step = step;
    input.facts = facts;
    // the machine took a key, so the screen's dispatch, if it comes, did not
    input.arrival = undefined;
  }

  /**
   * Notes the machine that holds the input of `instance` from now on, undefined when none does.
   * With no instance it is the app's one owner.
   */
  noteOwner(machine: string | undefined, instance?: string): void {
    if (this.deferred !== undefined) {
      this.deferred.push(() => this.noteOwner(machine, instance));
      return;
    }
    if (machine === undefined) {
      this.owners.delete(instance ?? "");
    } else {
      this.owners.set(instance ?? "", machine);
    }
  }

  // the machine holding the input of an instance, or of no instance
  private ownerOf(instance: string | undefined): string | undefined {
    return (instance === undefined ? undefined : this.owners.get(instance)) ?? this.owners.get("");
  }

  /** Reads the state now, sharing the last state read where nothing differs from it. */
  readNow(leftOut: string[] = []): TraceState {
    const live = readLive(this.ctx, {
      model   : this.options.model,
      families: this.options.families,
      surfaces: this.options.surfaces,
      shell   : this.options.shell,
      inUse   : () => this.inUse(),
      measure : false,
    });
    leftOut.push(...live.leftOut);
    const state = traceStateOf(this.options.model, live, this.owners, leftOut);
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
    const earlier = this.dispatching;
    this.hearing = e;
    try {
      this.hearEvent(e);
    } finally {
      this.hearing = undefined;
    }
    // each handler dispatches the event to its input, or to none
    const input = this.dispatching === earlier ? undefined : this.dispatching?.input;
    if (input !== undefined) {
      this.inputOf.set(e, input);
    }
  }

  private hearEvent(e: Event): void {
    switch (e.type) {
      case "keydown":
        this.onKey(e as KeyboardEvent);
        break;
      case "keyup":
        this.onKeyUp(e as KeyboardEvent);
        break;
      case "click":
        this.onClick(e as MouseEvent);
        break;
      case "pointerdown":
        this.onPress(e as PointerEvent);
        break;
      case "pointermove":
        this.onPointer(e as PointerEvent, "move");
        break;
      case "pointerup":
        this.onPointer(e as PointerEvent, "up");
        break;
      case "pointercancel":
        this.onPointer(e as PointerEvent, "cancel");
        break;
      case "wheel":
        this.onWheel(e as WheelEvent);
        break;
    }
  }

  // an event's dispatch lasts until the event and the microtasks it queued are done
  private dispatch(input: OpenInput | undefined): void {
    const current = { input, event: this.hearing };
    this.dispatching = current;
    setTimeout(() => {
      if (this.dispatching === current) {
        this.dispatching = undefined;
      }
    }, 0);
  }

  /**
   * Whether a tool that starts now belongs to `open`. The timer that ends a dispatch comes after
   * other tasks the browser ranks higher, a test's `page.evaluate` among them. So a tool run by
   * code belongs to the input only while the event itself is still being dispatched.
   */
  private inDispatchOf(open: OpenInput, tool: ToolEvent): boolean {
    const current = this.dispatching;
    if (current?.input !== open) {
      return false;
    }
    return tool.route.kind !== "code" || current.event?.eventPhase !== Event.NONE;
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
    // a press's area becomes the one in use once the state before it is read
    const area = e?.type === "pointerdown" ? this.inUseTracker.notePress(e) : undefined;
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
      since  : now,
      quiet  : false,
      foreign: new Map(),
      ...(this.undrawn === undefined ? {} : { undrawn: this.undrawn }),
    };
    this.undrawn = undefined;
    this.open = open;
    this.seeForeign(open, settleState());
    this.dispatch(open);
    this.schedule();
    return open;
  }

  private onKey(e: KeyboardEvent): void {
    const { scope } = keyScope(this.ctx, this.options.model);
    const menuOpen = menuWrangler.menustack.length > 0;
    const modal = haveModal() ? modalToolpath(settleState().tools) : undefined;
    const owner = this.ownerOf(this.inUse());
    const arrival = keyArrivalTaker(menuOpen ? scope : undefined, menuOpen, owner, modal);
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
    // a key an area's own keymap or handler took is that area's, which is then in use
    const area = this.inUseTracker.noteKey(dispatch);
    const instance = area === undefined ? undefined : instanceOfArea(this.options.model, area);
    if (instance !== undefined) {
      open.instance = instance;
    }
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

  // a machine takes a pointer input only by noting the step or the hold
  private pointerTaker(target: PressTarget): string {
    const area = target.area;
    const owner = this.ownerOf(
      area === undefined ? undefined : instanceOfArea(this.options.model, area)
    );
    if (owner !== undefined) {
      return `unknown the machine ${owner} holds the gesture, and noted nothing for this input over ${target.node}`;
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
          (at, _area, scope) => declaredSurface(this.options.surfaces ?? [], at, scope),
          this.options.shell
        )
      : undefined;
  }

  private onPress(e: PointerEvent): void {
    const found = this.findTarget(e);
    if (found === undefined) {
      // a press on no control or surface is no input of the model, though it may move the instance in use
      this.inUseTracker.notePress(e);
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
    this.held.set(e.pointerId, {
      pointerId: e.pointerId,
      target   : found,
      instance : open.instance,
      input    : open,
    });
  }

  private onPointer(e: PointerEvent, name: "move" | "up" | "cancel"): void {
    const held = this.held.get(e.pointerId);
    if (name !== "move" && held !== undefined) {
      this.held.delete(e.pointerId);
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
    // the area a wheel landed on is in use once its handler has taken the event
    this.inUseTracker.noteWheel(e);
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
    if (!(target instanceof Element) || this.options.surfaces === undefined) {
      return undefined;
    }
    const area = areaOf(this.ctx, target);
    if (area === undefined) {
      return undefined;
    }
    const scope = areaDef(area).areaname;
    const node = this.options.model.scopes.has(scope)
      ? declaredSurface(this.options.surfaces, target, scope)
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
    if (open === undefined || !this.inDispatchOf(open, event)) {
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

  // whether the input's command ran: a tool waiting for input has run its start, and one still
  // running has no outcome yet. With no command nothing ran that the model names
  private outcome(
    note: InputNote,
    command: string | undefined,
    state: SettleState
  ): { ran: boolean; refusal?: string } {
    const ran = (entry: ToolNote) =>
      entry.ended === "ran" || (entry.ended === undefined && this.finished(entry, state));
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
        : { ran: ran(tool) };
    }
    return { ran: false };
  }

  private onNotify(path: string | undefined, prop: string | undefined): void {
    if (this.open === undefined) {
      // a change between inputs is drawn while the next input is open, which waits for it
      this.undrawn = {};
    }
    const into = this.open?.notified ?? this.between.notified;
    for (const term of notifiedTerms(this.options.model, path, prop)) {
      into.add(term);
    }
  }

  private schedule(): void {
    const open = this.open;
    if (open !== undefined) {
      open.timer = setTimeout(() => this.poll(open), 0);
    }
  }

  // whether the update passes owed are done: for the input's own change, counted from its first
  // settled read, and for an earlier change it inherited, from that change's
  private passesWaited(open: OpenInput): boolean {
    const own = open.note.tools.length > 0 || open.notified.size > 0;
    if (!own && open.undrawn === undefined) {
      return true;
    }
    return this.passes.waited(this.drawnFrom(open));
  }

  // the mark the passes an input owes count from
  private drawnFrom(open: OpenInput): PassMark | undefined {
    const own = open.note.tools.length > 0 || open.notified.size > 0;
    return own ? open.mark : (open.undrawn?.mark ?? open.mark);
  }

  // a press on a control lasts until its release, which may still run its command
  private holding(open: OpenInput): boolean {
    return [...this.held.values()].some(
      (held) => held.input === open && held.target.kind !== "pointer"
    );
  }

  private poll(open: OpenInput): void {
    if (this.open !== open) {
      return;
    }
    const passes = this.passes.watch();
    const state = settleState();
    this.seeForeign(open, state);
    if (!state.idle || this.holding(open)) {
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

  // a tool another input started that runs while this one is open may change the state under it
  private seeForeign(open: OpenInput, state: SettleState): void {
    for (const tool of state.tools) {
      if (!tool.awaitsInput && this.tools.get(tool.id) !== open.index) {
        open.foreign.set(tool.id, tool);
      }
    }
  }

  // the tools of other inputs that ran on while this one was open, and have ended or now wait
  private progressed(open: OpenInput, state: SettleState): OpenTool[] {
    return [...open.foreign.values()].filter(
      (seen) => !state.tools.some((tool) => tool.id === seen.id && !tool.awaitsInput)
    );
  }

  // a tool has finished for now once it has ended, or once it waits for the next input
  private finished(tool: ToolNote, state: SettleState): boolean {
    return (
      tool.ended !== undefined ||
      state.tools.some((open) => open.id === tool.id && open.awaitsInput)
    );
  }

  private close(by: ClosedBy, read?: TraceState): void {
    const open = this.open!;
    this.open = undefined;
    clearTimeout(open.timer);
    this.passes.watch();
    const state = settleState();
    const after = read ?? this.readNow(open.note.leftOut);
    open.note.closedBy = by;
    open.note.closedAt = Date.now();
    const unfinished = open.note.tools.some((entry) => !this.finished(entry, state));
    const waited = open.note.tools.find((entry) => !this.finished(entry, state));
    const untaken = open.taken === undefined && open.takenBy.startsWith("unknown ");
    if (untaken && open.input.startsWith("pointer down") && waited !== undefined) {
      // a row noted after this record closes gets a record of its own, so this one says no row
      const tool = waited.written ?? "a tool";
      open.takenBy = `unknown the press started ${tool}, whose gesture had not begun when this record closed, so no row of a machine is noted for it`;
    }
    const progressed = this.progressed(open, state);
    const settled =
      !unfinished &&
      progressed.length === 0 &&
      !this.holding(open) &&
      (by === "settled" || (state.idle && this.passesWaited(open)));
    const event: TraceEvent = {
      input: open.input,
      ...(open.scope === undefined ? {} : { scope: open.scope }),
      ...(open.instance === undefined ? {} : { instance: open.instance }),
      takenBy: open.takenBy,
      ...(open.command === undefined ? {} : { command: open.command }),
      ...this.outcome(open.note, open.command, state),
      ...(open.step === undefined ? {} : { step: open.step }),
      ...(open.facts === undefined ? {} : { facts: open.facts }),
      before: open.before,
      after,
      notified: [...open.notified].sort(),
      settled,
      ...(settled
        ? {}
        : {
            waitingOn: waitingOn({
              model: this.options.model,
              state,
              progressed,
              unfinished: open.note.tools
                .filter((entry) => !this.finished(entry, state))
                .map((entry) => entry.written),
              holding   : this.holding(open),
              passesOwed: !this.passesWaited(open),
            }),
          }),
    };
    // a change this input left undrawn is waited for by the next input
    const owes = open.note.tools.length > 0 || open.notified.size > 0 || open.undrawn !== undefined;
    if (!settled && owes && this.undrawn === undefined) {
      const mark = state.idle ? this.drawnFrom(open) : undefined;
      this.undrawn = mark === undefined ? {} : { mark };
    }
    this.trace[open.index] = event;
    this.notes[open.index] = open.note;
  }
}

/**
 * The model's terms a change notification reaches: by datapath, by property name, or all. A term
 * of an instance is named with the instance whose member key the path holds
 * (`canvases[n].zoom@paint_canvas#3`), and plain where the path names no member, which says the
 * trace does not know which instance changed.
 */
export function notifiedTerms(model: Model, path?: string, prop?: string): string[] {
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
    return member === null ? [term.path] : [`${term.path}@${instanceId(scope, Number(member[1]))}`];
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
