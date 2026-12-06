import { normalizeChord } from "../keys";
import { MachineRunner, type MachineDef } from "../machine";
import {
  commandKey,
  nodeId,
  scope,
  type ProtocolDef,
  type Rule,
  type ScopeDef,
  type Waiver,
} from "../model";
import { type Pred, type Term } from "../predicate";
import { type Kind, type StateType } from "../types";
import type { App } from "./host";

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
  /**
   * True when the tool finishes later. The mock host then runs it at `settle`, and records every
   * input until then as not settled.
   */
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

export interface Control<CTX> {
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

export interface Surface<CTX> {
  readonly node: string;
  readonly editor: Editor<CTX>;
  readonly facts: (event: unknown) => ReadonlyMap<Term, unknown>;
  readonly runners: MachineRunner<unknown>[];
  readonly raw: ((name: string, event: unknown) => boolean)[];
}

export interface Family<CTX> {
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

  /**
   * Exposes state that each instance of this editor holds a value of, read for one instance by
   * its id. The term names the editor's scope as the one it belongs to.
   */
  instanceState(term: Term, read: (instance: string) => unknown, options: StateOptions = {}): this {
    this.app.bindInstance(term, read, options.watched ?? false);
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
