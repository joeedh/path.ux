import { normalizeChord } from "../keys";
import { MachineRunner, rowProblem, type MachineDef } from "../machine";
import {
  commandKey,
  Model,
  nodeId,
  scope,
  type CommandState,
  type NodeState,
  type ProtocolDef,
  type Rule,
  type ScopeDef,
  type Snapshot,
  type Waiver,
} from "../model";
import { always, evalPred, predText, type Pred, type Term } from "../predicate";
import { spelledBy } from "../presence";
import { type TraceEvent, type TraceState } from "../trace";
import { type Kind, type StateType } from "../types";

export interface Refusal {
  readonly reason: string;
}

/** A command as an application writes it. The host runs it; the model records the rest. */
export interface ToolDef<CTX> {
  readonly id: string;
  readonly name: string;
  /** A closed precondition. The host refuses the tool whenever it is false. */
  readonly requires?: Pred;
  /** The sentence shown when `requires` is false. */
  readonly refuse?: string;
  /** An availability check in code. The model can see only the reads declared for it. */
  readonly canRun?: (ctx: CTX) => true | Refusal;
  readonly reads?: readonly Term[];
  /** The state the tool may change. A trace is checked against it. */
  readonly writes?: readonly Term[];
  readonly undoable?: boolean;
  readonly asynchronous?: boolean;
  /** Runs the tool. A press on a member of a node family passes the member's id. */
  readonly run: (ctx: CTX, subject?: string) => void;
  readonly note?: string;
}

export function tool<CTX>(def: ToolDef<CTX>): ToolDef<CTX> {
  return def;
}

export interface KeymapSpec<CTX> {
  readonly id: string;
  readonly when?: Pred;
  readonly bindings: readonly (readonly [string, ToolDef<CTX>])[];
}

export function keymap<CTX>(
  id: string,
  bindings: readonly (readonly [string, ToolDef<CTX>])[],
  when?: Pred
): KeymapSpec<CTX> {
  return { id, bindings, when };
}

/** A text input. While it has focus it takes every key, and the keymaps see none. */
export class TextField {
  value = "";
  constructor(readonly node: string) {}

  /** Takes a key and reports whether the field keeps its focus afterwards. */
  key(chord: string): boolean {
    const name = normalizeChord(chord);
    if (name === "Escape" || name === "Enter") {
      return false;
    }
    if (name === "Backspace") {
      this.value = this.value.slice(0, -1);
    } else if (name.length === 1) {
      this.value += name.toLowerCase();
    }
    return true;
  }
}

export interface StateOptions {
  /** True when the application tells the host each time the state changes. */
  readonly watched?: boolean;
}

export interface SizeOptions {
  /** The shorter side of the area of each control that takes a press, in CSS pixels. */
  readonly size?: number;
}

export interface ToolOptions {
  /** Tells two controls for one command apart within a scope. */
  readonly as?: string;
  /** Names the state the control acts on. It is recorded beside the key and is not part of it. */
  readonly on?: Term;
  /** The control exists only in the states where this holds. */
  readonly present?: Pred;
  /** A dishonest host: the control is drawn enabled whatever its tool answers. */
  readonly neverGreyed?: boolean;
}

export interface MenuOptions extends SizeOptions {
  /** The menu's opener exists only in the states where this holds. An open menu stays open. */
  readonly present?: Pred;
}

export interface ItemsOptions extends SizeOptions {
  /** Every member's control exists only in the states where this holds. */
  readonly present?: Pred;
}

interface Control<CTX> {
  readonly scope: string;
  readonly tool: ToolDef<CTX>;
}

/** Builds the controls of one scope. Each call makes a working control and records its node. */
export class Bar<CTX> {
  constructor(
    private readonly app: App<CTX>,
    private readonly scopeId: string,
    private readonly role: string,
    private readonly via: "button" | "menu",
    private readonly size: number
  ) {}

