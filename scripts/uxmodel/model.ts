import { rowProblem, transitionText, type MachineDef } from "./machine";
import { type Pred, type Term } from "./predicate";
import { type TraceEvent } from "./trace";
import { sameShape } from "./same_shape";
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
  /** The state the command may change. Absent means the command does not say. */
  readonly writes?: readonly Term[];
  /** True when a run leaves a step that undo reverses. Absent means the host does not say. */
  readonly undoable?: boolean;
  /**
   * True when the command finishes after the input that ran it returns, such as one that waits
   * for a promise. Absent means the host does not say.
   */
  readonly asynchronous?: boolean;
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
  /** The popup scope a press on this node opens. */
  readonly opens?: string;
  /** The shorter side of the area that takes a press, in CSS pixels. */
  readonly size?: number;
  /**
   * The terms a bound control writes itself when the user changes it, with no command. Such a
   * control is no route to any command, and a recorded input on it may change these terms alone.
   */
  readonly writes?: readonly Term[];
  readonly note?: string;
}

/**
 * A family of nodes, one for each member of a set in state. Its members are not listed in the
 * schema; a member's node id is the family's pattern with the member's own id in place of `*`.
 * The scope and the pattern together hold exactly one `*`.
 */
export interface FamilyDef {
  readonly scope: string;
  /** The key pattern, such as `item:Shape/*`, with exactly one `*`. */
  readonly pattern: string;
  readonly roles: readonly string[];
  readonly members: Term;
  /** The command a press on a member runs, with the member as its subject. */
  readonly command?: string;
  /** The shorter side of the area of one member that takes a press, in CSS pixels. */
  readonly size?: number;
}

/** A region that takes pointer input, with the machines that may claim it, first to last. */
export interface SurfaceDef {
  readonly node: string;
  readonly scope: string;
  readonly machines: readonly string[];
  /** Counts handlers the host installed from code the model cannot read. */
  readonly rawHandlers: number;
}

export function nodeId(node: Pick<NodeDef, "scope" | "key">): string {
  return `${node.scope}/${node.key}`;
}

/** Returns the member id a node id names in a family, or undefined when the id is no member's. */
export function familyMember(family: FamilyDef, id: string): string | undefined {
  const [head, tail = ""] = nodeId({ scope: family.scope, key: family.pattern }).split("*");
  const fits = id.length > head.length + tail.length && id.startsWith(head) && id.endsWith(tail);
  return fits ? id.slice(head.length, id.length - tail.length) : undefined;
}

/**
 * Builds the key of a control that runs a command. A `#` or `%` in the command id is escaped, so
 * that the first `#` always starts the discriminator.
 */
