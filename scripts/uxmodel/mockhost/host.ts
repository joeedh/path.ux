import { normalizeChord } from "../keys";
import { MachineRunner, rowProblem } from "../machine";
import { Model, scope, type CommandState, type NodeState, type Snapshot } from "../model";
import { always, evalPred, predText, type Pred, type Term } from "../predicate";
import { instancedScope, isInstanced, machineInstanceScope, ownAnswerCounts } from "../instances";
import { spelledBy } from "../presence";
import { type TraceEvent, type TraceState } from "../trace";
import {
  EditorBuilder,
  type Editor,
  type Family,
  type KeymapSpec,
  type Refusal,
  type StateOptions,
  type Surface,
  type TextField,
  type ToolDef,
  type Control,
} from "./builder";

export * from "./builder";
/** Holds what one dispatch did, before the host adds the state around it. */
type Outcome = Pick<TraceEvent, "takenBy" | "ran"> &
  Partial<Pick<TraceEvent, "command" | "refusal" | "step" | "facts">>;

/** Copies a value all the way down, so that a later change in place cannot reach the copy. */
function copy(value: unknown): unknown {
  if (value instanceof Set) {
    return new Set([...value].map(copy));
  }
  if (Array.isArray(value)) {
    return value.map(copy);
  }
  // an iterable class of the application's own is copied by its items, in order
  if (typeof value === "object" && value !== null && Symbol.iterator in value) {
    return [...(value as Iterable<unknown>)].map(copy);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([name, field]) => [name, copy(field)]));
  }
  return value;
}

/**
 * A headless stand-in for path.ux. It owns the editors, runs tools, and dispatches input the way
 * path.ux does. A key goes to a focused text field, else to a gesture in progress, else to one
 * global handler over the active editor's keymaps, else to the active editor's own key handler.
 * A matched binding takes the key even when its command refuses.
 */
export class App<CTX> {
  readonly model = new Model();
  readonly editors: Editor<CTX>[] = [];
  readonly tools = new Map<string, ToolDef<CTX>>();
  readonly controls = new Map<string, Control<CTX>>();
  readonly openers = new Map<string, string>();
  /** The controls drawn enabled whatever their tool answers. */
  readonly neverGreyed = new Set<string>();
  readonly fields = new Map<string, TextField>();
  readonly boundControls = new Map<string, (value: unknown) => void>();
  readonly surfaces = new Map<string, Surface<CTX>>();
  readonly families: Family<CTX>[] = [];
  readonly openPopups = new Set<string>();
  readonly trace: TraceEvent[] = [];
  active?: Editor<CTX>;
  focus?: TextField;
  /** The open instances of instanced editors, by instance id. */
  readonly instances = new Map<string, Editor<CTX>>();
  /** The instance in use, which an input belongs to. */
  activeInstance?: string;
  // the instance whose state the model's readers read, while one other than the one in use is read
  private reading?: string;
  private readonly instanceReaders = new Map<Term, (instance: string) => unknown>();
  private readonly keymapSpecs = new Map<string, KeymapSpec<CTX>>();
  private readonly chains = new Map<Editor<CTX>, KeymapSpec<CTX>[]>();
  private readonly ownKeys = new Map<Editor<CTX>, KeymapSpec<CTX>>();
  private screenKeymap?: KeymapSpec<CTX>;
  private tryOtherEditors = false;
  private notified: string[] = [];
  // the asynchronous tools that were started and have not finished, with the instance they run in
  private readonly running: { def: ToolDef<CTX>; subject?: string; instance?: string }[] = [];

  constructor(readonly ctx: CTX) {
    this.model.hostNotes.push(
      "keys: the first binding whose keymap applies takes the key, even when its command refuses",
      "pointer: a machine away from its start state takes every pointer event on a surface and every key no focused text field takes, while a click on a control still runs its tool",
      "pointer: otherwise the first machine that applies and has a matching row takes the event",
      "commands: when a tool run by a key binding or a control has run, the first machine on a surface of the active editor that is at its start state and has a command:<id> row for the tool takes that row, if the machine applied before the tool ran and the row's guard holds after it; a refused tool starts nothing, and a tool run by a machine's row starts no other machine"
    );
  }

