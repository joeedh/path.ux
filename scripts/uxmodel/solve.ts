import { and, atomsOf, evalPred, not, termsOf, type Pred, type Term } from "./predicate";
import { typeText, type StateType } from "./types";

/** Marks a stand-in element that no predicate names. */
const ANON = "\u0000";

const MAX_STATES = 200_000;
const MAX_UNIVERSE = 6;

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

function closedDomain(type: StateType): unknown[] | undefined {
  switch (type.t) {
    case "bool":
      return [false, true];
    case "enum":
      return [...type.values];
    case "variant":
      return Object.keys(type.tags).map((tag) => ({ tag }));
    default:
      return undefined;
  }
}

/** The type of the elements an open term ranges over, or undefined for a closed term. */
function elementType(type: StateType): StateType | undefined {
  if (type.t === "set" || type.t === "optional") {
    return closedDomain(type.of) === undefined ? type.of : undefined;
  }
  return closedDomain(type) === undefined ? type : undefined;
}

/**
 * Builds one finite universe of elements for each open element type. Terms of one element type
 * share a universe, so that containment and membership between them can be decided.
 *
 * A universe holds the constants the predicates name, plus enough unnamed elements to reach the
 * largest size any predicate asks about and to tell two sets apart once for each containment
 * or membership test.
 */
function universes(terms: readonly Term[], atoms: readonly Pred[]): Map<string, unknown[]> {
  const named = new Map<string, Set<unknown>>();
  const extra = new Map<string, number>();

  for (const term of terms) {
    const element = elementType(term.type);
    if (element !== undefined) {
      const key = typeText(element);
      named.set(key, named.get(key) ?? new Set());
      extra.set(key, extra.get(key) ?? 1);
    }
  }

  for (const atom of atoms) {
    if (!("term" in atom)) {
      continue;
    }
    const element = elementType(atom.term.type);
    if (element === undefined) {
      continue;
    }
    const key = typeText(element);
    if (atom.op === "eq" || atom.op === "contains") {
      named.get(key)!.add(atom.value);
    } else if (atom.op === "in") {
      for (const value of atom.values) {
        named.get(key)!.add(value);
      }
    } else if (atom.op === "atLeast") {
      extra.set(key, Math.max(extra.get(key)!, atom.n));
    } else if (atom.op === "within" || atom.op === "member") {
      extra.set(key, extra.get(key)! + 1);
    }
  }

  const out = new Map<string, unknown[]>();
  for (const [key, constants] of named) {
    const universe = [...constants];
    for (let i = 0; i < extra.get(key)!; i++) {
      universe.push(`${ANON}${i}`);
    }
    out.set(key, universe);
  }
  return out;
}

function domainOf(term: Term, all: Map<string, unknown[]>): unknown[] | undefined {
  const type = term.type;
  const closed = closedDomain(type);
  if (closed !== undefined) {
    return closed;
  }

  const element = elementType(type);
  const universe = element === undefined ? undefined : all.get(typeText(element));

  if (type.t === "optional") {
    return [undefined, ...(closedDomain(type.of) ?? universe ?? [])];
  }
  if (type.t === "set") {
    const members = closedDomain(type.of) ?? universe ?? [];
    if (members.length > MAX_UNIVERSE) {
      return undefined;
    }
    return subsets(members).map((subset) => new Set(subset));
  }
  return universe;
}

/**
 * Searches for an assignment of abstract values that makes every predicate true. The search is
 * exhaustive over the terms the predicates mention, so a miss is a proof that none exists.
 */
function findModel(preds: readonly Pred[]): SolveResult {
  const all = and(...preds);
  const terms = termsOf(all);
  const shared = universes(terms, atomsOf(all));
  const domains: unknown[][] = [];

  let states = 1;
  for (const term of terms) {
    const domain = domainOf(term, shared);
    if (domain === undefined) {
      return { status: "unknown", reason: `${term.path} has too many values to enumerate` };
    }
    domains.push(domain);
    states *= domain.length;
    if (states > MAX_STATES) {
      return { status: "unknown", reason: "the state space is too large to enumerate" };
    }
  }

  const index = new Map(terms.map((term, i) => [term, i]));
  const current: unknown[] = domains.map((domain) => domain[0]);
  const env = (term: Term) => current[index.get(term)!];

  const walk = (depth: number): boolean => {
    if (depth === terms.length) {
      return evalPred(all, env);
    }
    for (const value of domains[depth]) {
      current[depth] = value;
      if (walk(depth + 1)) {
        return true;
      }
    }
    return false;
  };

  if (walk(0)) {
    return { status: "fails", witness: new Map(terms.map((term, i) => [term, current[i]])) };
  }
  return { status: "holds" };
}

/** Decides whether p can be true in some state that satisfies the assumptions. */
export function satisfiable(
  p: Pred,
  assume: readonly Pred[] = []
):
  | { readonly status: "yes"; readonly witness: Assignment }
  | { readonly status: "no" }
  | { readonly status: "unknown"; readonly reason: string } {
  const result = findModel([...assume, p]);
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
  return findModel([...assume, p, not(q)]);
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