  /** Adds a control that runs a tool, and that disables itself while the tool refuses. */
  tool(def: ToolDef<CTX>, options: ToolOptions = {}): this {
    const key = commandKey(def.id, options.as);
    const node = { scope: this.scopeId, key };
    this.app.registerTool(def);
    this.app.model.addNode({
      ...node,
      roles  : [this.role],
      command: def.id,
      subject: options.on?.path,
      label  : def.name,
      size   : this.size,
      ...(options.present === undefined ? {} : { present: options.present }),
    });
    if (options.neverGreyed === true) {
      this.app.neverGreyed.add(nodeId(node));
    }
    this.app.model.addRoute({
      command: def.id,
      via    : this.via,
      scope  : this.scopeId,
      node   : nodeId(node),
    });
    this.app.controls.set(nodeId(node), { scope: this.scopeId, tool: def });
    return this;
  }
}

export interface ImplementOptions<CTX> {
  readonly kind?: Kind;
  /** The types of the slots whose type the claim chooses, by slot name. */
  readonly types?: Readonly<Record<string, StateType>>;
  readonly state: Readonly<Record<string, Term>>;
  readonly actions: Readonly<Record<string, ToolDef<CTX>>>;
  /** Tells two claims of one protocol in one editor apart. */
  readonly as?: string;
}

/** The handlers a machine's rows name, each given the event the application passed in. */
export type Handlers<E> = Readonly<Record<string, (event: E) => void>>;

export interface SurfaceOptions<E> {
  /** Computes the facts of one pointer event, which the guards of the machines read. */
  readonly facts: (event: E) => ReadonlyMap<Term, unknown>;
  /** The machines that may take the pointer, first to last, each with its handlers. */
  readonly machines: readonly (readonly [MachineDef, Handlers<E>])[];
}

interface Surface<CTX> {
  readonly node: string;
  readonly editor: Editor<CTX>;
  readonly facts: (event: unknown) => ReadonlyMap<Term, unknown>;
  readonly runners: MachineRunner<unknown>[];
  readonly raw: ((name: string, event: unknown) => boolean)[];
}

interface Family<CTX> {
  readonly prefix: string;
  readonly members: Term;
  readonly tool?: ToolDef<CTX>;
}

/** What an editor uses, while it builds, to describe itself and install its behaviour. */
export class EditorBuilder<CTX> {
  constructor(
    private readonly app: App<CTX>,
    private readonly editor: Editor<CTX>
  ) {}

  /** The application context that tools and handlers act on. */
  get ctx(): CTX {
    return this.app.ctx;
  }

  /** Exposes a piece of the editor's state to the model under a declared name. */
  state(term: Term, read: () => unknown, options: StateOptions = {}): this {
    this.app.model.bind(term, read, options.watched ?? false);
    return this;
  }

  /** Exempts one subject from one rule, and says why. */
  waive(waiver: Waiver): this {
    this.app.model.waive(waiver);
    return this;
  }

  /** The editor's own strip of buttons. */
  toolbar(options: SizeOptions = {}): Bar<CTX> {
    return new Bar(this.app, this.editor.scope.id, "tool-button", "button", options.size ?? 28);
  }

  /** Adds a menu. It is a popup scope of its own, opened by a control in the editor. */
  menu(id: string, title: string, options: MenuOptions = {}): Bar<CTX> {
    const size = options.size ?? 24;
    const popup = scope(`${this.editor.scope.id}.menu.${id}`, title, "popup", this.editor.scope.id);
    const opener = { scope: this.editor.scope.id, key: `open:${popup.id}` };
    this.app.model.addScope(popup);
    this.app.model.addNode({
      ...opener,
      roles: ["menu-opener"],
      label: title,
      opens: popup.id,
      size,
      ...(options.present === undefined ? {} : { present: options.present }),
    });
    this.app.openers.set(nodeId(opener), popup.id);
    return new Bar(this.app, popup.id, "menu-row", "menu", size);
  }

  /** Adds a text input to the editor. */
  textField(id: string, label: string, options: SizeOptions & { role?: string } = {}): TextField {
    const node = { scope: this.editor.scope.id, key: `field:${id}` };
    const roles = options.role === undefined ? ["text-input"] : ["text-input", options.role];
    this.app.model.addNode({ ...node, roles, label, size: options.size ?? 24 });
    const field = new TextField(nodeId(node));
    this.app.fields.set(field.node, field);
    return field;
  }