  registerTool(def: ToolDef<CTX>) {
    const known = this.tools.get(def.id);
    if (known === undefined) {
      this.tools.set(def.id, def);
    }
    this.model.addCommand({
      id      : def.id,
      name    : def.name,
      requires: def.requires,
      opaque  : def.canRun !== undefined,
      reads   : def.reads ?? [],
      writes  : def.writes,
      note    : def.note,
      ...(def.undoable === undefined ? {} : { undoable: def.undoable }),
      ...(def.asynchronous === undefined ? {} : { asynchronous: def.asynchronous }),
    });
    // tools the model holds as equal commands still differ in code
    const clash = `two different commands share the id ${def.id}:`;
    const reported = this.model.problems.some((problem) => problem.startsWith(clash));
    if (known !== undefined && known !== def && !reported) {
      this.model.report(`two different tools share the id ${def.id}`, { dropped: true });
    }
  }

  private registerKeymap(spec: KeymapSpec<CTX>, scopeId: string) {
    const known = this.keymapSpecs.get(spec.id);
    if (known === undefined) {
      this.keymapSpecs.set(spec.id, spec);
    }
    this.model.addKeymap({
      id      : spec.id,
      when    : spec.when,
      bindings: spec.bindings.map(([chord, def]) => ({ chord, command: def.id })),
    });
    // keymaps the model holds as equal still differ in the tools they run
    const clash = `two different keymaps share the id ${spec.id}`;
    const reported = this.model.problems.some((problem) => problem.startsWith(`${clash}:`));
    if (known !== undefined && known !== spec && !reported) {
      this.model.report(clash, { dropped: true });
    }
    for (const [chord, def] of spec.bindings) {
      this.registerTool(def);
      this.model.addRoute({
        command: def.id,
        via    : "hotkey",
        scope  : scopeId,
        chord,
        keymap: spec.id,
      });
    }
  }

  /** Copies what the host knows about a surface into the model. */
  syncSurface(node: string) {
    const surface = this.surfaces.get(node);
    if (surface !== undefined) {
      this.model.setSurface({
        node,
        scope      : surface.editor.scope.id,
        machines   : surface.runners.map((runner) => runner.def.id),
        rawHandlers: surface.raw.length,
      });
    }
  }

  /** Exposes application state that no single editor owns to the model. */
  state(term: Term, read: () => unknown, options: StateOptions = {}): this {
    this.model.bind(term, read, options.watched ?? false);
    return this;
  }

  /**
   * Declares a boolean state as a closed predicate over other state. The host computes it from
   * the predicate, and the checker may reason through it.
   */
  derive(term: Term, is: Pred): this {
    this.model.bind(term, () => evalPred(is, this.model.env));
    if (term.instanceOf !== undefined) {
      // a term of an instanced scope is recorded for each instance, read with it pinned
      this.instanceReaders.set(term, (id) => this.pinned(id, () => evalPred(is, this.model.env)));
    }
    this.model.define(term, is);
    return this;
  }

  /** Declares terms an input may change when its command refuses it. */
  refusalWrites(terms: readonly Term[]): this {
    this.model.refusalWrites.push(...terms);
    return this;
  }

  /** Binds a term that has one value for each instance, read for the instance in use. */
  bindInstance(term: Term, read: (instance: string) => unknown, watched: boolean) {
    this.instanceReaders.set(term, read);
    this.model.bind(
      term,
      () => {
        const id = this.reading ?? this.activeInstance;
        return id === undefined ? undefined : read(id);
      },
      watched
    );
  }

  /** Opens an instance of an instanced editor, as splitting an area does, and puts it in use. */
  openInstance(editor: Editor<CTX>, id: string): this {
    this.instances.set(id, editor);
    this.useInstance(id);
    return this;
  }

  /**
   * Puts an instance in use, so that the inputs that follow belong to it. While a gesture is in
   * progress the instance in use stays, and this returns false.
   */
  useInstance(id: string): boolean {
    const editor = this.instances.get(id);
    if (editor === undefined || this.owner() !== undefined) {
      return false;
    }
    this.active = editor;
    this.activeInstance = id;
    return true;
  }

  // runs `read` with the model's readers reading one instance
  private pinned<T>(id: string, read: () => T): T {
    const was = this.reading;
    this.reading = id;
    try {
      return read();
    } finally {
      this.reading = was;
    }
  }