export function commandKey(command: string, discriminator?: string): string {
  const id = command.replace(/%/g, "%25").replace(/#/g, "%23");
  return discriminator === undefined ? `cmd:${id}` : `cmd:${id}#${discriminator}`;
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
  /** The machine whose row runs the command, for a gesture. */
  readonly machine?: string;
}

export interface KeyBinding {
  readonly chord: string;
  /** The command the key runs. Absent means the handler acts on the key in code of its own. */
  readonly command?: string;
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
  /**
   * The id of a keymap that lists the keys the editor's own key handler takes. The handler is
   * offered a key after every keymap and fallback has declined it, and only while the editor is
   * active. Such a keymap is not part of any other editor's chain.
   */
  readonly handler?: string;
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
  /** The types of the slots whose type the claim chooses, by slot name. */
  readonly types?: Readonly<Record<string, StateType>>;
}

/** A contract an editor claims. Its obligations are expanded into rules and checked. */
export interface ProtocolDef {
  readonly name: string;
  readonly slots: Readonly<Record<string, ProtocolSlot>>;
  readonly actions: Readonly<Record<string, ProtocolAction>>;
  /**
   * Further obligations over the state and actions an implementation bound. It is called once
   * for each claim, so a term it builds is a new object each time, and two claims then hold two
   * objects at one path, which withdraws every result. Build the protocol's terms once, outside
   * this function.
   */
  readonly rules?: (impl: Implementation) => readonly Rule[];
}

export interface Implementation {
  readonly protocol: ProtocolDef;
  readonly scope: string;
  /** Tells two claims of one protocol in one scope apart. */
  readonly as?: string;
  readonly args: ProtocolArgs;
  readonly state: Readonly<Record<string, Term>>;
  readonly actions: Readonly<Record<string, string>>;
}

/** Names the terms a control writes, or says it writes nothing. */
export function writesText(terms: readonly Term[]): string {
  return terms.length === 0 ? "nothing" : terms.map((term) => term.path).join(", ");
}

const expansions = new WeakMap<Implementation, readonly Rule[]>();

/**
 * Builds the further rules of one protocol claim, once. Every reader shares that one expansion,
 * so a term a protocol builds inside `rules` is one object wherever the checker meets it.
 */
export function protocolRules(impl: Implementation): readonly Rule[] {
  let rules = expansions.get(impl);
  if (rules === undefined) {
    rules = impl.protocol.rules?.(impl) ?? [];
    expansions.set(impl, rules);
  }
  return rules;
}

/** Names one protocol claim, as its scope plus the label that tells it from a sibling claim. */
export function implId(impl: Pick<Implementation, "scope" | "as">): string {
  return impl.as === undefined ? impl.scope : `${impl.scope}#${impl.as}`;
}

export type CommandSelector =
  { readonly ids: readonly string[] } | { readonly all: true; readonly except?: readonly string[] };

/** Picks the steps of pointer machines that an event pattern speaks about. */
export interface StepPattern {
  /** The machine's id. A rule checked for each machine leaves it out. */
  readonly machine?: string;
  /** The event name, such as `press`. */
  readonly on?: string;
  /** True picks the rows marked as restoring. */
  readonly restores?: boolean;
  /** Whether the step starts at the machine's start state or away from it. */
  readonly from?: "start" | "away";
  /** Whether the step ends at the machine's start state or away from it. */
  readonly to?: "start" | "away";
}

/**
 * Picks recorded inputs. Every part that is present has to match. `before` and `after` are
 * tested on the state on either side of the input, so a change of state is the pair of them.
 */
export interface EventPattern {
  readonly step?: StepPattern;
  /**
   * The command the input reached, whether it ran or refused. A rule checked for each command
   * leaves it out.
   */
  readonly command?: string;
  /** False picks the inputs that ran nothing: a command that refused, or an input nothing took. */
  readonly ran?: boolean;
  readonly before?: Pred;
  readonly after?: Pred;
}

/** The state a trace rule asks to keep its value. */
export type TermSelector =
  | { readonly terms: readonly Term[] }
  | {
      readonly all: true;
      /**
       * Leaves out what the command of the input declares it writes, or the terms that the bound
       * control which took the input writes.
       */
      readonly exceptWrites?: boolean;
      /** Leaves out state defined by a predicate over other state. */
      readonly exceptDerived?: boolean;
    };

/** An earlier point in a trace that a later input is compared with. */
export interface TraceMark {
  /** The latest input that matches sets the mark. */
  readonly event: EventPattern;
  /**
   * Which side of that input the values are taken from. A mark taken before an input serves
   * that input as well, and a mark taken after one serves only later inputs.
   */
  readonly state: "before" | "after";
  /** An input that matches clears the mark, after it has been compared. */
  readonly until?: EventPattern;
}

/** A lint rule, held as data so that a rule set can be printed, compared and transformed. */
export type Rule =
  | {
      readonly kind: "route";
      readonly id: string;
      readonly why: string;
      readonly commands: CommandSelector;
      readonly anyOf: readonly Via[];
      /** Counts only routes a user can take from this scope. Absent counts every route. */
      readonly scope?: string;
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
  | { readonly kind: "valid-state"; readonly id: string; readonly why: string }
  | { readonly kind: "machines-sound"; readonly id: string; readonly why: string }
  | { readonly kind: "surfaces-declared"; readonly id: string; readonly why: string }
  | { readonly kind: "quiet-press"; readonly id: string; readonly why: string }
  | {
      readonly kind: "press-covered";
      readonly id: string;
      readonly why: string;
      /** The presses the rule speaks about, as a predicate over the event's facts. */
      readonly within: Pred;
    }
  | { readonly kind: "no-borrowed-keys"; readonly id: string; readonly why: string }
  | {
      /** Every editor that claims the protocol offers the action by at least one common route. */
      readonly kind: "consistent-via";
      readonly id: string;
      readonly why: string;
      readonly protocol: string;
      readonly action: string;
    }
  | { readonly kind: "min-target"; readonly id: string; readonly why: string; readonly min: number }
  | {
      readonly kind: "max-controls";
      readonly id: string;
      readonly why: string;
      /** The role counted, such as `tool-button`. */
      readonly role: string;
      readonly max: number;
    }
  | {
      /**
       * At every recorded input that matches `at`, the state in `keeps` has the value it had
       * before that input, or at the mark when `since` names one, and `ensures` holds in the
       * state after it. An input with no mark set is not compared. A rule states at least one
       * of `keeps` and `ensures`.
       */
      readonly kind: "trace";
      readonly id: string;
      readonly why: string;
      /** Checks the rule once for each machine, or once for each command that declares writes. */
      readonly each?: "machine" | "command";
      readonly at: EventPattern;
      readonly keeps?: TermSelector;
      readonly since?: TraceMark;
      /** Read over the state after the input, and over the facts of the input. */
      readonly ensures?: Pred;
    }
  | {
      /**
       * A check written as code, for what the other kinds cannot say. It cannot be transformed.
       * A check that throws gives one unverified finding with the error's text.
       */
      readonly kind: "custom";
      readonly id: string;
      readonly why: string;
      /** The rule in words, for the text form. */
      readonly text: string;
      /**
       * The terms and kinds the check names in code. On a model read from JSON a custom rule
       * without them decides nothing, since it may name one the reader rebuilt. On any model, a
       * lookup of evidence or of a binding by a term the model does not own leaves the rule
       * unverified. A kind or a term the check compares with `===` itself is taken on faith.
       */
      readonly reads?: CustomReads;
      readonly check: (model: Model, evidence: CustomEvidence) => readonly CustomResult[];
    };

/** What a custom rule's code names, which the checker compares with the model's own objects. */
export interface CustomReads {
  readonly terms?: readonly Term[];
  readonly kinds?: readonly Kind[];
}

/** The evidence a check was run with, which a custom rule may read. */
export interface CustomEvidence {
  readonly snapshot?: Snapshot;
  readonly trace?: readonly TraceEvent[];
}

/**
 * One result of a custom rule. A result read from the model alone proves or refutes, and one
 * read from a snapshot or a trace is observed or refutes.
 */
export interface CustomResult {
  readonly ok: boolean;
  readonly subject: string;
  readonly message: string;
  /** The evidence the result was read from. Absent means the model alone. */
  readonly tier?: "static" | "snapshot" | "trace";
}

/** An exemption from one rule for one subject, with the reason the application gives. */
export interface Waiver {
  readonly rule: string;
  /** The subject of the finding to waive, such as a command id. */
  readonly subject: string;
  readonly why: string;
  /**
   * The profiles the reason was judged for. Absent means the profile of the rule set the
   * application wrote it against, and a rule set moved to another profile does not carry it.
   * An empty list means the reason was judged for no profile, so the waiver excuses nothing.
   */
  readonly profiles?: readonly string[];
}

/** A boolean state whose value is a closed predicate over other state. */
export interface Definition {
  readonly term: Term;
  readonly is: Pred;
}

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
  readonly machines = new Map<string, MachineDef>();
  readonly surfaces = new Map<string, SurfaceDef>();
  readonly families: FamilyDef[] = [];
  readonly implementations: Implementation[] = [];
  /** Guarantees the application states about itself, next to the code they constrain. */
  readonly guarantees: Rule[] = [];
  readonly waivers: Waiver[] = [];
  readonly definitions: Definition[] = [];
  /** Facts about how the host dispatches input, stated once for a reader of the model. */
  readonly hostNotes: string[] = [];
  /** Every problem met while registering, such as two different commands under one id. */
  readonly problems: string[] = [];
  /**
   * Keys placed again with an equal node or family, such as one tool twice on a toolbar. They are
   * no fault in the model, and only the unique-keys rule reports them.
   */
  readonly repeatedKeys: string[] = [];
  keyFallbacks: KeyFallbacks = { otherEditors: false };
  /** True for a model read from its JSON form, whose terms and kinds code did not build. */
  fromJSON = false;
  /**
   * The ids of guarantees written as code that a model read from JSON lacks, because the
   * reader's code did not supply them. The checker reports each one as unverified.
   */
  readonly missingGuarantees: string[] = [];
  /**
   * Why no result can stand for a model read from JSON, such as two terms its writer found at
   * one path. The checker withdraws every result for each reason, as it does for the live model.
   */
  readonly withdrawn: string[] = [];
  /**
   * Problems a JSON form recorded that this model does not derive again, such as two tools the
   * writer's host registered under one id. The checker cannot confirm them, so it reports none
   * of them, and each one withdraws every decided result as a model problem does.
   */
  readonly formProblems: string[] = [];

  /**
   * Stores a declaration under its id, unless one is already there. The very same declaration or
   * an equal one again is silent, and a different one is a problem. Returns true when stored.
   */
  private declare<T>(table: Map<string, T>, id: string, def: T, problem: string): boolean {
    const known = table.get(id);
    if (known === undefined) {
      table.set(id, def);
      return true;
    }
    if (!sameShape(known, def)) {
      this.problems.push(problem);
    }
    return false;
  }

  addKind(k: Kind) {
    const known = this.kinds.get(k.name);
    // the checker tells kinds apart by identity, so an equal copy is a second kind
    if (known !== undefined && known !== k) {
      this.problems.push(`two different kinds share the name ${k.name}`);
    }
    if (known === undefined) {
      this.kinds.set(k.name, k);
    }
  }

  addScope(def: ScopeDef) {
    this.declare(this.scopes, def.id, def, `two different scopes share the id ${def.id}`);
  }

  addTerm(term: Term) {
    const known = this.terms.get(term.path);
    // the checker tells terms apart by identity, so an equal copy is a second term
    if (known !== undefined && known !== term) {
      this.problems.push(`two different state declarations share the path ${term.path}`);
    }
    if (known === undefined) {
      this.terms.set(term.path, term);
    }
  }

  /**
   * Binds a term to its reader. A second binding keeps the first reader, since two readers are
   * code and cannot be compared, and is a problem only when it differs in being watched.
   */
  bind(term: Term, read: () => unknown, watched = false) {
    this.addTerm(term);
    const known = this.bindings.get(term);
    if (known === undefined) {
      this.bindings.set(term, { term, read, watched });
    } else if (known.watched !== watched) {
      this.problems.push(`the state ${term.path} is bound twice, once watched and once not`);
    }
  }

  addCommand(def: CommandDef) {
    if (this.declare(this.commands, def.id, def, `two different commands share the id ${def.id}`)) {
      for (const term of def.reads) {
        this.addTerm(term);
      }
    }
  }

  addNode(def: NodeDef) {
    const id = nodeId(def);
    const known = this.nodes.get(id);
    if (known !== undefined) {
      // an equal node placed again is a matter for the unique-keys rule alone
      const twice = `the key ${def.key} appears twice in the scope ${def.scope}`;
      (sameShape(known, def) ? this.repeatedKeys : this.problems).push(twice);
      return;
    }
    if (!this.scopes.has(def.scope)) {
      this.problems.push(`node ${id} names the undeclared scope ${def.scope}`);
    }
    if (def.writes !== undefined && def.command !== undefined) {
      this.problems.push(
        `node ${id} both runs ${def.command} and writes ${writesText(def.writes)} itself`
      );
    }
    for (const term of def.writes ?? []) {
      this.addTerm(term);
    }
    this.nodes.set(id, def);
  }

  addRoute(route: RouteDef) {
    this.routes.push(route);
  }

  addKeymap(def: KeymapDef) {
    this.declare(this.keymaps, def.id, def, `two different keymaps share the id ${def.id}`);
  }

  setChain(def: KeyChainDef) {
    this.declare(
      this.chains,
      def.scope,
      def,
      `two different key chains share the scope ${def.scope}`
    );
  }

  addMachine(def: MachineDef) {
    // a machine added to several surfaces is one declaration, so its problems are recorded once
    if (this.declare(this.machines, def.id, def, `two different machines share the id ${def.id}`)) {
      def.transitions.forEach((t, i) => {
        const problem = rowProblem(def, i);
        if (problem !== undefined) {
          this.problems.push(`machine ${def.id}: ${transitionText(t)}: ${problem}`);
        }
      });
    }
  }

  setSurface(def: SurfaceDef) {
    this.declare(this.surfaces, def.node, def, `two different surfaces share the node ${def.node}`);
  }

  addFamily(def: FamilyDef) {
    // a member's id fills the one `*`, so a pattern with none or several names no member
    const wildcards = nodeId({ scope: def.scope, key: def.pattern }).split("*").length - 1;
    if (wildcards !== 1) {
      this.problems.push(
        `the key pattern ${def.pattern} in the scope ${def.scope} has ${wildcards} wildcards, and a family pattern has exactly one`
      );
      return;
    }
    // two families with one pattern in one scope give their members the same ids
    const known = this.families.find(
      (other) => other.scope === def.scope && other.pattern === def.pattern
    );
    if (known !== undefined) {
      const twice = `the key pattern ${def.pattern} appears twice in the scope ${def.scope}`;
      (sameShape(known, def) ? this.repeatedKeys : this.problems).push(twice);
      return;
    }
    this.families.push(def);
    this.addTerm(def.members);
  }

  /** True when a user in `from` can take a route recorded against `scopeId`. */
  reaches(from: string, scopeId: string): boolean {
    for (
      let at = this.scopes.get(scopeId);
      at !== undefined;
      at = this.scopes.get(at.parent ?? "")
    ) {
      if (at.id === from || at.kind === "header") {
        return true;
      }
    }
    return false;
  }

  implement(impl: Implementation) {
    const id = implId(impl);
    const known = this.implementations.find(
      (other) => other.protocol.name === impl.protocol.name && implId(other) === id
    );
    if (known !== undefined) {
      if (!sameShape(known, impl)) {
        this.problems.push(`two different claims of ${impl.protocol.name} share the id ${id}`);
      }
      return;
    }
    this.implementations.push(impl);
    for (const term of Object.values(impl.state)) {
      this.addTerm(term);
    }
  }

  guarantee(rule: Rule) {
    const known = this.guarantees.find((other) => other.id === rule.id);
    if (known === undefined) {
      this.guarantees.push(rule);
    } else if (!sameShape(known, rule)) {
      this.problems.push(`two different guarantees share the id ${rule.id}`);
    }
  }

  waive(waiver: Waiver) {
    const known = this.waivers.find(
      (other) => other.rule === waiver.rule && other.subject === waiver.subject
    );
    if (known === undefined) {
      this.waivers.push(waiver);
    } else if (!sameShape(known, waiver)) {
      this.problems.push(
        `two different waivers name the rule ${waiver.rule} for the subject ${waiver.subject}`
      );
    }
  }

  define(term: Term, is: Pred) {
    this.addTerm(term);
    const known = this.definitions.find((other) => other.term === term);
    if (known === undefined) {
      this.definitions.push({ term, is });
    } else if (!sameShape(known.is, is)) {
      this.problems.push(`two different definitions share the term ${term.path}`);
    }
  }

  routesTo(command: string): RouteDef[] {
    return this.routes.filter((route) => route.command === command);
  }

  /**
   * Lists the routes that disagree with the node they name. A button or menu route names a node,
   * or a family's pattern, in its own scope that runs its command. A gesture route names a
   * surface that holds its machine, and a row of that machine runs its command. A route is
   * often recorded before its node, so this is asked once the model is complete.
   */
  routeProblems(): string[] {
    return this.routes.flatMap((route) => {
      const at = `the ${route.via} route to ${route.command}`;
      if (route.via === "hotkey") {
        return [];
      }
      if (route.via === "gesture") {
        // a gesture route may leave its surface to be found through its machine
        const def = route.machine === undefined ? undefined : this.machines.get(route.machine);
        const surfaces =
          route.node === undefined
            ? [...this.surfaces.values()]
            : [...this.surfaces.values()].filter((surface) => surface.node === route.node);
        const named = route.machine ?? "(none)";
        if (def === undefined || !surfaces.some((surface) => surface.machines.includes(def.id))) {
          return [
            route.node === undefined
              ? `${at} names the machine ${named}, which no surface holds`
              : `${at} names the machine ${named}, which the surface ${route.node} does not hold`,
          ];
        }
        return def.transitions.some((t) => t.command === route.command)
          ? []
          : [`${at} names the machine ${def.id}, which has no row that runs ${route.command}`];
      }
      if (route.node === undefined) {
        return [`${at} names no node`];
      }
      const node =
        this.nodes.get(route.node) ??
        this.families.find((family) => nodeId({ ...family, key: family.pattern }) === route.node);
      if (node === undefined) {
        return [`${at} names the node ${route.node}, which the model does not declare`];
      }
      if (node.scope !== route.scope) {
        return [
          `${at} is in the scope ${route.scope}, and names the node ${route.node} of the scope ${node.scope}`,
        ];
      }
      return node.command === route.command
        ? []
        : [`${at} names the node ${route.node}, which runs ${node.command ?? "nothing"}`];
    });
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
