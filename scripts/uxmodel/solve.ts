import {
  always,
  and,
  atomsOf,
  evalPred,
  not,
  or,
  predText,
  sameValue,
  termsOf,
  type Env,
  type Pred,
  type Term,
} from "./predicate";
import { validateValue, type Kind, type StateType } from "./types";

/**
 * Prefixes every stand-in element. A stand-in that equals a named constant is skipped, and a
 * named constant with this prefix is no stand-in (see `fits`).
 */
const ANON = "\u0000";

const MAX_STATES = 400_000;
const MAX_UNIVERSE = 7;

export type Assignment = ReadonlyMap<Term, unknown>;

export type SolveResult =
  | { readonly status: "holds" }
  | { readonly status: "fails"; readonly witness: Assignment }
  | { readonly status: "unknown"; readonly reason: string };

function subsets<T>(items: readonly T[]): T[][] {
  let out: T[][] = [[]];
  for (const item of items) {
    out = out.concat(out.map((subset) => [...subset, item]));
  }
  return out;
}

/** Tells whether some value has this type. A variant tag with a field of an empty type has none. */
function inhabited(type: StateType): boolean {
  switch (type.t) {
    case "enum":
      return type.values.length > 0;
    case "variant":
      return Object.keys(type.tags).some((tag) => tagInhabited(type, tag));
    default:
      return true;
  }
}

function tagInhabited(type: Extract<StateType, { t: "variant" }>, tag: string): boolean {
  return Object.values(type.tags[tag] ?? {}).every(inhabited);
}

/** Lists the values of a closed type. A variant value carries only its tag, which `is` reads. */
function closedDomain(type: StateType): unknown[] | undefined {
  switch (type.t) {
    case "bool":
      return [false, true];
    case "enum":
      return [...type.values];
    case "variant":
      return Object.keys(type.tags)
        .filter((tag) => tagInhabited(type, tag))
        .map((tag) => ({ tag }));
    default:
      return undefined;
  }
}

/** Returns the member type of a set or an optional, and the type itself for a scalar. */
function memberType(type: StateType): StateType {
  return type.t === "set" || type.t === "optional" ? type.of : type;
}

/**
 * Names the universe an open element type draws from, or undefined for a closed type. Every
 * kind shares its root kind's universe, and the search keeps two kinds neither of which
 * descends from the other from sharing an element (see `kindsAgree`).
 */
function universeKey(element: StateType): string | undefined {
  switch (element.t) {
    case "ref": {
      let root = element.kind;
      while (root.parent !== undefined) {
        root = root.parent;
      }
      return `ref ${root.name}`;
    }
    case "number":
    case "string":
      return element.t;
    default:
      return undefined;
  }
}

function sameClosed(a: StateType, b: StateType): boolean {
  if (a.t === "bool" && b.t === "bool") {
    return true;
  }
  return (a.t === "enum" || a.t === "variant") && a.t === b.t && a.name === b.name;
}

/** A set of sets, or an optional set, has no abstraction here and is reported as unknown. */
function unsupported(type: StateType): boolean {
  const member = memberType(type);
  return member !== type && (member.t === "set" || member.t === "optional");
}

/**
 * Builds one finite universe for each open element type. Terms of one element type share a
 * universe, so that containment and membership between them can be decided.
 *
 * A universe holds the constants the predicates name plus unnamed elements. Any real state can
 * be cut down to the named constants and one witness for each thing an atom can demand: n
 * members for a size test, one for a containment test, one for an emptiness test, and the value
 * of each optional or scalar term. Every atom keeps its truth under that cut, so searching a
 * universe with that many unnamed elements misses no state that matters.
 */