  /**
   * Adds a control bound to state. It writes that state itself when the user changes it, runs no
   * command, and is no route to one. A control that keeps two terms consistent names both.
   */
  bound(
    id: string,
    writes: Term | readonly Term[],
    write: (value: unknown) => void,
    options: SizeOptions = {}
  ): string {
    const node = { scope: this.editor.scope.id, key: `prop:${id}` };
    this.app.model.addNode({
      ...node,
      roles : ["bound-control"],
      writes: "path" in writes ? [writes] : writes,
      size  : options.size ?? 24,
    });
    this.app.boundControls.set(nodeId(node), write);
    return nodeId(node);
  }

  /**
   * Adds a region that takes pointer input. Every way the region responds is a declared
   * machine, and a row that runs a command is recorded as a gesture route to it.
   */
  surface<E>(id: string, options: SurfaceOptions<E>): string {
    const node = { scope: this.editor.scope.id, key: `surface:${id}` };
    const name = nodeId(node);
    this.app.model.addNode({ ...node, roles: ["pointer-surface"] });

    const runners: MachineRunner<unknown>[] = [];
    for (const [def, handlers] of options.machines) {
      this.app.model.addMachine(def);
      runners.push(new MachineRunner(def, handlers as Handlers<unknown>, name));
      for (const t of def.transitions) {
        if (t.command !== undefined) {
          this.app.model.addRoute({
            command: t.command,
            via    : "gesture",
            scope  : this.editor.scope.id,
            node   : name,
            machine: def.id,
          });
        }
        if (t.does !== undefined && handlers[t.does] === undefined) {
          this.app.model.report(`machine ${def.id} names the missing handler ${t.does}`, {
            dropped : true,
            concerns: [`machine:${def.id}`],
          });
        }
      }
    }
    this.app.surfaces.set(name, {
      node  : name,
      editor: this.editor,
      facts : options.facts as (event: unknown) => ReadonlyMap<Term, unknown>,
      runners,
      raw: [],
    });
    return name;
  }

  /**
   * Installs a pointer handler written as plain code. The model learns only that it exists. It
   * runs after the declared machines, and returns true when it took the event.
   */
  rawPointer<E>(surface: string, handler: (name: string, event: E) => boolean): this {
    this.app.surfaces.get(surface)?.raw.push(handler as (name: string, event: unknown) => boolean);
    return this;
  }

  /**
   * Adds one control for each member of a set in state, such as the rows of a list. A press on
   * a member runs the tool with the member's id.
   */
  items(of: Kind, members: Term, click?: ToolDef<CTX>, options: ItemsOptions = {}): this {
    const pattern = `item:${of.name}/*`;
    if (click !== undefined) {
      this.app.registerTool(click);
      this.app.model.addRoute({
        command: click.id,
        via    : "button",
        scope  : this.editor.scope.id,
        node   : `${this.editor.scope.id}/${pattern}`,
      });
    }
    this.app.model.addKind(of);
    this.app.model.addFamily({
      scope: this.editor.scope.id,
      pattern,
      roles: ["item"],
      members,
      command: click?.id,
      size   : options.size ?? 22,
      ...(options.present === undefined ? {} : { present: options.present }),
    });
    this.app.families.push({
      prefix: `${this.editor.scope.id}/${pattern.slice(0, -1)}`,
      members,
      tool: click,
    });
    return this;
  }

  /** Claims a protocol for this editor. The checker verifies the claim. */
  implement(protocol: ProtocolDef, options: ImplementOptions<CTX>): this {
    const actions: Record<string, string> = {};
    for (const [name, def] of Object.entries(options.actions)) {
      this.app.registerTool(def);
      actions[name] = def.id;
    }
    if (options.kind !== undefined) {
      this.app.model.addKind(options.kind);
    }
    this.app.model.implement({
      protocol,
      scope: this.editor.scope.id,
      as   : options.as,
      args : { kind: options.kind, types: options.types },
      state: options.state,
      actions,
    });
    return this;
  }

  /** States a guarantee about this editor that the checker must hold it to. */
  guarantee(rule: Rule): this {
    this.app.model.guarantee(rule);
    return this;
  }
}

export abstract class Editor<CTX> {
  abstract readonly scope: ScopeDef;

  /** The keymaps the global key handler tries for this editor, first to last. Read once. */
  keymaps(): KeymapSpec<CTX>[] {
    return [];
  }

