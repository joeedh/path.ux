import {
  hasEvent,
  knownEvent,
  rowProblem,
  startCommand,
  statesOf,
  transitionText,
  unknownEventText,
  type CommandWrites,
  type MachineDef,
  type Profile,
  type TransitionDef,
  type Verdict,
} from "./machine";
import { type Definition } from "./model";
import { always, and, never, not, or, predText, termsOf, type Pred, type Term } from "./predicate";
import { implies, satisfiable, witnessText, type Assignment } from "./solve";

/** Says what the rows of a machine may write, and which terms are derived from others. */
export interface Effects {
  readonly commandWrites: CommandWrites;
  readonly definitions: readonly Definition[];
}

export const NO_EFFECTS: Effects = { commandWrites: () => undefined, definitions: [] };

/** Says when a command runs by some route, for a row that starts a machine on it. */
export interface CommandStart {
  /**
   * Holds of the state before the command runs whenever a route runs it: its requirement and
   * the condition of some route that reaches it.
   */
  readonly pre: Pred;
  /** Says why the command may still not start the machine when `pre` holds. */
  readonly doubt?: string;
  /** Says why no route runs the command, when none does. */
  readonly none?: string;
}

/** Answers `CommandStart` for a command under a profile. */
export type CommandStarts = (command: string, profile: Profile) => CommandStart;

const UNKNOWN_START: CommandStart = {
  pre  : always,
  doubt: "the analysis was not told which routes run the command",
};

export interface PathOptions {
  readonly profile: Profile;
  /** Predicates that hold in every state, such as invariants and definitions. */
  readonly assume: readonly Pred[];
  /** Says when an earlier machine on the surface takes an event in this machine's start state. */
  readonly takenFirst?: (event: string) => Pred;
  readonly effects?: Effects;
  /** Says when the command of a `command:<id>` row runs. */
  readonly starts?: CommandStarts;
  /**
   * True analyses a row that has a problem as written, or is on an event no host sends, as
   * though it had none.
   */
  readonly lenient?: boolean;
}

/** Holds the terms a row may write, or `any` when a handler or command does not declare them. */
type Written = ReadonlySet<Term> | "any";

/** Answers whether a predicate holds whenever a row fires. `never` means the row cannot fire. */
export type HoldsAnswer =
  | { readonly status: "proved" }
  | { readonly status: "never" }
  | { readonly status: "violated"; readonly witness: string }
  | { readonly status: "unverified"; readonly reason: string };

interface SearchResult {
  readonly witness?: Assignment;
  /** Says why no path was found, when one may still exist. */
  readonly reason?: string;
  /** Says why the path found may not be taken: a row on it may not fire. */
  readonly doubt?: string;
}

/** Bounds the number of partial paths one search may visit. */
const MAX_VISITS = 4000;

function conjuncts(pred: Pred): Pred[] {
  if (pred.op === "and") {
    return pred.args.flatMap(conjuncts);
  }
  return pred.op === "const" && pred.value ? [] : [pred];
}

// true for `never`, and for the empty `or` that `takenFirst` builds when no earlier machine
// has a row for the event
function plainlyFalse(pred: Pred): boolean {
  switch (pred.op) {
    case "const":
      return !pred.value;
    case "or":
      return pred.args.every(plainlyFalse);
    case "and":
      return pred.args.some(plainlyFalse);
    default:
      return false;
  }
}

function readsFact(pred: Pred): boolean {
  return termsOf(pred).some((term) => term.fact);
}

function intersect(lists: readonly (readonly Pred[])[]): Pred[] {
  const [first, ...rest] = lists;
  return (first ?? []).filter((pred) => rest.every((list) => list.includes(pred)));
}

function sameList(a: readonly Pred[] | "top" | undefined, b: readonly Pred[] | "top"): boolean {
  if (a === "top" || b === "top" || a === undefined) {
    return a === b;
  }
  return a.length === b.length && a.every((pred, i) => pred === b[i]);
}