function universes(
  terms: readonly Term[],
  atoms: readonly Pred[],
  standIns: Set<unknown>
): Map<string, unknown[]> {
  const named = new Map<string, Set<unknown>>();
  const extra = new Map<string, number>();
  const bump = (key: string, by: number) => extra.set(key, (extra.get(key) ?? 0) + by);

  for (const term of terms) {
    const key = universeKey(memberType(term.type));
    if (key === undefined) {
      continue;
    }
    named.set(key, named.get(key) ?? new Set());
    // an optional or a scalar term holds one element, which needs a stand-in of its own
    if (term.type.t !== "set") {
      bump(key, 1);
    }
  }

  const seen = new Set<string>();
  for (const atom of atoms) {
    const text = predText(atom);
    if (!("term" in atom) || seen.has(text)) {
      continue;
    }
    seen.add(text);
    const key = universeKey(memberType(atom.term.type));
    if (key === undefined) {
      continue;
    }
    const isSet = atom.term.type.t === "set";
    // a term's value for none stands for unset, which every domain of such a term holds
    const none = atom.term.none;
    if (atom.op === "contains") {
      named.get(key)!.add(atom.value);
    } else if (atom.op === "eq" || atom.op === "in") {
      const values = atom.op === "eq" ? [atom.value] : atom.values;
      for (const value of values.filter((value) => !sameValue(value, none))) {
        named.get(key)!.add(value);
      }
    } else if (atom.op === "atLeast") {
      // a threshold of zero or less holds of every set and needs no member
      bump(key, Math.max(0, Math.ceil(atom.n)));
    } else if (atom.op === "within" || (atom.op === "empty" && isSet)) {
      bump(key, 1);
    }
  }

  const out = new Map<string, unknown[]>();
  for (const [key, constants] of named) {
    const universe = [...constants];
    const count = Math.max(1, extra.get(key) ?? 0);
    for (let i = 0, made = 0; made < count; i++) {
      const standIn = `${ANON}${i}`;
      if (!constants.has(standIn)) {
        universe.push(standIn);
        standIns.add(standIn);
        made++;
      }
    }
    out.set(key, universe);
  }
  return out;
}

function domainOf(term: Term, all: Map<string, unknown[]>): unknown[] | string {
  const domain = typedDomain(term, all);
  // a term that names a value for none can be unset whatever its type, a set included
  if (typeof domain === "string" || term.none === undefined || domain.includes(undefined)) {
    return domain;
  }
  return [undefined, ...domain];
}

function typedDomain(term: Term, all: Map<string, unknown[]>): unknown[] | string {
  const type = term.type;
  if (unsupported(type)) {
    return `${term.path} nests a set or an optional, which the solver does not model`;
  }
  const closed = closedDomain(type);
  if (closed !== undefined) {
    return closed;
  }

  const member = memberType(type);
  const key = universeKey(member);
  const members = closedDomain(member) ?? (key === undefined ? [] : all.get(key)!);

  if (type.t === "optional") {
    return [undefined, ...members];
  }
  if (type.t === "set") {
    if (members.length > MAX_UNIVERSE) {
      return `${term.path} needs ${members.length} elements, which is too many to enumerate`;
    }
    return subsets(members).map((subset) => new Set(subset));
  }
  return members;
}

const recorders: { readonly terms: Set<Term>; readonly handed: Set<Pred> }[] = [];

// every predicate inside one, itself included
function partsOf(pred: Pred, out: Set<Pred>): void {
  out.add(pred);
  if (pred.op === "and" || pred.op === "or") {
    pred.args.forEach((arg) => partsOf(arg, out));
  } else if (pred.op === "not") {
    partsOf(pred.arg, out);
  }
}

/**
 * Runs `work`, and lists every term whose values the solver searched while it ran, including the
 * terms of the assumptions it picked. A result that came from such a search rests on the declared
 * type of each of them. `handed` holds every predicate, and every part of one, of a search that
 * found no state, so an assumption or a declared condition such an answer rests on can be found
 * by identity.
 */
export function recordSearched<T>(work: () => T): {
  readonly result: T;
  readonly terms: Set<Term>;
  readonly handed: Set<Pred>;
} {
  const record = { terms: new Set<Term>(), handed: new Set<Pred>() };
  recorders.push(record);
  try {
    return { result: work(), ...record };
  } finally {
    recorders.pop();
  }
}

/**
 * Searches for an assignment of abstract values that makes every predicate true. The search
 * covers every value of each term the predicates mention, within the universes built above.
 * Conjuncts that share no term and no universe are searched apart, so the space is the largest
 * group's rather than the product of all of them; `split` false searches every term together.
 */
