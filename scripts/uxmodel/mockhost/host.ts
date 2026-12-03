import { normalizeChord } from "../check";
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
} from "../model";
import { evalPred, predText, type Pred, type Term } from "../predicate";
import { type Kind } from "../types";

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
  readonly run: (ctx: CTX) => void;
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

export interface ToolOptions {
  /** Tells two controls for one command apart within a scope. */
  readonly as?: string;
  /** Names the state the control acts on. It is recorded beside the key and is not part of it. */
  readonly on?: Term;
}

/** Builds the controls of one scope. Each call makes a working control and records its node. */
export class Bar<CTX> {
  constructor(
    private readonly app: App<CTX>,
    private readonly scopeId: string,
    private readonly role: string,
    private readonly via: "button" | "menu"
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
    });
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
  readonly state: Readonly<Record<string, Term>>;
  readonly actions: Readonly<Record<string, ToolDef<CTX>>>;
}

/** What an editor uses, while it builds, to describe itself and install its behaviour. */
export class EditorBuilder<CTX> {
  constructor(
    private readonly app: App<CTX>,
    private readonly editor: Editor<CTX>
  ) {}

  /** Exposes a piece of the editor's state to the model under a declared name. */
  state(term: Term, read: () => unknown, watched = false): this {
    this.app.model.bind(term, read, watched);
    return this;
  }

  /** The editor's own strip of buttons. */
  toolbar(): Bar<CTX> {
    return new Bar(this.app, this.editor.scope.id, "tool-button", "button");
  }

  /** Adds a menu. It is a popup scope of its own, opened by a control in the editor. */
  menu(id: string, title: string): Bar<CTX> {
    const popup = scope(`${this.editor.scope.id}.menu.${id}`, title, "popup", this.editor.scope.id);
    this.app.model.addScope(popup);
    this.app.model.addNode({
      scope: this.editor.scope.id,
      key  : `open:${popup.id}`,
      roles: ["menu-opener"],
      label: title,
    });
    return new Bar(this.app, popup.id, "menu-row", "menu");
  }

  /** Adds a text input to the editor. */
  textField(id: string, label: string): TextField {
    const node = { scope: this.editor.scope.id, key: `field:${id}` };
    this.app.model.addNode({ ...node, roles: ["text-input"], label });
    const field = new TextField(nodeId(node));
    this.app.fields.set(field.node, field);
    return field;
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
      args : { kind: options.kind },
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

  /** The keymaps the global key handler tries for this editor, first to last. */
  keymaps(): KeymapSpec<CTX>[] {
    return [];
  }

  abstract build(ux: EditorBuilder<CTX>): void;
}

/** What the host did with one input, kept so that a test or a checker can read it back. */
export interface TraceEvent {
  readonly input: string;
  /** The part of the dispatch that took the input. */
  readonly takenBy: string;
  readonly command?: string;
  readonly ran: boolean;
  readonly refusal?: string;
}

/**
 * A headless stand-in for path.ux. It owns the editors, runs tools, and dispatches keys the way
 * path.ux does: a focused text field first, then one global handler over the active editor's
 * keymaps.
 */
export class App<CTX> {
  readonly model = new Model();
  readonly editors: Editor<CTX>[] = [];
  readonly tools = new Map<string, ToolDef<CTX>>();
  readonly controls = new Map<string, { scope: string; tool: ToolDef<CTX> }>();
  readonly fields = new Map<string, TextField>();
  readonly openPopups = new Set<string>();
  readonly trace: TraceEvent[] = [];
  active?: Editor<CTX>;
  focus?: TextField;
  private screenKeymap?: KeymapSpec<CTX>;
  private tryOtherEditors = false;

  constructor(readonly ctx: CTX) {}

  registerTool(def: ToolDef<CTX>) {
    this.tools.set(def.id, def);
    this.model.addCommand({
      id      : def.id,
      name    : def.name,
      requires: def.requires,
      opaque  : def.canRun !== undefined,
      reads   : def.reads ?? [],
      note    : def.note,
    });
  }

