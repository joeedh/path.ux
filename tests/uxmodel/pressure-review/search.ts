// A brute-force search that compares the solver with an evaluator of its own, over sub-kinds,
// variant values and atLeast with small and non-positive n. Shared with a one-off script that
// runs the same search against the solver as it was before the fixes
import {
  and,
  atLeast,
  contains,
  eq,
  is,
  isEmpty,
  memberOf,
  not,
  oneOf,
  or,
  state,
  within,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import {
  bool,
  enumOf,
  kind,
  optional,
  orderedSet,
  ref,
  setOf,
  variant,
  type Kind,
  type StateType,
} from "../../../scripts/uxmodel/types";

export type Verdict3 = "holds" | "fails" | "unknown";

export interface SolverUnderTest {
  readonly implies: (p: Pred, q: Pred, assume: readonly Pred[]) => { readonly status: string };
  readonly satisfiable: (p: Pred, assume: readonly Pred[]) => { readonly status: string };
}

const Shape = kind("RvShape");
const Circle = kind("RvCircle", Shape);
const Big = kind("RvBig", Circle);
const Square = kind("RvSquare", Shape);
const KINDS = [Shape, Circle, Big, Square];

const Mode = variant("RvMode", {
  idle : {},
  edit : { n: bool },
  ghost: { t: enumOf("RvEmpty") },
});

const shapes = state("rv.shapes", setOf(ref(Shape)));
const circles = state("rv.circles", setOf(ref(Circle)));
const squares = state("rv.squares", orderedSet(ref(Square)));
const bigs = state("rv.bigs", setOf(ref(Big)));
const hover = state("rv.hover", optional(ref(Shape)));
const active = state("rv.active", optional(ref(Circle)));
const pick = state("rv.pick", optional(ref(Square)));
const mode = state("rv.mode", Mode);
const modeOpt = state("rv.modeOpt", optional(Mode));
const modes = state("rv.modes", setOf(Mode));

const refSets = [shapes, circles, squares, bigs];
const refOpts = [hover, active, pick];
const CONSTS = ["k1", "k2"];

// non-constant elements, each of a fixed kind
const FIXED: readonly (readonly [string, Kind])[] = [
  ["xp", Shape],
  ["xc", Circle],
  ["xb", Big],
  ["xs", Square],
  ["xs2", Square],
];

const V_IDLE = { tag: "idle" };
const V_IDLE2 = { tag: "idle" };
const V_E0 = { tag: "edit", n: false };
const V_E1 = { tag: "edit", n: true };
const VARIANTS = [V_IDLE, V_IDLE2, V_E0, V_E1];

function descends(k: Kind, from: Kind): boolean {
  for (let at: Kind | undefined = k; at !== undefined; at = at.parent) {
    if (at === from) {
      return true;
    }
  }
  return false;
}

function subsetsOf<T>(items: readonly T[]): T[][] {
  let out: T[][] = [[]];
  for (const item of items) {
    out = out.concat(out.map((s) => [...s, item]));
  }
  return out;
}

function collect(p: Pred, out: Set<Term>): Set<Term> {
  switch (p.op) {
    case "const":
      return out;
    case "and":
    case "or":
      p.args.forEach((a) => collect(a, out));
      return out;
    case "not":
      return collect(p.arg, out);
    default:
      out.add(p.term);
      if ("of" in p) {
        out.add(p.of);
      }
      return out;
  }
}

function membersOf(v: unknown): unknown[] {
  if (v === undefined) {
    return [];
  }
  if (Array.isArray(v)) {
    return v;
  }
  return v instanceof Set ? [...(v as Set<unknown>)] : [];
}

function sizeOf(v: unknown): number {
  if (v === undefined) {
    return 0;
  }
  return Array.isArray(v) || v instanceof Set ? membersOf(v).length : 1;
}

/** Evaluates a predicate without any helper from the checker. */
export function truth(p: Pred, at: ReadonlyMap<Term, unknown>): boolean {
  switch (p.op) {
    case "const":
      return p.value;
    case "and":
      return p.args.every((a) => truth(a, at));
    case "or":
      return p.args.some((a) => truth(a, at));
    case "not":
      return !truth(p.arg, at);
    case "eq":
      return at.get(p.term) === p.value;
    case "in":
      return p.values.some((v) => v === at.get(p.term));
    case "is": {
      const v = at.get(p.term);
      return typeof v === "object" && v !== null && (v as { tag?: unknown }).tag === p.tag;
    }
    case "empty":
      return sizeOf(at.get(p.term)) === 0;
    case "atLeast":
      return sizeOf(at.get(p.term)) >= p.n;
    case "contains":
      return membersOf(at.get(p.term)).includes(p.value);
    case "within": {
      const of = membersOf(at.get(p.of));
      return membersOf(at.get(p.term)).every((m) => of.includes(m));
    }
    case "member": {
      const v = at.get(p.term);
      return v !== undefined && membersOf(at.get(p.of)).includes(v);
    }
  }
}

function domain(type: StateType, elements: readonly (readonly [string, Kind])[]): unknown[] {
  const refsOf = (k: Kind) => elements.filter(([, ek]) => descends(ek, k)).map(([id]) => id);
  switch (type.t) {
    case "ref":
      return refsOf(type.kind);
    case "variant":
      return VARIANTS;
    case "optional":
      return [undefined, ...domain(type.of, elements)];
    case "set": {
      const members = domain(type.of, elements);
      return subsetsOf(members).map((s) => (type.ordered ? s : new Set(s)));
    }
    default:
      throw new Error(`no domain for ${type.t}`);
  }
}

const LIMIT = 150_000;

/**
 * Tells whether some concrete state satisfies p, enumerating every kind the constants may have.
 * Returns undefined when the state space is too large to enumerate.
 */
export function bruteSat(p: Pred): boolean | undefined {
  const terms = [...collect(p, new Set())];
  for (const k1 of KINDS) {
    for (const k2 of KINDS) {
      const elements: (readonly [string, Kind])[] = [["k1", k1], ["k2", k2], ...FIXED];
      const domains = terms.map((t) => domain(t.type, elements));
      if (domains.reduce((n, d) => n * d.length, 1) > LIMIT) {
        return undefined;
      }
      const at = new Map<Term, unknown>();
      const walk = (i: number): boolean => {
        if (i === terms.length) {
          return truth(p, at);
        }
        for (const v of domains[i]) {
          at.set(terms[i], v);
          if (walk(i + 1)) {
            return true;
          }
        }
        return false;
      };
      if (walk(0)) {
        return true;
      }
    }
  }
  return false;
}

/** Keeps the assumptions that share a term with the question, directly or through each other. */
function sharing(preds: readonly Pred[], assume: readonly Pred[]): Pred[] {
  const terms = new Set<Term>();
  preds.forEach((p) => collect(p, terms));
  const picked = new Set<Pred>();
  for (let grew = true; grew;) {
    grew = false;
    for (const a of assume) {
      const own = [...collect(a, new Set())];
      if (!picked.has(a) && own.some((t) => terms.has(t))) {
        picked.add(a);
        own.forEach((t) => terms.add(t));
        grew = true;
      }
    }
  }
  return assume.filter((a) => picked.has(a));
}

export interface SearchReport {
  generated: number;
  skipped: number;
  impliesUnknown: number;
  satUnknown: number;
  falseProofs: string[];
  falseRefutations: string[];
  falseExistence: string[];
  falseNonExistence: string[];
  /** Disagreements that vanish when assumptions sharing no term with the question are dropped. */
  onlyThroughUnsharedAssumptions: string[];
}

export function search(solver: SolverUnderTest, count: number, seed0: number): SearchReport {
  let seed = seed0;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const choose = <T>(items: readonly T[]): T => items[rnd(items.length)];
  const atom = (): Pred => {
    switch (rnd(13)) {
      case 0:
        return eq(choose(refOpts), choose(CONSTS));
      case 1:
        return oneOf(choose(refOpts), ...CONSTS);
      case 2:
        return isEmpty(choose([...refSets, ...refOpts, modes, modeOpt]));
      case 3:
        return atLeast(choose([...refSets, modes]), choose([-1, 0, 1, 2, 3]));
      case 4:
        return contains(choose(refSets), choose(CONSTS));
      case 5:
        return within(choose(refSets), choose(refSets));
      case 6:
        return memberOf(choose(refOpts), choose(refSets));
      case 7:
        return is(choose([mode, modeOpt]), choose(["idle", "edit", "ghost", "bogus"]));
      case 8:
        return eq(mode, "idle");
      case 9:
        return memberOf(choose([mode, modeOpt]), modes);
      case 10:
        return atLeast(choose(refSets), choose([-1, 0, 1, 2]));
      case 11:
        return memberOf(choose(refOpts), choose(refSets));
      default:
        return within(choose(refSets), choose(refSets));
    }
  };
  const gen = (d: number): Pred => {
    if (d === 0 || rnd(3) === 0) {
      return atom();
    }
    const k = rnd(3);
    return k === 0
      ? not(gen(d - 1))
      : k === 1
        ? and(gen(d - 1), gen(d - 1))
        : or(gen(d - 1), gen(d - 1));
  };
  const text = (label: string, p: Pred, q: Pred | undefined, a: readonly Pred[]) =>
    `${label}: p=${JSON.stringify(p)} q=${JSON.stringify(q)} a=${JSON.stringify(a)}`;

  const report: SearchReport = {
    generated                     : count,
    skipped                       : 0,
    impliesUnknown                : 0,
    satUnknown                    : 0,
    falseProofs                   : [],
    falseRefutations              : [],
    falseExistence                : [],
    falseNonExistence             : [],
    onlyThroughUnsharedAssumptions: [],
  };
  for (let i = 0; i < count; i++) {
    const p = gen(2);
    const q = gen(2);
    const a = rnd(3) === 0 ? [] : rnd(2) === 0 ? [gen(1)] : [gen(1), gen(1)];
    // the assumptions alone must allow some state, or every answer is vacuous
    const assumable = bruteSat(and(...a));
    const cex = bruteSat(and(...a, p, not(q)));
    const sat = bruteSat(and(...a, p));
    if (assumable !== true || cex === undefined || sat === undefined) {
      report.skipped++;
      continue;
    }
    const shared = sharing([p, q], a);
    const cexShared = bruteSat(and(...shared, p, not(q)));
    const r = solver.implies(p, q, a).status;
    if (r === "unknown") {
      report.impliesUnknown++;
    } else if (r === "holds" && cex) {
      report.falseProofs.push(text("implies holds", p, q, a));
    } else if (r === "fails" && !cex) {
      const label = cexShared ? "onlyThroughUnshared implies" : "implies fails";
      (cexShared ? report.onlyThroughUnsharedAssumptions : report.falseRefutations).push(
        text(label, p, q, a)
      );
    }
    const s = solver.satisfiable(p, a).status;
    const satShared = bruteSat(and(...sharing([p], a), p));
    if (s === "unknown") {
      report.satUnknown++;
    } else if (s === "no" && sat) {
      report.falseNonExistence.push(text("satisfiable no", p, undefined, a));
    } else if (s === "yes" && !sat) {
      const label = satShared ? "onlyThroughUnshared satisfiable" : "satisfiable yes";
      (satShared ? report.onlyThroughUnsharedAssumptions : report.falseExistence).push(
        text(label, p, undefined, a)
      );
    }
  }
  return report;
}