  /**
   * Tells the watchers of a piece of state that it changed. A term with one value for each
   * instance is named as `path@<instance id>`: the instance given, else the one being read, else
   * the one in use.
   */
  notify(term: Term, instance?: string) {
    const id = instance ?? this.reading ?? this.activeInstance;
    this.notified.push(
      term.instanceOf === undefined || id === undefined ? term.path : `${term.path}@${id}`
    );
  }

  /** Adds an editor: declares its scope, lets it build, and records its keymap chain. */
  add(editor: Editor<CTX>): this {
    this.editors.push(editor);
    this.active ??= editor;
    this.model.addScope(editor.scope);
    if (editor.scope.instanced === true) {
      this.model.hostNotes.push(
        `instances: ${editor.scope.id} may be open several times; an input belongs to the instance in use, a popup of an instance is open only while it is in use, and the instance in use does not change while a gesture is in progress`
      );
    }
    editor.build(new EditorBuilder(this, editor));
    // a surface is declared once its editor is built, raw handlers and all
    for (const [node, surface] of this.surfaces) {
      if (surface.editor === editor) {
        this.syncSurface(node);
      }
    }

    const chain = editor.keymaps();
    const own = editor.ownKeys();
    this.chains.set(editor, chain);
    for (const spec of own === undefined ? chain : [...chain, own]) {
      this.registerKeymap(spec, editor.scope.id);
    }
    if (own !== undefined) {
      this.ownKeys.set(editor, own);
    }
    this.model.setChain({
      scope  : editor.scope.id,
      keymaps: chain.map((spec) => spec.id),
      ...(own === undefined ? {} : { handler: own.id }),
    });
    return this;
  }

  /** Sets the keymap tried after the active editor's own chain. */
  setScreenKeymap(spec: KeymapSpec<CTX>): this {
    this.screenKeymap = spec;
    this.model.addScope(scope("screen", "Screen", "header"));
    this.registerKeymap(spec, "screen");
    this.model.keyFallbacks = { ...this.model.keyFallbacks, screenKeymap: spec.id };
    return this;
  }

  /** Makes the key handler offer an unmatched key to every other editor's chain. */
  setTryOtherEditors(on: boolean): this {
    this.tryOtherEditors = on;
    this.model.keyFallbacks = { ...this.model.keyFallbacks, otherEditors: on };
    return this;
  }

  /** Answers why a tool would not run now, or undefined when it would. */
  refusal(def: ToolDef<CTX>): Refusal | undefined {
    if (def.requires !== undefined && !evalPred(def.requires, this.model.env)) {
      return { reason: def.refuse ?? `Requires: ${predText(def.requires)}.` };
    }
    const answer = def.canRun?.(this.ctx) ?? true;
    return answer === true ? undefined : answer;
  }

  private pointerFacts: ReadonlyMap<Term, unknown> = new Map();

  /** The machine that holds the input, if a gesture is in progress. */
  private owner(): { surface: Surface<CTX>; runner: MachineRunner<unknown> } | undefined {
    for (const surface of this.surfaces.values()) {
      const runner = surface.runners.find((candidate) => !candidate.idle);
      if (runner !== undefined) {
        return { surface, runner };
      }
    }
    return undefined;
  }

  // the controls whose presence depends on state, family members included, listed only while
  // their scope is shown; `own` picks those of one instanced scope, or of none
  private presentNodes(own: string | undefined): Map<string, boolean> {
    const present = new Map<string, boolean>();
    const mine = (scopeId: string) => instancedScope(this.model, scopeId) === own;
    for (const [id, node] of this.model.nodes) {
      if (node.present !== undefined && mine(node.scope) && this.isOpen(node.scope)) {
        present.set(id, this.isPresent(id));
      }
    }
    for (const family of this.families) {
      const members = this.model.env(family.members);
      const scopeId = family.prefix.slice(0, family.prefix.indexOf("/"));
      if (
        mine(scopeId) &&
        this.isOpen(scopeId) &&
        this.model.presenceOf(`${family.prefix}*`) !== undefined &&
        members instanceof Set
      ) {
        for (const member of members) {
          present.set(`${family.prefix}${String(member)}`, this.isPresent(`${family.prefix}*`));
        }
      }
    }
    return present;
  }

