// The solver searches each group of conjuncts that share no term alone; this holds it to the
// search over every term at once, on random small conjunctions
import { describe, expect, it } from "vitest";

import {
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  predText,
  isEmpty,
  nonEmpty,
  not,
  or,
  state,
  within,
  type Pred,
} from "../../scripts/uxmodel/predicate";
import { satisfiable, satisfiableWhole } from "../../scripts/uxmodel/solve";
import { bool, enumOf, kind, optional, ref, setOf } from "../../scripts/uxmodel/types";

const shape = kind("split.shape");
const layer = kind("split.layer");
const T = {
  a     : state("split.a", bool),
  b     : state("split.b", bool),
  c     : state("split.c", bool),
  mode  : state("split.mode", enumOf("SplitMode", "draw", "pick", "pan")),
  sel   : state("split.sel", setOf(ref(shape))),
  all   : state("split.all", setOf(ref(shape))),
  active: state("split.active", optional(ref(shape))),
  layers: state("split.layers", setOf(ref(layer))),
};

/** A small seeded generator, so a failure names a case that can be run again. */
function random(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

function atom(pick: (n: number) => number): Pred {
  const bools = [T.a, T.b, T.c];
  const sets = [T.sel, T.all, T.layers];
  switch (pick(9)) {
    case 0:
      return eq(bools[pick(3)], pick(2) === 0);
    case 1:
      return eq(T.mode, ["draw", "pick", "pan"][pick(3)]);
    case 2:
      return nonEmpty(sets[pick(3)]);
    case 3:
      return isEmpty(sets[pick(3)]);
    case 4:
      return within(T.sel, T.all);
    case 5:
      return atLeast(sets[pick(3)], pick(3));
    case 6:
      return contains(T.sel, "s1");
    case 7:
      return eq(T.active, pick(2) === 0 ? "s1" : "s2");
    default:
      return pick(2) === 0 ? not(atom(pick)) : or(atom(pick), atom(pick));
  }
}

const CASES = 600;

describe("the split search", () => {
  it("finds a state where sets of two unrelated kinds both have members", () => {
    // the whole search once took the first stand-in of each universe for one element
    const query = and(nonEmpty(T.layers), nonEmpty(T.all));
    expect(satisfiable(query).status).toBe("yes");
    expect(satisfiableWhole(query).status).toBe("yes");
  });

  it(`decides ${CASES} random conjunctions as the whole search does`, () => {
    const seen = { yes: 0, no: 0, unknown: 0 };
    for (let seed = 1; seed <= CASES; seed++) {
      const pick = random(seed);
      const parts = Array.from({ length: 1 + pick(6) }, () => atom(pick));
      const query = and(...parts);
      const split = satisfiable(query);
      const whole = satisfiableWhole(query);
      expect(split.status, `seed ${seed}: ${predText(query)}`).toBe(whole.status);
      seen[split.status]++;
      // a witness of either one satisfies the query the other was asked
      for (const found of [split, whole]) {
        if (found.status === "yes") {
          expect(
            evalPred(query, (term) => found.witness.get(term)),
            `seed ${seed}`
          ).toBe(true);
        }
      }
    }
    // both answers turn up often enough for the comparison to say something
    expect(seen.yes).toBeGreaterThan(CASES / 10);
    expect(seen.no).toBeGreaterThan(CASES / 10);
  });
});
