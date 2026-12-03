import { type Pred, type Term } from "./predicate";
import { type Kind, type StateType } from "./types";

/** The ways a user can invoke a command. */
export type Via = "hotkey" | "menu" | "button" | "gesture" | "search";

/**
 * A place that holds controls. Scopes come from a declared list and are not derived from the
 * widget tree.
 */
export interface ScopeDef {
  readonly id: string;
  readonly title: string;
  readonly kind: "editor" | "header" | "popup";
  /** A popup names the scope that holds the control which opens it. */
  readonly parent?: string;
}

export function scope(
  id: string,
  title: string,
  kind: ScopeDef["kind"] = "editor",
  parent?: string
): ScopeDef {
  return { id, title, kind, parent };
}

/** What the model records about a command. Running it stays with the host. */
export interface CommandDef {
  readonly id: string;
  readonly name: string;
  /** A closed precondition. The host derives the command's refusal from it. */
  readonly requires?: Pred;
  /** True when the host decides availability in code the model cannot read. */
  readonly opaque: boolean;
  /** The state an opaque availability check says it reads. */
  readonly reads: readonly Term[];
  readonly note?: string;
}

/** A control or a row: something in a scope that a user can point at. */
export interface NodeDef {
  readonly scope: string;
  /** Says what the control does, as `cmd:<command id>` plus an optional `#discriminator`. */
  readonly key: string;
  readonly roles: readonly string[];
  readonly command?: string;
  /** The state the control acts on, kept out of the key. */
  readonly subject?: string;
  readonly label?: string;
  readonly note?: string;
}

export function nodeId(node: Pick<NodeDef, "scope" | "key">): string {
  return `${node.scope}/${node.key}`;
}

export function commandKey(command: string, discriminator?: string): string {
  return discriminator === undefined ? `cmd:${command}` : `cmd:${command}#${discriminator}`;
}

export interface RouteDef {
  readonly command: string;
  readonly via: Via;
  /** The scope the route is reachable from. */
  readonly scope: string;
  /** The node id, for a button or a menu row. */
  readonly node?: string;
  /** The key chord and its keymap, for a hotkey. */
  readonly chord?: string;
  readonly keymap?: string;
}

export interface KeyBinding {
  readonly chord: string;
  readonly command: string;
}

export interface KeymapDef {
  readonly id: string;
  /** The keymap takes part in dispatch only while this holds. */
  readonly when?: Pred;
  readonly bindings: readonly KeyBinding[];
}

/**
 * The keymaps the global key handler tries for one editor, in order. The screen keymap and the
 * handler's fallbacks follow this list and are recorded once on the model.
 */
export interface KeyChainDef {
  readonly scope: string;
  readonly keymaps: readonly string[];
}

export interface ProtocolSlot {
  readonly type: (args: ProtocolArgs) => StateType;
  readonly required: boolean;
}

export interface ProtocolAction {
  /** A command bound to this action needs a route by at least one of these. */
  readonly anyOf: readonly Via[];
  readonly required: boolean;
  readonly why: string;
}

export interface ProtocolArgs {
  readonly kind?: Kind;
}

/** A contract an editor claims. Its obligations are expanded into rules and checked. */
export interface ProtocolDef {
  readonly name: string;
  readonly slots: Readonly<Record<string, ProtocolSlot>>;
  readonly actions: Readonly<Record<string, ProtocolAction>>;
  /** Further obligations over the state and actions an implementation bound. */
  readonly rules?: (impl: Implementation) => readonly Rule[];
}

export interface Implementation {
  readonly protocol: ProtocolDef;
  readonly scope: string;
  readonly args: ProtocolArgs;
  readonly state: Readonly<Record<string, Term>>;
  readonly actions: Readonly<Record<string, string>>;
}

export type CommandSelector =
  { readonly ids: readonly string[] } | { readonly all: true; readonly except?: readonly string[] };

/** A lint rule, held as data so that a rule set can be printed, compared and transformed. */
export type Rule =
  | {
      readonly kind: "route";
      readonly id: string;
      readonly why: string;
      readonly commands: CommandSelector;
      readonly anyOf: readonly Via[];
    }
  | {
      readonly kind: "enabled";
      readonly id: string;
      readonly why: string;
      readonly command: string;
      readonly when: Pred;
      /** True requires the command to be enabled while `when` holds; false forbids it. */
      readonly expect: boolean;
    }
  | { readonly kind: "invariant"; readonly id: string; readonly why: string; readonly holds: Pred }
  | { readonly kind: "unique-keys"; readonly id: string; readonly why: string }
  | { readonly kind: "no-dead-bindings"; readonly id: string; readonly why: string }
  | {
      readonly kind: "consistent-chords";
      readonly id: string;
      readonly why: string;
      readonly protocol: string;
      readonly action: string;
    }
  | { readonly kind: "valid-state"; readonly id: string; readonly why: string };