  // the answers of every command, or of those a host records in an instance of `scope`
  private answers(scope?: string): Map<string, CommandState> {
    const out = new Map<string, CommandState>();
    for (const def of this.tools.values()) {
      if (scope !== undefined && !ownAnswerCounts(this.model, def.id, scope)) {
        continue;
      }
      const refused = this.refusal(def);
      out.set(def.id, { enabled: refused === undefined, refusal: refused?.reason });
    }
    return out;
  }

  // the values of the terms that belong to one instance's scope
  private instanceValues(id: string, scopeId: string): Map<Term, unknown> {
    return new Map(
      [...this.instanceReaders]
        .filter(([term]) => term.instanceOf === scopeId)
        .map(([term, read]) => [term, copy(read(id))])
    );
  }

  private observe(): TraceState {
    // a machine of an instanced scope holds the input of the instance in use, named on its record
    const held = this.owner()?.runner.def.id;
    const instanced = held === undefined ? undefined : machineInstanceScope(this.model, held);
    const values = new Map<Term, unknown>();
    for (const binding of this.model.bindings.values()) {
      if (binding.term.instanceOf === undefined) {
        values.set(binding.term, copy(binding.read()));
      }
    }
    const enabled = new Map([...this.answers()].map(([id, state]) => [id, state.enabled]));
    const present = this.presentNodes(undefined);
    const instances = [...this.instances].map(([id, editor]) =>
      this.pinned(id, () => {
        const own = this.presentNodes(editor.scope.id);
        return {
          id,
          scope  : editor.scope.id,
          values : this.instanceValues(id, editor.scope.id),
          enabled: new Map(
            [...this.answers(editor.scope.id)].map(([command, state]) => [command, state.enabled])
          ),
          ...(own.size > 0 ? { present: own } : {}),
          ...(instanced !== undefined && id === this.activeInstance ? { owner: held } : {}),
        };
      })
    );
    return {
      values,
      enabled,
      focus: this.focus?.node,
      owner: instanced === undefined ? held : undefined,
      ...(present.size > 0 ? { present } : {}),
      ...(isInstanced(this.model) ? { instances } : {}),
      ...(this.activeInstance === undefined ? {} : { activeInstance: this.activeInstance }),
    };
  }

  /** Runs one dispatch and records it with the state on either side. */
  private record(input: string, body: () => Outcome): boolean {
    const before = this.observe();
    const scopeId = this.active?.scope.id;
    // the instance an input belongs to is the one in use when it arrived
    const instance = this.activeInstance;
    this.notified = [];
    const outcome = body();
    const waitingOn = this.running.map(({ def }) => ({ kind: "tool" as const, command: def.id }));
    this.trace.push({
      input,
      scope: scopeId,
      ...(instance === undefined ? {} : { instance }),
      ...outcome,
      before,
      after   : this.observe(),
      notified: this.notified,
      ...(waitingOn.length > 0 ? { settled: false, waitingOn } : {}),
    });
    return outcome.ran;
  }

  /** Lets every asynchronous tool still running finish, outside any input. */
  settle() {
    for (const { def, subject, instance } of this.running.splice(0)) {
      const was = this.activeInstance;
      this.activeInstance = instance ?? was;
      try {
        def.run(this.ctx, subject);
      } finally {
        this.activeInstance = was;
      }
    }
  }

  private exec(def: ToolDef<CTX>, takenBy: string, subject?: string): Outcome {
    const refused = this.refusal(def);
    if (refused === undefined && def.asynchronous === true) {
      this.running.push({ def, subject, instance: this.activeInstance });
    } else if (refused === undefined) {
      def.run(this.ctx, subject);
    }
    return { takenBy, command: def.id, ran: refused === undefined, refusal: refused?.reason };
  }

  /**
   * Runs a tool by a key binding or a control, then lets the tool start a machine as the host
   * notes say. The step, if a machine took one, is recorded with the tool's input.
   */
  private execStarting(def: ToolDef<CTX>, takenBy: string, subject?: string): Outcome {
    const ready = [...this.surfaces.values()]
      .filter((surface) => surface.editor === this.active)
      .flatMap((surface) => surface.runners)
      .filter((runner) => runner.idle && evalPred(runner.def.when ?? always, this.model.env));
    const outcome = this.exec(def, takenBy, subject);
    if (!outcome.ran) {
      return outcome;
    }
    const on = `command:${def.id}`;
    for (const runner of ready) {
      const index = runner.def.transitions.findIndex(
        (t, i) =>
          t.from === runner.state &&
          t.on === on &&
          rowProblem(runner.def, i) === undefined &&
          evalPred(t.when ?? always, this.model.env)
      );
      if (runner.idle && index >= 0) {
        return { ...outcome, step: runner.fire(index, undefined) };
      }
    }
    return outcome;
  }