  private registerKeymap(spec: KeymapSpec<CTX>, scopeId: string) {
    this.model.addKeymap({
      id      : spec.id,
      when    : spec.when,
      bindings: spec.bindings.map(([chord, def]) => ({ chord, command: def.id })),
    });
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

  /** Exposes application state that no single editor owns to the model. */
  state(term: Term, read: () => unknown, watched = false): this {
    this.model.bind(term, read, watched);
    return this;
  }

  /** Adds an editor: declares its scope, lets it build, and records its keymap chain. */
  add(editor: Editor<CTX>): this {
    this.editors.push(editor);
    this.active ??= editor;
    this.model.addScope(editor.scope);
    editor.build(new EditorBuilder(this, editor));

    const chain = editor.keymaps();
    for (const spec of chain) {
      this.registerKeymap(spec, editor.scope.id);
    }
    this.model.setChain({ scope: editor.scope.id, keymaps: chain.map((spec) => spec.id) });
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

  private exec(def: ToolDef<CTX>, input: string, takenBy: string): boolean {
    const refused = this.refusal(def);
    if (refused === undefined) {
      def.run(this.ctx);
    }
    this.trace.push({
      input,
      takenBy,
      command: def.id,
      ran    : refused === undefined,
      refusal: refused?.reason,
    });
    return refused === undefined;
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

  /**
   * Dispatches a key. A focused text field takes it outright. Otherwise the first matching
   * binding wins, tried over the active editor's chain, then the screen keymap, then the other
   * editors when that fallback is on.
   */
  pressKey(chord: string): boolean {
    const name = normalizeChord(chord);
    const input = `key ${name}`;

    if (this.focus !== undefined) {
      const field = this.focus;
      if (!field.key(name)) {
        this.focus = undefined;
      }
      this.trace.push({ input, takenBy: `field ${field.node}`, ran: true });
      return true;
    }

    const chains: KeymapSpec<CTX>[][] = [this.active?.keymaps() ?? []];
    if (this.screenKeymap !== undefined) {
      chains.push([this.screenKeymap]);
    }
    if (this.tryOtherEditors) {
      for (const editor of this.editors) {
        if (editor !== this.active) {
          chains.push(editor.keymaps());
        }
      }
    }

    for (const chain of chains) {
      const match = this.matchIn(chain, name);
      if (match !== undefined) {
        return this.exec(match.def, input, `keymap ${match.spec.id}`);
      }
    }
    this.trace.push({ input, takenBy: "nothing", ran: false });
    return false;
  }

  /** Presses a control by its node id. */
  click(node: string): boolean {
    const input = `click ${node}`;
    const field = this.fields.get(node);
    if (field !== undefined) {
      this.focus = field;
      this.trace.push({ input, takenBy: "focus", ran: true });
      return true;
    }
    const control = this.controls.get(node);
    if (control === undefined || !this.isOpen(control.scope)) {
      this.trace.push({ input, takenBy: "nothing", ran: false });
      return false;
    }
    return this.exec(control.tool, input, `control ${node}`);
  }

  openPopup(scopeId: string) {
    this.openPopups.add(scopeId);
  }

  closePopup(scopeId: string) {
    this.openPopups.delete(scopeId);
  }

  private isOpen(scopeId: string): boolean {
    return this.model.scopes.get(scopeId)?.kind !== "popup" || this.openPopups.has(scopeId);
  }

  /** Takes one emission of live state. */
  snapshot(): Snapshot {
    const values = new Map<Term, unknown>();
    for (const binding of this.model.bindings.values()) {
      values.set(binding.term, binding.read());
    }

    const commands = new Map<string, CommandState>();
    for (const def of this.tools.values()) {
      const refused = this.refusal(def);
      commands.set(def.id, { enabled: refused === undefined, refusal: refused?.reason });
    }

    const nodes = new Map<string, NodeState>();
    for (const [id, node] of this.model.nodes) {
      const present = this.isOpen(node.scope);
      const state = node.command === undefined ? undefined : commands.get(node.command);
      nodes.set(id, {
        present,
        enabled: state?.enabled ?? true,
        refusal: state?.refusal,
      });
    }

    const openScopes = [...this.model.scopes.keys()].filter((id) => this.isOpen(id));
    return { values, commands, nodes, openScopes, activeScope: this.active?.scope.id };
  }
}