/** Reads one piece of live state for a snapshot. */
export interface Binding {
  readonly term: Term;
  readonly read: () => unknown;
  /** False when nothing signals a change, so that a consumer has to poll. */
  readonly watched: boolean;
}

/** The fallbacks the global key handler runs after an editor's own chain. */
export interface KeyFallbacks {
  /** The id of the keymap tried after every editor chain. */
  readonly screenKeymap?: string;
  /** True when a key that nothing matched is offered to every other editor's chain. */
  readonly otherEditors: boolean;
}

/**
 * Everything a host declared about its UX. A model holds descriptions only: it runs no command
 * and reads state only through the bindings a host registered.
 */
export class Model {
  readonly kinds = new Map<string, Kind>();
  readonly scopes = new Map<string, ScopeDef>();
  readonly terms = new Map<string, Term>();
  readonly bindings = new Map<Term, Binding>();
  readonly commands = new Map<string, CommandDef>();
  readonly nodes = new Map<string, NodeDef>();
  readonly routes: RouteDef[] = [];
  readonly keymaps = new Map<string, KeymapDef>();
  readonly chains = new Map<string, KeyChainDef>();
  readonly implementations: Implementation[] = [];
  /** Guarantees the application states about itself, next to the code they constrain. */
  readonly guarantees: Rule[] = [];
  /** Every problem met while registering, such as a key used twice in one scope. */
  readonly problems: string[] = [];
  keyFallbacks: KeyFallbacks = { otherEditors: false };

  addKind(k: Kind) {
    this.kinds.set(k.name, k);
  }

  addScope(def: ScopeDef) {
    this.scopes.set(def.id, def);
  }

  addTerm(term: Term) {
    const known = this.terms.get(term.path);
    if (known !== undefined && known !== term) {
      this.problems.push(`two different state declarations share the path ${term.path}`);
    }
    this.terms.set(term.path, term);
  }

  bind(term: Term, read: () => unknown, watched = false) {
    this.addTerm(term);
    this.bindings.set(term, { term, read, watched });
  }

  addCommand(def: CommandDef) {
    this.commands.set(def.id, def);
    for (const term of def.reads) {
      this.addTerm(term);
    }
  }

  addNode(def: NodeDef) {
    const id = nodeId(def);
    if (!this.scopes.has(def.scope)) {
      this.problems.push(`node ${id} names the undeclared scope ${def.scope}`);
    }
    if (this.nodes.has(id)) {
      this.problems.push(`the key ${def.key} appears twice in the scope ${def.scope}`);
    }
    this.nodes.set(id, def);
  }

  addRoute(route: RouteDef) {
    this.routes.push(route);
  }

  addKeymap(def: KeymapDef) {
    this.keymaps.set(def.id, def);
  }

  setChain(def: KeyChainDef) {
    this.chains.set(def.scope, def);
  }

  implement(impl: Implementation) {
    this.implementations.push(impl);
    for (const term of Object.values(impl.state)) {
      this.addTerm(term);
    }
  }

  guarantee(rule: Rule) {
    this.guarantees.push(rule);
  }

  routesTo(command: string): RouteDef[] {
    return this.routes.filter((route) => route.command === command);
  }

  /** Reads a term through its binding, for the predicate evaluator. */
  readonly env = (term: Term): unknown => this.bindings.get(term)?.read();
}

/** The live state of one node at the moment a snapshot was taken. */
export interface NodeState {
  /** False when the node's scope is closed or the control is not drawn. */
  readonly present: boolean;
  readonly enabled: boolean;
  readonly refusal?: string;
}

/** Whether a command would run at the moment a snapshot was taken. */
export interface CommandState {
  readonly enabled: boolean;
  readonly refusal?: string;
}

/** One emission of live state. */
export interface Snapshot {
  readonly values: ReadonlyMap<Term, unknown>;
  readonly commands: ReadonlyMap<string, CommandState>;
  readonly nodes: ReadonlyMap<string, NodeState>;
  readonly openScopes: readonly string[];
  readonly activeScope?: string;
}