function findModel(
  preds: readonly Pred[],
  extra?: (env: Env) => boolean,
  split = true
): SolveResult {
  const all = and(...preds);
  const terms = termsOf(all);
  for (const record of recorders) {
    terms.forEach((term) => record.terms.add(term));
  }
  const atoms = atomsOf(all);
  // a threshold that is not a whole number has no witness count, and NaN holds of no set
  const odd = atoms.find((atom) => atom.op === "atLeast" && !Number.isInteger(atom.n));
  if (odd !== undefined) {
    return {
      status: "unknown",
      reason: `${predText(odd)} has a threshold that is not a whole number`,
    };
  }
  const standIns = new Set<unknown>();
  const shared = universes(terms, atoms, standIns);
  const domains: unknown[][] = [];

  // a variant value is an object, which a set holds and a member test matches by identity
  for (const atom of atoms) {
    const held = atom.op === "member" ? atom.of : "term" in atom ? atom.term : undefined;
    const identity = ["member", "contains", "within", "atLeast"].includes(atom.op);
    if (identity && held !== undefined && memberType(held.type).t === "variant") {
      return {
        status: "unknown",
        reason: `${predText(atom)} compares variant values, whose identity the solver does not model`,
      };
    }
  }

  // two terms compared with each other have to draw their elements from one place
  for (const atom of atoms) {
    if (atom.op === "within" || atom.op === "member") {
      const a = memberType(atom.term.type);
      const b = memberType(atom.of.type);
      if (
        universeKey(a) !== universeKey(b) ||
        (universeKey(a) === undefined && !sameClosed(a, b))
      ) {
        return {
          status: "unknown",
          reason: `${atom.term.path} and ${atom.of.path} hold different types of element`,
        };
      }
    }
  }

  for (const term of terms) {
    const domain = domainOf(term, shared);
    if (typeof domain === "string") {
      return { status: "unknown", reason: domain };
    }
    domains.push(domain);
  }

  // a conjunct that shares no term and no universe with another is searched alone, so that
  // unrelated terms do not multiply the space; with `extra`, every term is searched together
  const groups =
    split && extra === undefined
      ? conjunctGroups(preds, terms)
      : [{ preds: [...preds], terms: [...terms] }];
  const witness = new Map<Term, unknown>();
  let unknown: SolveResult | undefined;
  for (const group of groups) {
    const result = searchGroup(group.preds, group.terms, terms, domains, standIns, extra);
    if (result.status === "holds") {
      unknown = result;
      break;
    }
    if (result.status === "unknown") {
      unknown ??= result;
    } else {
      result.witness.forEach((value, term) => witness.set(term, value));
    }
  }
  if (unknown?.status === "holds") {
    // only an answer that no state fits rests on what the search was handed: a state found under
    // the assumptions is still a state without them
    for (const record of recorders) {
      preds.forEach((pred) => partsOf(pred, record.handed));
    }
    return unknown;
  }
  if (unknown !== undefined) {
    return unknown;
  }
  return { status: "fails", witness: new Map(terms.map((term) => [term, witness.get(term)])) };
}

/** The conjuncts of a query and the terms they read, in the order `findModel` lists terms. */
interface Group {
  readonly preds: Pred[];
  readonly terms: Term[];
}

// the conjuncts of a list of predicates, with every `and` opened
function conjunctsOf(preds: readonly Pred[], out: Pred[] = []): Pred[] {
  for (const pred of preds) {
    if (pred.op === "and") {
      conjunctsOf(pred.args, out);
    } else {
      out.push(pred);
    }
  }
  return out;
}

/**
 * Splits a conjunction into groups that share no term and no universe. Every term of a reference
 * type joins one group, as the search keeps elements of unrelated kinds apart across all of them.
 */
function conjunctGroups(preds: readonly Pred[], terms: readonly Term[]): Group[] {
  const conjuncts = conjunctsOf(preds);
  const parent = conjuncts.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const owner = new Map<string, number>();
  conjuncts.forEach((conjunct, i) => {
    for (const term of termsOf(conjunct)) {
      const member = memberType(term.type);
      const universe = universeKey(member);
      for (const key of [`term ${term.path}`, ...(universe === undefined ? [] : [universe])]) {
        const other = owner.get(key);
        if (other === undefined) {
          owner.set(key, i);
        } else {
          parent[root(i)] = root(other);
        }
      }
    }
  });
  const byRoot = new Map<number, Pred[]>();
  conjuncts.forEach((conjunct, i) => {
    const preds = byRoot.get(root(i)) ?? [];
    preds.push(conjunct);
    byRoot.set(root(i), preds);
  });
  return [...byRoot.values()].map((group) => {
    const read = new Set(termsOf(and(...group)));
    return { preds: group, terms: terms.filter((term) => read.has(term)) };
  });
}

