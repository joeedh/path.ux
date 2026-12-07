import { rowProblem, transitionText, type MachineDef } from "./machine";
import { predText, type Pred, type Term } from "./predicate";
import { addableIn, nestedIn, type DeclarationSort } from "./model_absence";
import { refine, sameShape } from "./same_shape";
import { type Kind, type StateType } from "./types";
import {
  type Binding,
  type Definition,
  type KeyFallbacks,
  type Rule,
  type Waiver,
} from "./model_rules";

export * from "./model_rules";

// the fields of a declaration that hold a condition, written as one in a conflict
const conditionFields = ["present", "when", "requires", "holds"];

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
  /**
   * The scope may be shown several times at once, as an editor in two split areas is. Each copy
   * is an instance with its own controls and its own values of the terms that belong to the
   * scope, and a popup inside the scope belongs to the instance that holds it.
   */
  readonly instanced?: boolean;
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
  /** The control exists exactly in the states where this holds. Absent means always. */
  readonly present?: Pred;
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
  /** Every member exists exactly in the states where this holds. Absent means always. */
  readonly present?: Pred;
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
  /** The binding is in its keymap only while this holds, as in a keymap the app rebuilds. */
  readonly when?: Pred;
  /**
   * The binding takes the key and runs nothing, so that the browser does not act on it. It is
   * no route, and no result counts it as a way to run anything. It names no command.
   */
  readonly inert?: true;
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

/**
 * Compares two keymaps' fields. Bindings for distinct chords do not hide one another, so their
 * order means nothing; where a chord repeats, the first binding for it wins and order counts.
 */