function listText(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Analyses a machine path by path. Walking the rows from the start state, a fact is a predicate
 * known to hold: the machine's `when` in its start state, and the firing condition of each row
 * taken. A fact survives a row unless the row's handler or command may write a term the fact
 * reads, where reading a derived term reads the terms it is derived from. The facts at a state
 * are those that survive on every path to it, found as a greatest fixpoint over the rows that
 * may fire.
 *
 * A `command:<id>` row fires after the command ran by a route. What held before the command, its
 * requirement and the route's condition among it, survives only where the command's writes leave
 * it alone. The row's guard is read after the command.
 *
 * A row is said to fire, or to fire with some predicate false, only on a path on which nothing
 * wrote what the question reads. On such a path every condition is a condition on the start
 * state, so a satisfying assignment is a real start state. A path is no surer than its least sure
 * row: one that passes through a row that may not fire though its condition holds, such as a
 * start row a rival machine may take, says only that the target may fire.
 *
 * Carrying a fact assumes that nothing but the machine's own rows writes state while the machine
 * is away from its start state. A verdict that rests on a carried fact names that assumption, as
 * `exclusive-gesture:<machine>`; see `carriedInto`.
 */
export class MachinePaths {
  private readonly rows: readonly TransitionDef[];
  private readonly profile: Profile;
  private readonly lenient: boolean;
  private readonly assume: Pred[];
  private readonly effects: Effects;
  private readonly derived = new Map<Term, Pred>();
  /**
   * Each row's firing condition as conjuncts over the state before the row: its guard, no earlier
   * row matching, and dispatch. For a `command:` row, see `pre` and `post`.
   */
  private readonly cond: Pred[][] = [];
  /** The part of the condition read before the row's command runs: all of it for most rows. */
  private readonly pre: Pred[][] = [];
  /** The part read after the started command of a `command:` row ran: its guard and order. */
  private readonly post: Pred[][] = [];
  /** True when the started command may write what `post` reads, so `cond` leaves that out. */
  private readonly postLost: boolean[] = [];
  /** Says why a row never fires whatever the state: a problem as written, or no route. */
  private readonly blocked: (string | undefined)[] = [];
  /** Says why a row that can fire may still not be sure to. */
  private readonly doubt: (string | undefined)[] = [];
  private readonly live = new Set<number>();
  private facts = new Map<string, readonly Pred[] | "top">();
  private readonly firesCache = new Map<number, { verdict: Verdict; reason?: string }>();
  private readonly renamed = new Map<Term, Term[]>();
  private readonly standIns = new Set<Term>();

  constructor(
    readonly def: MachineDef,
    options: PathOptions
  ) {
    this.rows = def.transitions;
    this.profile = options.profile;
    this.lenient = options.lenient ?? false;
    this.assume = [...options.assume, ...options.profile.assume];
    this.effects = options.effects ?? NO_EFFECTS;
    for (const definition of this.effects.definitions) {
      this.derived.set(definition.term, definition.is);
    }
    const taken = options.takenFirst ?? (() => never);
    const problem = (i: number) => (options.lenient ? undefined : rowProblem(def, i));
    this.rows.forEach((t, i) => {
      const earlier = this.rows
        .slice(0, i)
        .filter((other, j) => other.from === t.from && other.on === t.on && !problem(j))
        .map((other) => other.when ?? always);
      const own = [
        ...conjuncts(t.when ?? always),
        ...(earlier.length > 0 ? [not(or(...earlier))] : []),
      ];
      const when = t.from === def.initial ? conjuncts(def.when ?? always) : [];
      const command = startCommand(t.on);
      const start =
        command === undefined
          ? undefined
          : (options.starts ?? (() => UNKNOWN_START))(command, this.profile);
      const wrong = problem(i);
      this.blocked.push(wrong !== undefined ? `it is not well formed: ${wrong}` : start?.none);
      this.doubt.push(start?.doubt);
      if (start === undefined) {
        // a command is not delivered through the surface's order, so only events are taken first
        const first = taken(t.on);
        const dispatch =
          t.from === def.initial ? [...when, ...(plainlyFalse(first) ? [] : [not(first)])] : [];
        this.pre.push([...own, ...dispatch]);
        this.post.push([]);
        this.postLost.push(false);
        this.cond.push([...own, ...dispatch]);
        return;
      }
      const writes = this.startWrites(i);
      const kept = own.filter((pred) => !this.touches(writes, this.readsOf(pred)));
      this.pre.push([...conjuncts(start.pre), ...when]);
      this.post.push(own);
      this.postLost.push(kept.length < own.length);
      this.cond.push([...conjuncts(start.pre), ...when, ...kept]);
    });
    this.solveFacts();
  }

  /** Tells whether some row that may fire leads to the state. */
  reached(state: string): boolean {
    return this.facts.has(state);
  }

  /** Lists the facts known to hold in a state the machine reaches. */
  factsAt(state: string): readonly Pred[] {
    const at = this.facts.get(state);
    return at === undefined || at === "top" ? [] : at;
  }

  /**
   * Tells whether some reached state other than the start has a known fact. Such a fact was
   * carried from an earlier event, and holds only if nothing outside the machine changed what it
   * reads in between.
   */
  carriesFacts(): boolean {
    return [...this.facts.keys()].some(
      (state) => state !== this.def.initial && this.factsAt(state).length > 0
    );
  }

  /**
   * Tells whether a verdict about a row may rest on facts carried from an earlier event: the row
   * leaves a state other than the start, and the machine carries facts at all.
   */
  carriedInto(index: number): boolean {
    return this.rows[index].from !== this.def.initial && this.carriesFacts();
  }

  /** Tells whether a row may fire: its state is reached and its condition can hold there. */
  mayFire(index: number): boolean {
    return this.live.has(index);
  }

  /**
   * Tells whether a row can fire. `yes` needs a path on which nothing wrote what the conditions
   * along it read, and on which they can hold together. `no` means the row never fires.
   */
  fires(index: number): Verdict {
    return this.firing(index).verdict;
  }

  /** Says why `fires` could not decide, or why a row never fires. */
  firesReason(index: number): string | undefined {
    return this.firing(index).reason;
  }

  /** Tells whether a sequence of events can lead to a state. */
  stateReach(state: string): Verdict {
    if (state === this.def.initial) {
      return "yes";
    }
    const into = this.rows.flatMap((t, i) => (t.to === state && t.from !== state ? [i] : []));
    const verdicts = into.map((i) => this.fires(i));
    return verdicts.includes("yes") ? "yes" : verdicts.includes("unknown") ? "unknown" : "no";
  }

  /** Says why `stateReach` could not decide. */
  stateReason(state: string): string | undefined {
    const into = this.rows.flatMap((t, i) =>
      t.to === state && t.from !== state && this.fires(i) === "unknown" ? [i] : []
    );
    return into.length === 0 ? undefined : this.firesReason(into[0]);
  }

  /** Lists the states from which some sequence of rows that may fire leads back to the start. */
  mayReturn(): Set<string> {
    return this.backward((i) => this.live.has(i));
  }

  /** Lists the states from which a sequence of rows that can always fire leads back to the start. */
  surelyReturns(): Set<string> {
    return this.backward((i) => this.available(i));
  }

  /**
   * Tells whether a row can fire whenever the machine is in its state: every state the facts
   * allow has some event whose facts satisfy the row's condition.
   */
  available(index: number): boolean {
    const t = this.rows[index];
    if (!this.live.has(index) || !this.occurs(t.on) || this.unsure(index)) {
      return false;
    }
    const parts = this.cond[index];
    const onState = parts.filter((pred) => !readsFact(pred));
    const onEvent = parts.filter((pred) => termsOf(pred).every((term) => term.fact));
    if (onState.length + onEvent.length < parts.length) {
      return false;
    }
    return (
      implies(and(...this.factsAt(t.from)), and(...onState), this.assume).status === "holds" &&
      satisfiable(and(...onEvent), this.assume).status === "yes"
    );
  }

  /**
   * Decides whether a predicate holds whenever a row fires, judged after the row's handler and
   * before its command. `violated` carries a start state from which the row fires with the
   * predicate false.
   */
  holds(index: number, pred: Pred, label = "the predicate"): HoldsAnswer {
    if (!this.live.has(index)) {
      return { status: "never" };
    }
    const t = this.rows[index];
    const own = this.handlerWrites(index);
    const before = this.union(own, this.startWrites(index));
    const known = [
      ...[...this.factsAt(t.from), ...this.pre[index]].filter(
        (fact) => !this.touches(before, this.readsOf(fact))
      ),
      ...this.post[index].filter((fact) => !this.touches(own, this.readsOf(fact))),
    ];
    const proof = implies(and(...known), pred, this.assume);
    if (proof.status === "holds") {
      return { status: "proved" };
    }
    const found = this.surePath(index, { pred: not(pred), label });
    const doubt = this.doubt[index];
    if (found.witness !== undefined && found.doubt === undefined && doubt === undefined) {
      return { status: "violated", witness: this.witness(found.witness) };
    }
    return {
      status: "unverified",
      reason:
        found.witness !== undefined
          ? (doubt ?? found.doubt!)
          : proof.status === "unknown"
            ? proof.reason
            : (found.reason ?? NO_SINGLE_PATH),
    };
  }

  private firing(index: number): { verdict: Verdict; reason?: string } {
    const cached = this.firesCache.get(index);
    if (cached !== undefined) {
      return cached;
    }
    const t = this.rows[index];
    let answer: { verdict: Verdict; reason?: string };
    const blocked = this.blocked[index];
    if (!knownEvent(t.on) && !this.lenient) {
      answer = { verdict: "no", reason: unknownEventText(t.on) };
    } else if (!this.occurs(t.on)) {
      answer = { verdict: "no", reason: `${this.profile.name} input has no ${t.on} event` };
    } else if (blocked !== undefined) {
      answer = { verdict: "no", reason: blocked };
    } else if (!this.reached(t.from)) {
      answer = { verdict: "no", reason: `no sequence of events leads to ${t.from}` };
    } else if (!this.live.has(index)) {
      answer = { verdict: "no", reason: "its condition can never hold" };
    } else {
      const found = this.surePath(index);
      const doubt = this.doubt[index];
      answer =
        found.witness !== undefined && found.doubt === undefined && doubt === undefined
          ? { verdict: "yes" }
          : {
              verdict: "unknown",
              reason:
                found.witness !== undefined
                  ? (doubt ?? found.doubt)
                  : (found.reason ?? NO_SINGLE_PATH),
            };
    }
    this.firesCache.set(index, answer);
    return answer;
  }

  private occurs(event: string): boolean {
    return hasEvent(this.profile, event, this.lenient);
  }

  private backward(usable: (index: number) => boolean): Set<string> {
    const ok = new Set([this.def.initial]);
    let grew = true;
    while (grew) {
      grew = false;
      this.rows.forEach((t, i) => {
        if (!ok.has(t.from) && ok.has(t.to) && usable(i)) {
          ok.add(t.from);
          grew = true;
        }
      });
    }
    return ok;
  }

  /** Grows the rows that may fire until the facts they leave allow no further row. */
  private solveFacts() {
    for (;;) {
      this.facts = this.greatestFacts();
      let grew = false;
      this.rows.forEach((t, i) => {
        const at = this.facts.get(t.from);
        const never = !this.occurs(t.on) || this.blocked[i] !== undefined;
        if (this.live.has(i) || at === undefined || never) {
          return;
        }
        const here = at === "top" ? [] : at;
        if (satisfiable(and(...here, ...this.cond[i]), this.assume).status !== "no") {
          this.live.add(i);
          grew = true;
        }
      });
      if (!grew) {
        return;
      }
    }
  }

  /** Finds the facts at each reached state given the rows that may fire, starting from all facts. */
  private greatestFacts(): Map<string, readonly Pred[] | "top"> {
    const start = conjuncts(this.def.when ?? always);
    const facts = new Map<string, readonly Pred[] | "top">([[this.def.initial, start]]);
    const reachedNow = new Set([this.def.initial]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const i of this.live) {
        const t = this.rows[i];
        if (reachedNow.has(t.from) && !reachedNow.has(t.to)) {
          reachedNow.add(t.to);
          facts.set(t.to, "top");
          grew = true;
        }
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const state of statesOf(this.def)) {
        if (state === this.def.initial || !reachedNow.has(state)) {
          continue;
        }
        const outs = [...this.live]
          .filter((i) => this.rows[i].to === state)
          .map((i) => this.carried(i, facts.get(this.rows[i].from)))
          .filter((out): out is Pred[] => out !== "top");
        const next = outs.length === 0 ? "top" : intersect(outs);
        if (!sameList(facts.get(state), next)) {
          facts.set(state, next);
          changed = true;
        }
      }
    }
    return facts;
  }

  /** The facts a row carries to its target state: those its writes leave alone, on state only. */
  private carried(index: number, at: readonly Pred[] | "top" | undefined): Pred[] | "top" {
    if (at === undefined || at === "top") {
      return "top";
    }
    // what a started command's own writes leave of what held before it, and the guard read after
    const writes = this.rowWrites(index);
    const after = this.union(this.handlerWrites(index), this.commandWrites(index));
    const out: Pred[] = [];
    const keep = (fact: Pred, killed: Written) => {
      if (!readsFact(fact) && !this.touches(killed, this.readsOf(fact)) && !out.includes(fact)) {
        out.push(fact);
      }
    };
    [...at, ...this.pre[index]].forEach((fact) => keep(fact, writes));
    this.post[index].forEach((fact) => keep(fact, after));
    return out;
  }

  /**
   * Searches first for a path on which every row is sure to fire when its condition holds. If
   * there is none, a path through a row that may not fire is returned with that row's doubt.
   */
  private surePath(target: number, question?: { pred: Pred; label: string }): SearchResult {
    const sure = this.search(target, question, true);
    const unsure = [...this.live].some((i) => i !== target && this.doubt[i] !== undefined);
    if (sure.witness !== undefined || !unsure) {
      return sure;
    }
    return this.search(target, question, false);
  }

  /**
   * Looks for a path from the start state on which `target` fires, with `extra` true once the
   * row's handler has run, and on which no row writes what a later condition reads. A path that
   * repeats a state (or comes back to the start state) has a shorter path with fewer conditions.
   * `sure` leaves out the rows that may not fire though their condition holds.
   */
  private search(
    target: number,
    question?: { pred: Pred; label: string },
    sure = false
  ): SearchResult {
    const t = this.rows[target];
    const extra = question?.pred;
    const blamedGuards = new Set<string>();
    const blamedQuestion = new Set<string>();
    let unknown: string | undefined;
    let visits = 0;
    let route: readonly number[] = [];

    const blame = (path: readonly number[], reads: ReadonlySet<Term>, into = blamedGuards) => {
      const names = path.flatMap((j) => this.blameRow(j, reads));
      names.forEach((name) => into.add(name));
      return names.length > 0;
    };

    const walk = (
      state: string,
      visited: ReadonlySet<string>,
      path: readonly number[],
      conds: readonly Pred[],
      stepAssume: readonly Pred[]
    ): Assignment | undefined => {
      if (++visits > MAX_VISITS) {
        unknown ??= `more than ${MAX_VISITS} paths lead to ${t.from}`;
        return undefined;
      }
      if (state === t.from) {
        const own = and(...this.cond[target]);
        if (blame(path, this.readsOf(own)) || this.lost(target, blamedGuards)) {
          return undefined;
        }
        if (extra !== undefined) {
          const reads = this.readsOf(extra);
          const handler = this.touches(this.handlerWrites(target), reads);
          if (handler) {
            blamedQuestion.add(`the handler ${t.does}`);
          }
          const started = this.blameStart(target, reads);
          started.forEach((name) => blamedQuestion.add(name));
          if (blame(path, reads, blamedQuestion) || handler || started.length > 0) {
            return undefined;
          }
        }
        const result = satisfiable(and(...conds, own, extra ?? always), [
          ...this.assume,
          ...stepAssume,
        ]);
        if (result.status === "unknown") {
          unknown ??= result.reason;
        }
        if (result.status !== "yes") {
          return undefined;
        }
        route = path;
        return result.witness;
      }
      for (const [i, r] of this.rows.entries()) {
        if (
          r.from !== state ||
          !this.live.has(i) ||
          visited.has(r.to) ||
          (sure && this.doubt[i] !== undefined)
        ) {
          continue;
        }
        const step = path.length + 1;
        const cond = and(...this.cond[i]);
        if (blame(path, this.readsOf(cond)) || this.lost(i, blamedGuards)) {
          continue;
        }
        const renamed = this.rename(cond, step);
        const assumed = this.profile.assume.map((pred) => this.rename(pred, step));
        const all = [...conds, renamed];
        const result = satisfiable(and(...all), [...this.assume, ...stepAssume, ...assumed]);
        if (result.status === "unknown") {
          unknown ??= result.reason;
        }
        if (result.status !== "yes") {
          continue;
        }
        const found = walk(r.to, new Set([...visited, r.to]), [...path, i], all, [
          ...stepAssume,
          ...assumed,
        ]);
        if (found !== undefined) {
          return found;
        }
      }
      return undefined;
    };

    const witness = walk(this.def.initial, new Set([this.def.initial]), [], [], []);
    if (witness !== undefined) {
      const unsure = route.find((i) => this.doubt[i] !== undefined);
      return unsure === undefined
        ? { witness }
        : {
            witness,
            doubt: `it is reached through ${transitionText(this.rows[unsure])}, which may not fire: ${this.doubt[unsure]}`,
          };
    }
    const reasons = [
      ...(blamedQuestion.size > 0 && question !== undefined
        ? [`${listText([...blamedQuestion])} may change what ${question.label} reads`]
        : []),
      ...(blamedGuards.size > 0
        ? [`${listText([...blamedGuards])} may change what the guards along the path to it read`]
        : []),
    ];
    return { reason: reasons.length > 0 ? reasons.join(", and ") : unknown };
  }

  /** Names the handler and the command of a row whose writes touch the given terms. */
  private blameRow(index: number, reads: ReadonlySet<Term>): string[] {
    const t = this.rows[index];
    const names: string[] = [];
    if (t.does !== undefined && this.touches(this.handlerWrites(index), reads)) {
      names.push(`the handler ${t.does}`);
    }
    if (t.command !== undefined && this.touches(this.commandWrites(index), reads)) {
      names.push(`the command ${t.command}`);
    }
    return [...this.blameStart(index, reads), ...names];
  }

  /** Names the command a `command:` row starts on, when its writes touch the given terms. */
  private blameStart(index: number, reads: ReadonlySet<Term>): string[] {
    const command = startCommand(this.rows[index].on);
    return command !== undefined && this.touches(this.startWrites(index), reads)
      ? [`the command ${command}`]
      : [];
  }

  /**
   * Tells whether the started command of a row may write what the row's guard reads, so that
   * the guard is no condition on the state before it. Names the command in `into` if so.
   */
  private lost(index: number, into: Set<string>): boolean {
    if (this.postLost[index]) {
      into.add(`the command ${startCommand(this.rows[index].on)}`);
    }
    return this.postLost[index];
  }

  /** Tells whether a row may not fire though its condition holds, or reads a guard it cannot place. */
  private unsure(index: number): boolean {
    return this.doubt[index] !== undefined || this.postLost[index];
  }

  /** Renders a witness without the stand-ins for the facts of earlier events. */
  private witness(found: Assignment): string {
    return witnessText(new Map([...found].filter(([term]) => !this.standIns.has(term))));
  }

  /** Gives every fact a predicate reads a stand-in for the event of one earlier step. */
  private rename(pred: Pred, step: number): Pred {
    const swap = (term: Term): Term => {
      if (!term.fact) {
        return term;
      }
      const list = this.renamed.get(term) ?? [];
      this.renamed.set(term, list);
      list[step] ??= { path: `${term.path}@${step}`, type: term.type, fact: true };
      this.standIns.add(list[step]);
      return list[step];
    };
    const walk = (p: Pred): Pred => {
      switch (p.op) {
        case "const":
          return p;
        case "and":
          return and(...p.args.map(walk));
        case "or":
          return or(...p.args.map(walk));
        case "not":
          return not(walk(p.arg));
        case "within":
        case "member":
          return { ...p, term: swap(p.term), of: swap(p.of) };
        default:
          return { ...p, term: swap(p.term) };
      }
    };
    return walk(pred);
  }

  /** Lists the state terms a predicate reads, with the terms each derived term is derived from. */
  private readsOf(pred: Pred): Set<Term> {
    return this.closure(termsOf(pred));
  }

  private closure(terms: readonly Term[]): Set<Term> {
    const out = new Set<Term>();
    const queue = [...terms];
    while (queue.length > 0) {
      const term = queue.pop()!;
      if (term.fact || out.has(term)) {
        continue;
      }
      out.add(term);
      const is = this.derived.get(term);
      if (is !== undefined) {
        queue.push(...termsOf(is));
      }
    }
    return out;
  }

  // writing a derived term changes what it is derived from
  private expand(terms: readonly Term[] | undefined): Written {
    return terms === undefined ? "any" : this.closure(terms);
  }

  private handlerWrites(index: number): Written {
    const does = this.rows[index].does;
    return does === undefined ? new Set() : this.expand(this.def.writes?.[does]);
  }

  private commandWrites(index: number): Written {
    const command = this.rows[index].command;
    return command === undefined ? new Set() : this.expand(this.effects.commandWrites(command));
  }

  /** The writes of the command a `command:` row starts on, which ran before the row fired. */
  private startWrites(index: number): Written {
    const command = startCommand(this.rows[index].on);
    return command === undefined ? new Set() : this.expand(this.effects.commandWrites(command));
  }

  private rowWrites(index: number): Written {
    return this.union(
      this.union(this.handlerWrites(index), this.commandWrites(index)),
      this.startWrites(index)
    );
  }

  private union(a: Written, b: Written): Written {
    return a === "any" || b === "any" ? "any" : new Set([...a, ...b]);
  }

  private touches(writes: Written, reads: ReadonlySet<Term>): boolean {
    return writes === "any" ? reads.size > 0 : [...reads].some((term) => writes.has(term));
  }
}

const NO_SINGLE_PATH =
  "no single path was found on which it can happen, and the facts common to every path do not rule it out";

/** Renders the facts of a state as text, for a message. */
export function factsText(facts: readonly Pred[]): string {
  return predText(and(...facts));
}
