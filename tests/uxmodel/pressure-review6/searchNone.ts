// A search in the manner of review 2's, over terms that name a value for none, one of each type.
// The judge is the library's own evaluator, run over host values that include each none value
import {
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  is,
  isEmpty,
  memberOf,
  not,
  oneOf,
  or,
  state,
  termsOf,
  within,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { implies, satisfiable } from "../../../scripts/uxmodel/solve";
import {
  bool,
  enumOf,
  kind,
  num,
  optional,
  orderedSet,
  ref,
  setOf,
  str,
  variant,
  type StateType,
} from "../../../scripts/uxmodel/types";

const Shape = kind("R6NShape");
const Mode = variant("R6NMode", { idle: {}, edit: { n: bool } });

/** One term with a value for none of each type a none can sit on, keyed by a short name. */
export const NONE_TERMS = {
  bool       : state("r6n.bool", bool, { none: false }),
  number     : state("r6n.number", num, { none: -1 }),
  string     : state("r6n.string", str, { none: "none" }),
  enumInside : state("r6n.enumIn", enumOf("R6NOnOff", "on", "off"), { none: "off" }),
  enumOutside: state("r6n.enumOut", enumOf("R6NXY", "x", "y"), { none: "" }),
  variant    : state("r6n.variant", Mode, { none: -1 }),
  ref        : state("r6n.ref", ref(Shape), { none: -1 }),
  optional   : state("r6n.optional", optional(ref(Shape)), { none: -1 }),
  set        : state("r6n.set", setOf(ref(Shape)), { none: -1 }),
  orderedSet : state("r6n.ordered", orderedSet(ref(Shape)), { none: -1 }),
};

const plainSet = state("r6n.plainSet", setOf(ref(Shape)));
const plainOpt = state("r6n.plainOpt", optional(ref(Shape)));
const plainNum = state("r6n.plainNum", num);

const ELEMENTS: readonly (string | number)[] = ["k1", -1, "x1", "x2"];
const VARIANTS = [{ tag: "idle" }, { tag: "edit", n: false }, { tag: "edit", n: true }];

function subsetsOf<T>(items: readonly T[]): T[][] {
  let out: T[][] = [[]];
  for (const item of items) {
    out = out.concat(out.map((s) => [...s, item]));
  }
  return out;
}

/** The values a host can hold for a term: every value of its type, and each spelling of unset. */
function hostValues(term: Term): unknown[] {
  const typed = (type: StateType): unknown[] => {
    switch (type.t) {
      case "bool":
        return [false, true];
      case "number":
        return [-1, 0, 1, 2, 5];
      case "string":
        return ["none", "a", "b", "z"];
      case "enum":
        return [...type.values];
      case "variant":
        return VARIANTS;
      case "ref":
        return [...ELEMENTS];
      case "optional":
        return [undefined, ...typed(type.of)];
      case "set":
        return subsetsOf(ELEMENTS).map((s) => (type.ordered ? s : new Set(s)));
    }
  };
  const values = typed(term.type);
  if (term.none === undefined && term.type.t !== "optional") {
    return values;
  }
  // a term that can be unset may be held unset in any of the three spellings
  const unset = [undefined, null, ...(term.none === undefined ? [] : [term.none])];
  return [...values, ...unset.filter((value) => !values.includes(value))];
}

const LIMIT = 300_000;

/** Decides a predicate in one host state. */
export type Judge = (p: Pred, at: ReadonlyMap<Term, unknown>) => boolean;

/** The library's own evaluator, which the solver also uses. */
export const libraryJudge: Judge = (p, at) => evalPred(p, (term) => at.get(term));

/** Calls `visit` with each host state of the terms p reads, until it returns true. */
function someState(
  p: Pred,
  visit: (at: ReadonlyMap<Term, unknown>) => boolean
): boolean | undefined {
  const terms = [...new Set(termsOf(p))];
  const domains = terms.map(hostValues);
  if (domains.reduce((n, d) => n * d.length, 1) > LIMIT) {
    return undefined;
  }
  const at = new Map<Term, unknown>();
  const walk = (i: number): boolean =>
    i === terms.length
      ? visit(at)
      : domains[i].some((value) => {
          at.set(terms[i], value);
          return walk(i + 1);
        });
  return walk(0);
}

/** Tells whether some host state satisfies p, or undefined when there are too many states. */
export function hostSat(p: Pred, judge: Judge = libraryJudge): boolean | undefined {
  return someState(p, (at) => judge(p, at));
}

export interface NoneReport {
  generated: number;
  skipped: number;
  /** How many decided questions read a none term of each type. */
  decidedByType: Record<string, number>;
  impliesUnknown: number;
  satUnknown: number;
  wrong: string[];
  /** Predicates on which `judge` and `other` decide some host state differently. */
  judgesDisagree: string[];
}

/**
 * Compares the solver with `judge` over generated predicates. With `other`, it also lists each
 * predicate on which the two judges differ in some host state.
 */
export function searchNone(
  count: number,
  seed0: number,
  judge: Judge = libraryJudge,
  other?: Judge
): NoneReport {
  let seed = seed0;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  const choose = <T>(items: readonly T[]): T => items[rnd(items.length)];
  const T = NONE_TERMS;
  const sets = [T.set, T.orderedSet, plainSet];
  const singles = [T.ref, T.optional, plainOpt];

  const atom = (): Pred => {
    switch (rnd(14)) {
      case 0:
        return eq(choose([T.bool]), choose([true, false]));
      case 1:
        return choose([eq(T.number, choose([-1, 1, 2])), eq(plainNum, choose([-1, 1]))]);
      case 2:
        return oneOf(T.string, ...choose([["none"], ["a", "none"], ["a", "b"]]));
      case 3:
        return eq(choose([T.enumInside, T.enumOutside]), choose(["on", "off", "x", ""]));
      case 4:
        return is(T.variant, choose(["idle", "edit", "bogus"]));
      case 5:
        return eq(choose([...singles, ...sets]), choose<string | number>([-1, "k1"]));
      case 6:
        return isEmpty(choose([...Object.values(T), plainSet, plainOpt]));
      case 7:
        return atLeast(choose(sets), choose([0, 1, 2]));
      case 8:
        return contains(choose(sets), choose<string | number>(["k1", -1]));
      case 9:
        return within(choose(sets), choose(sets));
      case 10:
        return memberOf(choose(singles), choose(sets));
      case 11:
        return oneOf(choose(singles), -1, "k1");
      case 12:
        return eq(T.variant, -1);
      default:
        return isEmpty(choose([T.bool, T.number, T.string, T.enumInside, T.enumOutside]));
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
  const names = new Map(Object.entries(T).map(([name, term]) => [term, name]));
  const text = (label: string, ...preds: Pred[]) => `${label}: ${JSON.stringify(preds)}`;

  const report: NoneReport = {
    generated     : count,
    skipped       : 0,
    decidedByType : {},
    impliesUnknown: 0,
    satUnknown    : 0,
    wrong         : [],
    judgesDisagree: [],
  };
  for (let i = 0; i < count; i++) {
    const p = gen(2);
    const q = gen(1);
    const a = rnd(2) === 0 ? [] : [atom()];
    if (other !== undefined) {
      for (const pred of [p, q, ...a]) {
        if (someState(pred, (at) => judge(pred, at) !== other(pred, at)) === true) {
          report.judgesDisagree.push(text("judges differ", pred));
        }
      }
    }
    const sat = hostSat(and(...a, p), judge);
    const cex = hostSat(and(...a, p, not(q)), judge);
    if (sat === undefined || cex === undefined || hostSat(and(...a), judge) !== true) {
      report.skipped++;
      continue;
    }
    let decided = false;
    const r = implies(p, q, a).status;
    if (r === "unknown") {
      report.impliesUnknown++;
    } else {
      decided = true;
      if ((r === "holds") === cex) {
        report.wrong.push(text(`implies ${r}`, p, q, ...a));
      }
    }
    const s = satisfiable(p, a).status;
    if (s === "unknown") {
      report.satUnknown++;
    } else {
      decided = true;
      if ((s === "yes") !== sat) {
        report.wrong.push(text(`satisfiable ${s}`, p, ...a));
      }
    }
    if (decided) {
      for (const term of new Set(termsOf(and(p, q, ...a)))) {
        const name = names.get(term);
        if (name !== undefined) {
          report.decidedByType[name] = (report.decidedByType[name] ?? 0) + 1;
        }
      }
    }
  }
  return report;
}