  /** Fires a matched row and runs the command it names. */
  private fire(runner: MachineRunner<unknown>, index: number, event: unknown): Outcome {
    const step = runner.fire(index, event);
    const takenBy = `machine ${runner.def.id}`;
    const command = runner.def.transitions[index].command;
    const def = command === undefined ? undefined : this.tools.get(command);
    return def === undefined ? { takenBy, ran: true, step } : { ...this.exec(def, takenBy), step };
  }

  private matchIn(specs: readonly KeymapSpec<CTX>[], chord: string) {
    for (const spec of specs) {
      if (spec.when !== undefined && !evalPred(spec.when, this.model.env)) {
        continue;
      }
      for (const [bound, def] of spec.bindings) {
        if (normalizeChord(bound) === chord) {
          return { spec, def };
        }
      }
    }
    return undefined;
  }

  /** Dispatches a key in the order the class comment gives. */
  pressKey(chord: string): boolean {
    const name = normalizeChord(chord);
    return this.record(`key ${name}`, () => {
      if (this.focus !== undefined) {
        const field = this.focus;
        if (!field.key(name)) {
          this.focus = undefined;
        }
        return { takenBy: `field ${field.node}`, ran: true };
      }

      // a key pressed during a gesture sees the facts of the last pointer event
      const held = this.owner();
      if (held !== undefined) {
        const facts = this.pointerFacts;
        const env = (term: Term) => (facts.has(term) ? facts.get(term) : this.model.env(term));
        const index = held.runner.match(`key:${name}`, env);
        return index < 0
          ? { takenBy: `machine ${held.runner.def.id}`, ran: false, facts }
          : { ...this.fire(held.runner, index, undefined), facts };
      }

      const chains = [this.active === undefined ? [] : (this.chains.get(this.active) ?? [])];
      if (this.screenKeymap !== undefined) {
        chains.push([this.screenKeymap]);
      }
      if (this.tryOtherEditors) {
        for (const editor of this.editors) {
          if (editor !== this.active) {
            chains.push(this.chains.get(editor) ?? []);
          }
        }
      }
      const own = this.active === undefined ? undefined : this.ownKeys.get(this.active);
      for (const chain of own === undefined ? chains : [...chains, [own]]) {
        const match = this.matchIn(chain, name);
        if (match !== undefined) {
          return this.execStarting(match.def, `keymap ${match.spec.id}`);
        }
      }
      return { takenBy: "nothing", ran: false };
    });
  }

  /**
   * Sends a pointer event to a surface. A machine away from its initial state takes every
   * event. Otherwise the machines that apply are tried in order, then the raw handlers.
   */
  pointer(node: string, name: string, event?: unknown): boolean {
    return this.record(`pointer ${name} ${node}`, () => {
      const surface = this.surfaces.get(node);
      if (surface === undefined) {
        return { takenBy: "nothing", ran: false };
      }
      const facts = surface.facts(event);
      const env = (term: Term) => (facts.has(term) ? facts.get(term) : this.model.env(term));
      this.pointerFacts = facts;

      // a gesture under way on another surface holds the pointer here as well
      const elsewhere = this.owner();
      if (elsewhere !== undefined && elsewhere.surface !== surface) {
        return { takenBy: `machine ${elsewhere.runner.def.id}`, ran: false, facts };
      }

      const held = surface.runners.find((runner) => !runner.idle);
      const candidates =
        held !== undefined
          ? [held]
          : surface.runners.filter((runner) => evalPred(runner.def.when ?? always, env));
      for (const runner of candidates) {
        const index = runner.match(name, env);
        if (index >= 0) {
          return { ...this.fire(runner, index, event), facts };
        }
      }
      if (held !== undefined) {
        return { takenBy: `machine ${held.def.id}`, ran: false, facts };
      }
      if (surface.raw.some((handler) => handler(name, event))) {
        return { takenBy: `raw ${node}`, ran: true, facts };
      }
      return { takenBy: "nothing", ran: false, facts };
    });
  }