  /**
   * The keys this editor's own key handler takes, which the host offers a key after every
   * keymap and fallback declined it, while the editor is active. Read once.
   */
  ownKeys(): KeymapSpec<CTX> | undefined {
    return undefined;
  }

  abstract build(ux: EditorBuilder<CTX>): void;
}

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
  private readonly keymapSpecs = new Map<string, KeymapSpec<CTX>>();
  private readonly chains = new Map<Editor<CTX>, KeymapSpec<CTX>[]>();
  private readonly ownKeys = new Map<Editor<CTX>, KeymapSpec<CTX>>();
  private screenKeymap?: KeymapSpec<CTX>;
  private tryOtherEditors = false;
  private notified: string[] = [];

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
    this.model.define(term, is);
    return this;
  }

  /** Tells the watchers of a piece of state that it changed. */
  notify(term: Term) {
    this.notified.push(term.path);
  }

  /** Adds an editor: declares its scope, lets it build, and records its keymap chain. */
  add(editor: Editor<CTX>): this {
    this.editors.push(editor);
    this.active ??= editor;
    this.model.addScope(editor.scope);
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

  private observe(): TraceState {
    const values = new Map<Term, unknown>();
    for (const binding of this.model.bindings.values()) {
      values.set(binding.term, copy(binding.read()));
    }
    const enabled = new Map<string, boolean>();
    for (const def of this.tools.values()) {
      enabled.set(def.id, this.refusal(def) === undefined);
    }
    // the controls whose presence depends on state, family members included, listed only while
    // their scope is shown
    const present = new Map<string, boolean>();
    for (const [id, node] of this.model.nodes) {
      if (node.present !== undefined && this.isOpen(node.scope)) {
        present.set(id, this.isPresent(id));
      }
    }
    for (const family of this.families) {
      const members = this.model.env(family.members);
      const shown = this.isOpen(family.prefix.slice(0, family.prefix.indexOf("/")));
      if (
        shown &&
        this.model.presenceOf(`${family.prefix}*`) !== undefined &&
        members instanceof Set
      ) {
        for (const member of members) {
          present.set(`${family.prefix}${String(member)}`, this.isPresent(`${family.prefix}*`));
        }
      }
    }
    return {
      values,
      enabled,
      focus: this.focus?.node,
      owner: this.owner()?.runner.def.id,
      ...(present.size > 0 ? { present } : {}),
    };
  }

  /** Runs one dispatch and records it with the state on either side. */
  private record(input: string, body: () => Outcome): boolean {
    const before = this.observe();
    const scopeId = this.active?.scope.id;
    this.notified = [];
    const outcome = body();
    this.trace.push({
      input,
      scope: scopeId,
      ...outcome,
      before,
      after   : this.observe(),
      notified: this.notified,
    });
    return outcome.ran;
  }

  private exec(def: ToolDef<CTX>, takenBy: string, subject?: string): Outcome {
    const refused = this.refusal(def);
    if (refused === undefined) {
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

  private isOpen(scopeId: string): boolean {
    return this.model.scopes.get(scopeId)?.kind !== "popup" || this.openPopups.has(scopeId);
  }

  /** Takes one emission of live state. */
  snapshot(): Snapshot {
    const { values } = this.observe();

    const commands = new Map<string, CommandState>();
    for (const def of this.tools.values()) {
      const refused = this.refusal(def);
      commands.set(def.id, { enabled: refused === undefined, refusal: refused?.reason });
    }

    // a control is left out while its scope is not shown, as in a closed popup
    const nodes = new Map<string, NodeState>();
    for (const [id, node] of this.model.nodes) {
      if (!this.isOpen(node.scope)) {
        continue;
      }
      const state = node.command === undefined ? undefined : commands.get(node.command);
      nodes.set(id, {
        present: this.isPresent(id),
        enabled: this.neverGreyed.has(id) || (state?.enabled ?? true),
        refusal: this.neverGreyed.has(id) ? undefined : state?.refusal,
      });
    }

    const openScopes = [...this.model.scopes.keys()].filter((id) => this.isOpen(id));
    return { values, commands, nodes, openScopes, activeScope: this.active?.scope.id };
  }
}