/** Searches one group of conjuncts over its own terms, each with its domain from `domains`. */
function searchGroup(
  preds: readonly Pred[],
  terms: readonly Term[],
  allTerms: readonly Term[],
  allDomains: readonly unknown[][],
  standIns: ReadonlySet<unknown>,
  extra?: (env: Env) => boolean
): SolveResult {
  const all = and(...preds);
  const domains = terms.map((term) => allDomains[allTerms.indexOf(term)]);
  let states = 1;
  for (const domain of domains) {
    states *= domain.length;
    if (states > MAX_STATES) {
      return { status: "unknown", reason: "the state space is too large to enumerate" };
    }
  }

  const index = new Map(terms.map((term, i) => [term, i]));
  const current = domains.map((domain) => domain[0]);
  const env = (term: Term) => current[index.get(term)!];
  const agree = kindsAgree(terms);

  const walk = (depth: number): boolean => {
    if (depth === terms.length) {
      return agree(current) && evalPred(all, env) && (extra?.(env) ?? true);
    }
    for (const value of domains[depth]) {
      current[depth] = value;
      if (walk(depth + 1)) {
        return true;
      }
    }
    return false;
  };

  if (!walk(0)) {
    return { status: "holds" };
  }
  const witness = new Map(terms.map((term, i) => [term, current[i]]));
  // a state the declared types do not allow is no counterexample
  const misfit = terms.find(
    (term) =>
      !(term.none !== undefined && witness.get(term) === undefined) &&
      !fits(term.type, witness.get(term), standIns)
  );
  const read = (term: Term) => witness.get(term);
  if (misfit !== undefined || !evalPred(all, read) || !(extra?.(read) ?? true)) {
    return {
      status: "unknown",
      reason: `the state found for ${misfit?.path ?? "the question"} is not one the declared types allow`,
    };
  }
  return { status: "fails", witness };
}

function descends(kind: Kind, from: Kind): boolean {
  for (let at: Kind | undefined = kind; at !== undefined; at = at.parent) {
    if (at === from) {
      return true;
    }
  }
  return false;
}

// the root of a kind, whose universe its elements are drawn from
function rootOf(kind: Kind): Kind {
  let root = kind;
  while (root.parent !== undefined) {
    root = root.parent;
  }
  return root;
}

/**
 * Builds a test that an assignment gives no element two kinds neither of which descends from
 * the other. An id names one element of its root kind, and an element has one kind, so a
 * circle is never among the squares. Kinds of different roots draw from different universes,
 * whose stand-ins may share a name and are still different elements.
 */
function kindsAgree(terms: readonly Term[]): (values: readonly unknown[]) => boolean {
  const kinds = terms.map((term) => {
    const member = memberType(term.type);
    return member.t === "ref" ? member.kind : undefined;
  });
  const distinct = [...new Set(kinds.filter((k) => k !== undefined))];
  const clash = distinct.some((a) =>
    distinct.some((b) => rootOf(a) === rootOf(b) && !descends(a, b) && !descends(b, a))
  );
  if (!clash) {
    return () => true;
  }
  return (values) => {
    const seen = new Map<Kind, Map<unknown, Kind>>();
    for (let i = 0; i < values.length; i++) {
      const kind = kinds[i];
      if (kind === undefined) {
        continue;
      }
      const root = rootOf(kind);
      const inRoot = seen.get(root) ?? new Map<unknown, Kind>();
      seen.set(root, inRoot);
      const value = values[i];
      for (const element of value instanceof Set ? value : value === undefined ? [] : [value]) {
        const other = inRoot.get(element);
        if (other !== undefined && !descends(kind, other) && !descends(other, kind)) {
          return false;
        }
        // keep the more specific kind, which every later kind has to agree with
        if (other === undefined || descends(kind, other)) {
          inRoot.set(element, kind);
        }
      }
    }
    return true;
  };
}

/**
 * Replays one value of a counterexample against its declared type. A stand-in this search made
 * counts as any element of an open type, and a variant value is judged by its tag alone.
 */
function fits(type: StateType, value: unknown, standIns: ReadonlySet<unknown>): boolean {
  switch (type.t) {
    case "ref":
    case "number":
    case "string":
      return standIns.has(value) || validateValue(type, value) === undefined;
    case "variant": {
      const tag = (value as { tag?: unknown } | undefined)?.tag;
      return typeof tag === "string" && tag in type.tags && tagInhabited(type, tag);
    }
    case "optional":
      return value === undefined || fits(type.of, value, standIns);
    case "set":
      return value instanceof Set && [...value].every((member) => fits(type.of, member, standIns));
    default:
      return validateValue(type, value) === undefined;
  }
}