  /** Presses a control by its node id. */
  click(node: string): boolean {
    return this.record(`click ${node}`, () => {
      const field = this.fields.get(node);
      if (field !== undefined) {
        this.focus = field;
        return { takenBy: "focus", ran: true };
      }

      const popup = this.openers.get(node);
      if (popup !== undefined) {
        if (!this.openPopups.delete(popup)) {
          this.openPopups.add(popup);
        }
        return { takenBy: `opener ${node}`, ran: true };
      }

      const family = this.families.find((entry) => node.startsWith(entry.prefix));
      if (family !== undefined) {
        const member = node.slice(family.prefix.length);
        const members = this.model.env(family.members);
        // the element the id names is the one spelled as it, so a number id is found too
        const exists =
          members instanceof Set && spelledBy(members, member).length === 1 && this.isPresent(node);
        return exists && family.tool !== undefined
          ? this.execStarting(family.tool, `control ${node}`, member)
          : { takenBy: "nothing", ran: false };
      }

      const control = this.controls.get(node);
      if (control === undefined || !this.isOpen(control.scope) || !this.isPresent(node)) {
        return { takenBy: "nothing", ran: false };
      }
      const outcome = this.execStarting(control.tool, `control ${node}`);
      // a menu shuts once one of its rows is pressed
      this.openPopups.delete(control.scope);
      return outcome;
    });
  }

  /** Changes the value of a bound control, which writes its state with no command. */
  edit(node: string, value: unknown): boolean {
    return this.record(`edit ${node}`, () => {
      const write = this.boundControls.get(node);
      if (write === undefined) {
        return { takenBy: "nothing", ran: false };
      }
      write(value);
      return { takenBy: `control ${node}`, ran: true };
    });
  }

  /** Whether a control's presence condition holds now. One with none is always there. */
  private isPresent(node: string): boolean {
    const present = this.model.presenceOf(node);
    return present === undefined || evalPred(present, this.model.env);
  }

  // a popup of an instance is open only while that instance is in use
  private isOpen(scopeId: string): boolean {
    if (this.model.scopes.get(scopeId)?.kind !== "popup") {
      return true;
    }
    const elsewhere =
      this.reading !== undefined &&
      this.reading !== this.activeInstance &&
      instancedScope(this.model, scopeId) !== undefined;
    return this.openPopups.has(scopeId) && !elsewhere;
  }

  // the controls of one instanced scope, or of none, left out while their scope is not shown
  private nodeStates(own: string | undefined, commands: ReadonlyMap<string, CommandState>) {
    const nodes = new Map<string, NodeState>();
    for (const [id, node] of this.model.nodes) {
      if (instancedScope(this.model, node.scope) !== own || !this.isOpen(node.scope)) {
        continue;
      }
      const state = node.command === undefined ? undefined : commands.get(node.command);
      nodes.set(id, {
        present: this.isPresent(id),
        enabled: this.neverGreyed.has(id) || (state?.enabled ?? true),
        refusal: this.neverGreyed.has(id) ? undefined : state?.refusal,
      });
    }
    return nodes;
  }

  /** Takes one emission of live state. */
  snapshot(): Snapshot {
    const { values } = this.observe();
    const commands = this.answers();
    const nodes = this.nodeStates(undefined, commands);
    const openScopes = [...this.model.scopes.keys()].filter(
      (id) => this.isOpen(id) && instancedScope(this.model, id) === undefined
    );
    const instances = [...this.instances].map(([id, editor]) =>
      this.pinned(id, () => {
        const answers = this.answers(editor.scope.id);
        return {
          id,
          scope     : editor.scope.id,
          values    : this.instanceValues(id, editor.scope.id),
          nodes     : this.nodeStates(editor.scope.id, this.answers()),
          commands  : answers,
          openScopes: [...this.model.scopes.keys()].filter(
            (scopeId) =>
              instancedScope(this.model, scopeId) === editor.scope.id && this.isOpen(scopeId)
          ),
        };
      })
    );
    return {
      values,
      commands,
      nodes,
      openScopes,
      activeScope: this.active?.scope.id,
      ...(isInstanced(this.model) ? { instances } : {}),
      ...(this.activeInstance === undefined ? {} : { activeInstance: this.activeInstance }),
    };
  }
}