function sameKeys(key: string, a: unknown, b: unknown): boolean {
  if (key !== "bindings" || !Array.isArray(a) || !Array.isArray(b)) {
    return sameShape(a, b);
  }
  const chords = (list: readonly KeyBinding[]) => list.map((binding) => binding.chord);
  const distinct = (list: readonly KeyBinding[]) => new Set(chords(list)).size === list.length;
  const x = a as KeyBinding[];
  const y = b as KeyBinding[];
  if (!distinct(x) || !distinct(y)) {
    return sameShape(x, y);
  }
  const byChord = (list: readonly KeyBinding[]) =>
    [...list].sort((p, q) => (p.chord < q.chord ? -1 : p.chord > q.chord ? 1 : 0));
  return sameShape(byChord(x), byChord(y));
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
  /**
   * The terms an input may change when its command refuses it, such as the refusal the app
   * reports. A rule that keeps all state, as conformance and `trace.quiet-refusal` do, leaves them
   * and what is derived from them out at a refused input.
   */
  readonly refusalWrites: Term[] = [];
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
   * The problems about a declaration the model could not keep, such as the second of two
   * commands under one id. A JSON form carries them, since its reader cannot derive them again.
   */
  readonly dropped: string[] = [];
  /**
   * What each localised problem is about, in the tokens of `check_touch.ts`. The checker
   * withdraws only the results that read it. A problem with no entry here withdraws every
   * result: two declarations under one id are one such problem.
   */
  readonly concerns = new Map<string, readonly string[]>();

  /** Records a problem, once however often it recurs. */
  report(
    problem: string,
    about: { readonly dropped?: boolean; readonly concerns?: readonly string[] } = {}
  ) {
    if (!this.problems.includes(problem)) {
      this.problems.push(problem);
      if (about.concerns !== undefined) {
        this.concerns.set(problem, about.concerns);
      }
    }
    if (about.dropped === true && !this.dropped.includes(problem)) {
      this.dropped.push(problem);
    }
  }

  /**
   * Settles a second declaration under a taken id against the first. The same one again is
   * silent, one that only adds fields is merged into the first, and one that gives a field
   * another value is a problem, and the first is kept. Where a second declaration is a second
   * thing under one id, `repeat` is told of the first two cases. Returns the declaration to keep.
   */
  private settle<T extends object>(
    known: T,
    def: T,
    headline: string,
    sort: DeclarationSort,
    about: {
      readonly equal?: (key: string, a: unknown, b: unknown) => boolean;
      readonly concerns?: readonly string[];
      readonly repeat?: () => void;
    } = {}
  ): T {
    const result = refine(known, def, {
      ...(about.equal === undefined ? {} : { equal: about.equal }),
      addable: addableIn(sort),
      nested : nestedIn(sort),
      show: (key, value) => (conditionFields.includes(key) ? predText(value as Pred) : undefined),
    });
    if (result.kind === "conflicts") {
      this.report(`${headline}: ${result.differences}, and the first is kept`, {
        dropped: true,
        ...(about.concerns === undefined ? {} : { concerns: about.concerns }),
      });
      return known;
    }
    about.repeat?.();
    return result.kind === "refines" ? result.merged : known;
  }

  /** Stores a declaration under its id, settled against one already there. True when new. */
  private declare<T extends object>(
    table: Map<string, T>,
    id: string,
    def: T,
    headline: string,
    sort: DeclarationSort,
    equal?: (key: string, a: unknown, b: unknown) => boolean
  ): boolean {
    const known = table.get(id);
    table.set(id, known === undefined ? def : this.settle(known, def, headline, sort, { equal }));
    return known === undefined;
  }

  addKind(k: Kind) {
    const known = this.kinds.get(k.name);
    // the checker tells kinds apart by identity, so an equal copy is a second kind
    if (known !== undefined && known !== k) {
      this.report(`two different kinds share the name ${k.name}`, { dropped: true });
    }
    if (known === undefined) {
      this.kinds.set(k.name, k);
    }
  }

  addScope(def: ScopeDef) {
    this.declare(this.scopes, def.id, def, `two different scopes share the id ${def.id}`, "scope");
  }

  addTerm(term: Term) {
    const known = this.terms.get(term.path);
    // the checker tells terms apart by identity, so an equal copy is a second term
    if (known !== undefined && known !== term) {
      this.report(`two different state declarations share the path ${term.path}`, {
        dropped: true,
      });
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
      this.report(`the state ${term.path} is bound twice, once watched and once not`, {
        dropped: true,
      });
    }
  }

  addCommand(def: CommandDef) {
    if (
      this.declare(
        this.commands,
        def.id,
        def,
        `two different commands share the id ${def.id}`,
        "command"
      )
    ) {
      for (const term of def.reads) {
        this.addTerm(term);
      }
    }
  }

  addNode(def: NodeDef) {
    const id = nodeId(def);
    const known = this.nodes.get(id);
    if (known !== undefined) {
      // a node placed again is a second control under one key, a matter for unique-keys, when
      // it is equal or adds only fields whose absence says nothing; any other difference is a
      // fault in the node's declaration, which withdraws only what reads the node
      const headline = `the node ${id} is declared twice, and the two differ`;
      const repeat = () =>
        this.repeatedKeys.push(`the key ${def.key} appears twice in the scope ${def.scope}`);
      this.nodes.set(
        id,
        this.settle(known, def, headline, "node", { concerns: [`node:${id}`], repeat })
      );
      return;
    }
    if (!this.scopes.has(def.scope)) {
      this.report(`node ${id} names the undeclared scope ${def.scope}`, {
        concerns: [`node:${id}`],
      });
    }
    if (def.writes !== undefined && def.command !== undefined) {
      this.report(
        `node ${id} both runs ${def.command} and writes ${writesText(def.writes)} itself`,
        { concerns: [`node:${id}`] }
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
    for (const binding of def.bindings.filter((b) => b.inert && b.command !== undefined)) {
      this.report(
        `the binding ${binding.chord} in keymap ${def.id} is inert and names the command ${binding.command}`,
        { concerns: [`keymap:${def.id}`] }
      );
    }
    this.declare(
      this.keymaps,
      def.id,
      def,
      `two different keymaps share the id ${def.id}`,
      "keymap",
      sameKeys
    );
  }

  setChain(def: KeyChainDef) {
    this.declare(
      this.chains,
      def.scope,
      def,
      `two different key chains share the scope ${def.scope}`,
      "chain"
    );
  }

  addMachine(def: MachineDef) {
    const known = this.machines.get(def.id);
    this.declare(
      this.machines,
      def.id,
      def,
      `two different machines share the id ${def.id}`,
      "machine"
    );
    // a machine added to several surfaces is one declaration, so its problems are recorded once
    const kept = this.machines.get(def.id);
    if (kept !== undefined && kept !== known) {
      kept.transitions.forEach((t, i) => {
        const problem = rowProblem(kept, i);
        if (problem !== undefined) {
          this.report(`machine ${kept.id}: ${transitionText(t)}: ${problem}`, {
            concerns: [`machine:${kept.id}`],
          });
        }
      });
    }
  }

  setSurface(def: SurfaceDef) {
    this.declare(
      this.surfaces,
      def.node,
      def,
      `two different surfaces share the node ${def.node}`,
      "surface"
    );
  }

  addFamily(def: FamilyDef) {
    // a member's id fills the one `*`, so a pattern with none or several names no member
    const wildcards = nodeId({ scope: def.scope, key: def.pattern }).split("*").length - 1;
    if (wildcards !== 1) {
      this.report(
        `the key pattern ${def.pattern} in the scope ${def.scope} has ${wildcards} wildcards, and a family pattern has exactly one`,
        { dropped: true, concerns: ["family"] }
      );
      return;
    }
    // two families with one pattern in one scope give their members the same ids
    const known = this.families.find(
      (other) => other.scope === def.scope && other.pattern === def.pattern
    );
    if (known !== undefined) {
      // as with a node, a family equal or only adding to the first is a repeated key pattern
      const twice = `the key pattern ${def.pattern} appears twice in the scope ${def.scope}`;
      const repeat = () => this.repeatedKeys.push(twice);
      this.families[this.families.indexOf(known)] = this.settle(known, def, twice, "family", {
        repeat,
      });
      return;
    }
    this.families.push(def);
    this.addTerm(def.members);
  }

  /** The scopes from `scopeId` outwards through their parents, stopping where a parent repeats. */
  ancestry(scopeId: string): ScopeDef[] {
    const out: ScopeDef[] = [];
    for (
      let at = this.scopes.get(scopeId);
      at !== undefined && !out.includes(at);
      at = this.scopes.get(at.parent ?? "")
    ) {
      out.push(at);
    }
    return out;
  }

  /** A scope that is its own ancestor, for each cycle of parents. Derived again on every read. */
  scopeProblems(): string[] {
    const owners = [...this.terms.values()].flatMap((term) => {
      const owner = term.instanceOf === undefined ? undefined : this.scopes.get(term.instanceOf);
      return term.instanceOf === undefined || owner?.instanced === true
        ? []
        : [
            owner === undefined
              ? `the state ${term.path} belongs to the scope ${term.instanceOf}, which is not declared`
              : `the state ${term.path} belongs to the scope ${term.instanceOf}, which is not instanced`,
          ];
    });
    return [
      ...owners,
      ...[...this.scopes.values()].flatMap((def) => {
        const line = this.ancestry(def.id);
        const last = line[line.length - 1];
        const cycles = last?.parent !== undefined && this.scopes.get(last.parent) === def;
        return cycles
          ? [
              `the scope ${def.id} is its own ancestor: ${[...line.map((s) => s.id), def.id].join(" > ")}`,
            ]
          : [];
      }),
    ];
  }

  /** True when a user in `from` can take a route recorded against `scopeId`. */
  reaches(from: string, scopeId: string): boolean {
    return this.ancestry(scopeId).some((at) => at.id === from || at.kind === "header");
  }

  implement(impl: Implementation) {
    const id = implId(impl);
    const known = this.implementations.find(
      (other) => other.protocol.name === impl.protocol.name && implId(other) === id
    );
    if (known !== undefined) {
      const headline = `two different claims of ${impl.protocol.name} share the id ${id}`;
      this.implementations[this.implementations.indexOf(known)] = this.settle(
        known,
        impl,
        headline,
        "implementation"
      );
      return;
    }
    this.implementations.push(impl);
    for (const term of Object.values(impl.state)) {
      this.addTerm(term);
    }
  }

  guarantee(rule: Rule) {
    const known = this.guarantees.find((other) => other.id === rule.id);
    const headline = `two different guarantees share the id ${rule.id}`;
    if (known === undefined) {
      this.guarantees.push(rule);
    } else {
      this.guarantees[this.guarantees.indexOf(known)] = this.settle(
        known,
        rule,
        headline,
        "guarantee"
      );
    }
  }

  waive(waiver: Waiver) {
    const known = this.waivers.find(
      (other) => other.rule === waiver.rule && other.subject === waiver.subject
    );
    const headline = `two different waivers name the rule ${waiver.rule} for the subject ${waiver.subject}`;
    if (known === undefined) {
      this.waivers.push(waiver);
    } else {
      this.waivers[this.waivers.indexOf(known)] = this.settle(known, waiver, headline, "waiver");
    }
  }

  define(term: Term, is: Pred) {
    this.addTerm(term);
    const known = this.definitions.find((other) => other.term === term);
    if (known === undefined) {
      this.definitions.push({ term, is });
    } else {
      const headline = `two different definitions share the term ${term.path}`;
      this.settle({ definition: known.is }, { definition: is }, headline, "definition");
    }
  }

  /**
   * The condition under which a control exists, found by its node id, its family's pattern or
   * one member's id. Undefined for a control that always exists or that the model lacks.
   */
  presenceOf(node: string): Pred | undefined {
    const def = this.nodes.get(node);
    if (def !== undefined) {
      return def.present;
    }
    return this.families.find(
      (family) =>
        nodeId({ ...family, key: family.pattern }) === node ||
        familyMember(family, node) !== undefined
    )?.present;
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
    return this.routeFaults().map((fault) => fault.problem);
  }

  /** The route problems, each with the route it concerns. */
  routeFaults(): { readonly problem: string; readonly concerns: readonly string[] }[] {
    return this.routes.flatMap((route) =>
      [
        ...(this.scopes.has(route.scope)
          ? []
          : [
              `the ${route.via} route to ${route.command} is in the undeclared scope ${route.scope}`,
            ]),
        ...this.viaProblems(route),
      ].map((problem) => ({ problem, concerns: [`route:${route.command}`] }))
    );
  }

  private viaProblems(route: RouteDef): string[] {
    switch (route.via) {
      // a key binding is judged against the key order, and a search names no control
      case "hotkey":
      case "search":
        return [];
      case "gesture":
        return this.gestureRouteProblems(route);
      case "button":
      case "menu":
        return this.controlRouteProblems(route);
      default: {
        // a new kind of route fails to compile here until it is judged above
        const unjudged: never = route.via;
        return [`the route to ${route.command} takes the unknown way ${String(unjudged)}`];
      }
    }
  }

  private gestureRouteProblems(route: RouteDef): string[] {
    const at = `the ${route.via} route to ${route.command}`;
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

  private controlRouteProblems(route: RouteDef): string[] {
    const at = `the ${route.via} route to ${route.command}`;
    if (route.node === undefined) {
      return [`${at} names no node`];
    }
    // a route may name a family by its pattern, or one member of it
    const node =
      this.nodes.get(route.node) ??
      this.families.find(
        (family) =>
          nodeId({ ...family, key: family.pattern }) === route.node ||
          familyMember(family, route.node ?? "") !== undefined
      );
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
  }

  /** Reads a term through its binding, for the predicate evaluator. */
  readonly env = (term: Term): unknown => this.bindings.get(term)?.read();
}

/**
 * The live state of one node at the moment a snapshot was taken. A host lists a node only while
 * its scope is shown, and leaves out one in a scope that is not, such as a closed popup.
 */
export interface NodeState {
  /**
   * Whether the control exists while its scope is shown. A trace's `present` means the same, so
   * one host records both alike.
   */
  readonly present: boolean;
  readonly enabled: boolean;
  readonly refusal?: string;
}

/** Whether a command would run at the moment a snapshot was taken. */
export interface CommandState {
  readonly enabled: boolean;
  readonly refusal?: string;
  /**
   * The app has asked whether the command may run and has no answer yet, so `enabled` says
   * nothing. A pending state has no refusal.
   */
  readonly pending?: boolean;
}

/** One instance of an instanced scope, as a snapshot records it. */
export interface InstanceRecord {
  readonly id: string;
  /** The instanced scope this is an instance of. */
  readonly scope: string;
  /** The value of each term that belongs to the scope, for this instance. */
  readonly values: ReadonlyMap<Term, unknown>;
  /** The controls of this instance and its popups, by node id. A node id does not name its instance. */
  readonly nodes?: ReadonlyMap<string, NodeState>;
  /**
   * The answers of the commands whose answer reads the state of this instance's scope and of no
   * other instanced scope, each asked with this instance in use. A host records every other answer
   * at the top level, asked with the instance in use. A command whose answer reads two instanced
   * scopes answers for a pair of instances that neither place names, so it is not compared.
   */
  readonly commands?: ReadonlyMap<string, CommandState>;
  /** The instance's scope and popups that are shown. Absent means its scope alone is shown. */
  readonly openScopes?: readonly string[];
}

/**
 * One emission of live state. Where the model declares an instanced scope, `values`, `nodes` and
 * `commands` hold what is shared, and each instance's own state is in `instances`.
 */
export interface Snapshot {
  readonly values: ReadonlyMap<Term, unknown>;
  readonly commands: ReadonlyMap<string, CommandState>;
  readonly nodes: ReadonlyMap<string, NodeState>;
  readonly openScopes: readonly string[];
  readonly activeScope?: string;
  /**
   * Every instance of an instanced scope that exists. Absent, the host does not say which
   * instances exist, and no state of an instance is read from the snapshot.
   */
  readonly instances?: readonly InstanceRecord[];
  /**
   * The instance in use, in whose context the answers in `commands` were given, and the
   * controls in `nodes` drawn.
   */
  readonly activeInstance?: string;
}