/**
 * Tells whether two terms hold elements of two kinds neither of which descends from the other.
 * Such terms constrain each other through `kindsAgree` without sharing a term.
 */
export function kindsExclude(a: Term, b: Term): boolean {
  const ka = memberType(a.type);
  const kb = memberType(b.type);
  return (
    ka.t === "ref" &&
    kb.t === "ref" &&
    universeKey(ka) === universeKey(kb) &&
    !descends(ka.kind, kb.kind) &&
    !descends(kb.kind, ka.kind)
  );
}

/**
 * Picks the assumptions that can bear on a question: those that share a term with it, or hold
 * elements of a kind that excludes the kind of one of its terms, directly or through another
 * assumption. Leaving the rest out keeps the search small and cannot turn a failed proof into a
 * successful one.
 */
export function relevantTo(preds: readonly Pred[], assume: readonly Pred[]): Pred[] {
  const terms = new Set(preds.flatMap((pred) => termsOf(pred)));
  const picked = new Set<Pred>();
  const bears = (term: Term) =>
    terms.has(term) || [...terms].some((other) => kindsExclude(term, other));
  let grew = true;
  while (grew) {
    grew = false;
    for (const pred of assume) {
      const own = termsOf(pred);
      if (!picked.has(pred) && own.some(bears)) {
        picked.add(pred);
        own.forEach((term) => terms.add(term));
        grew = true;
      }
    }
  }
  return assume.filter((pred) => picked.has(pred));
}

/** Decides whether p can be true in some state that satisfies the assumptions. */
export function satisfiable(
  p: Pred,
  assume: readonly Pred[] = []
):
  | { readonly status: "yes"; readonly witness: Assignment }
  | { readonly status: "no" }
  | { readonly status: "unknown"; readonly reason: string } {
  const result = findModel([...relevantTo([p], assume), p]);
  if (result.status === "fails") {
    return { status: "yes", witness: result.witness };
  }
  return result.status === "holds" ? { status: "no" } : result;
}

/**
 * Decides as `satisfiable` does, with every term of the query searched together rather than one
 * group of unrelated conjuncts at a time. Tests hold the split search to it.
 */
export function satisfiableWhole(
  p: Pred,
  assume: readonly Pred[] = []
): ReturnType<typeof satisfiable> {
  const result = findModel([...relevantTo([p], assume), p], undefined, false);
  if (result.status === "fails") {
    return { status: "yes", witness: result.witness };
  }
  return result.status === "holds" ? { status: "no" } : result;
}

/**
 * Decides whether at least `need` of the conditions can hold together in some state that
 * satisfies the assumptions. A yes carries such a state.
 */
export function atLeastTogether(
  conditions: readonly Pred[],
  need: number,
  assume: readonly Pred[] = []
): ReturnType<typeof satisfiable> {
  if (need <= 0) {
    return satisfiable(always, assume);
  }
  if (conditions.length < need) {
    return { status: "no" };
  }
  const count = (env: Env) => conditions.filter((pred) => evalPred(pred, env)).length >= need;
  const result = findModel([...relevantTo(conditions, assume), or(...conditions)], count);
  if (result.status === "fails") {
    return { status: "yes", witness: result.witness };
  }
  return result.status === "holds" ? { status: "no" } : result;
}

/**
 * Decides whether q is true in every state where p is, given the assumptions. A failure carries
 * a state where p holds and q does not.
 */
export function implies(p: Pred, q: Pred, assume: readonly Pred[] = []): SolveResult {
  return findModel([...relevantTo([p, q], assume), p, not(q)]);
}

function isAnon(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(ANON);
}

function valueText(value: unknown): string {
  if (value === undefined) {
    return "unset";
  }
  if (isAnon(value)) {
    return "(some element)";
  }
  if (value instanceof Set) {
    const namedMembers = [...value].filter((member) => !isAnon(member));
    const others = value.size - namedMembers.length;
    const parts = namedMembers.map(String);
    if (others > 0) {
      parts.push(`${others} element${others > 1 ? "s" : ""}`);
    }
    return `{${parts.join(", ")}}`;
  }
  if (typeof value === "object" && value !== null && "tag" in value) {
    return String(value.tag);
  }
  return String(value);
}

/** Renders a witness state as text, ordered by path so that reports are stable. */
export function witnessText(witness: Assignment): string {
  return [...witness]
    .map(([term, value]) => `${term.path} = ${valueText(value)}`)
    .sort()
    .join(", ");
}
