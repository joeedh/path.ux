// Review 19 probes: the split search held to an independent brute force over tiny worlds
import { describe, expect, it } from "vitest";
import {
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  isEmpty,
  memberOf,
  nonEmpty,
  not,
  or,
  predText,
  state,
  termsOf,
  within,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { implies, satisfiable, satisfiableWhole } from "../../../scripts/uxmodel/solve";
import { bool, enumOf, kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";

const shape = kind("r19.shape");
const circle = kind("r19.circle", shape);
const square = kind("r19.square", shape);
const layer = kind("r19.layer");
const T = {
  a       : state("r19.a", bool),
  b       : state("r19.b", bool),
  mode    : state("r19.mode", enumOf("R19Mode", "draw", "pick", "pan")),
  tag     : state("r19.tag", enumOf("R19Tag", "p", "q", "none"), { none: "none" }),
  sel     : state("r19.sel", setOf(ref(shape))),
  all     : state("r19.all", setOf(ref(shape))),
  circles : state("r19.circles", setOf(ref(circle))),
  squares : state("r19.squares", setOf(ref(square))),
  active  : state("r19.active", optional(ref(shape))),
  layers  : state("r19.layers", setOf(ref(layer))),
  curLayer: state("r19.curLayer", optional(ref(layer))),
};

function random(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

const shapeSets = [T.sel, T.all, T.circles, T.squares];
function atom(pick: (n: number) => number, depth = 0): Pred {
  switch (pick(depth > 1 ? 12 : 14)) {
    case 0:
      return eq([T.a, T.b][pick(2)], pick(2) === 0);
    case 1:
      return eq(T.mode, ["draw", "pick", "pan"][pick(3)]);
    case 2:
      return eq(T.tag, ["p", "q", "none"][pick(3)]);
    case 3:
      return nonEmpty([...shapeSets, T.layers][pick(5)]);
    case 4:
      return isEmpty([...shapeSets, T.layers][pick(5)]);
    case 5: {
      const pairs: [Term, Term][] = [
        [T.sel, T.all],
        [T.circles, T.all],
        [T.squares, T.sel],
        [T.circles, T.sel],
        [T.all, T.sel],
      ];
      const [x, y] = pairs[pick(pairs.length)];
      return within(x, y);
    }
    case 6:
      return atLeast([...shapeSets, T.layers][pick(5)], pick(4));
    case 7:
      return contains(shapeSets[pick(4)], ["s1", "s2"][pick(2)]);
    case 8:
      return eq(T.active, ["s1", "s2"][pick(2)]);
    case 9:
      return memberOf(T.active, shapeSets[pick(4)]);
    case 10:
      return pick(2) === 0 ? contains(T.layers, "l1") : eq(T.curLayer, "l1");
    case 11:
      return memberOf(T.curLayer, T.layers);
    case 12:
      return not(atom(pick, depth + 1));
    default:
      return or(atom(pick, depth + 1), atom(pick, depth + 1));
  }
}

function subsets<X>(items: readonly X[]): Set<X>[] {
  let out: X[][] = [[]];
  for (const item of items) {
    out = out.concat(out.map((s) => [...s, item]));
  }
  return out.map((s) => new Set(s));
}
const SHAPES = ["s1", "s2", "u1", "u2"];
const LAYERS = ["l1", "v1", "v2"];
function domain(term: Term): unknown[] {
  switch (term) {
    case T.a:
    case T.b:
      return [false, true];
    case T.mode:
      return ["draw", "pick", "pan"];
    case T.tag:
      return ["p", "q", "none", undefined];
    case T.active:
      return [undefined, ...SHAPES];
    case T.curLayer:
      return [undefined, ...LAYERS];
    case T.layers:
      return subsets(LAYERS);
    default:
      return subsets(SHAPES);
  }
}

// whether some tiny world satisfies the query, with no element both a circle and a square
function brute(query: Pred): boolean | undefined {
  const terms = [...new Set(termsOf(query))];
  const domains = terms.map(domain);
  if (domains.reduce((n, d) => n * d.length, 1) > 3_000_000) {
    return undefined;
  }
  const current: unknown[] = domains.map((d) => d[0]);
  const read = (t: Term) => current[terms.indexOf(t)];
  const ok = () => {
    const c = terms.includes(T.circles) ? (read(T.circles) as Set<string>) : new Set<string>();
    const s = terms.includes(T.squares) ? (read(T.squares) as Set<string>) : new Set<string>();
    return [...c].every((x) => !s.has(x)) && evalPred(query, read);
  };
  const walk = (i: number): boolean => {
    if (i === terms.length) {
      return ok();
    }
    for (const v of domains[i]) {
      current[i] = v;
      if (walk(i + 1)) {
        return true;
      }
    }
    return false;
  };
  return walk(0);
}

describe("review19: the split search against a brute force", () => {
  it(
    "2000 random conjunctions over two root kinds, a hierarchy, optionals and none",
    { timeout: 600000 },
    () => {
      const wrong: string[] = [];
      const tally = { yes: 0, no: 0, unknown: 0, skipped: 0, wholeDiffers: 0 };
      for (let seed = 1; seed <= 2000; seed++) {
        const pick = random(seed * 7919);
        const query = and(...Array.from({ length: 1 + pick(5) }, () => atom(pick)));
        const truth = brute(query);
        const split = satisfiable(query);
        const whole = satisfiableWhole(query);
        tally[split.status]++;
        if (split.status !== whole.status) {
          tally.wholeDiffers++;
          expect(whole.status === "unknown" || split.status === "unknown").toBe(true);
        }
        if (truth === undefined) {
          tally.skipped++;
          continue;
        }
        if (split.status === "no" && truth) {
          wrong.push(`seed ${seed}: split says no, a world exists: ${predText(query)}`);
        }
        if (split.status === "yes") {
          const w = split.witness;
          const c = (w.get(T.circles) as Set<unknown> | undefined) ?? new Set();
          const s = (w.get(T.squares) as Set<unknown> | undefined) ?? new Set();
          if (!evalPred(query, (t) => w.get(t)) || [...c].some((x) => s.has(x))) {
            wrong.push(`seed ${seed}: split witness does not hold: ${predText(query)}`);
          }
          if (!truth) {
            // a yes with no tiny world may only mean the tiny world is too small
          }
        }
      }
      expect(wrong).toEqual([]);
    }
  );

  it("tied groups: a hierarchy, a definition-like assumption and a none value", () => {
    // circles and squares share a root, so they cannot share an element although no term is shared
    expect(satisfiable(and(contains(T.circles, "s1"), contains(T.squares, "s1"))).status).toBe(
      "no"
    );
    // a term tied to another only through an assumption is searched with it
    const r = implies(eq(T.a, true), eq(T.b, true), [or(not(eq(T.a, true)), eq(T.b, true))]);
    expect(r.status).toBe("holds");
    // none on one side, a closed enum on the other, joined through an or
    expect(satisfiable(and(eq(T.tag, "none"), not(eq(T.tag, "none")))).status).toBe("no");
    // two roots apart: both non-empty, and one constant name in each
    expect(
      satisfiable(and(contains(T.layers, "x"), contains(T.all, "x"), nonEmpty(T.circles))).status
    ).toBe("yes");
  });

  it("cost: 300 unrelated conjuncts and a 60-way chain", { timeout: 600000 }, () => {
    const many = Array.from({ length: 300 }, (_, i) => eq(state(`r19.f${i}`, bool), i % 2 === 0));
    expect(satisfiable(and(...many, atLeast(T.all, 5))).status).toBe("yes");
    // a chain ties every term into one group, which is searched whole and given up on
    const chain = many.map((p, i) => (i === 0 ? p : or(not(many[i - 1]), p)));
    expect(satisfiable(and(...chain.slice(0, 60))).status).toBe("unknown");
  });
});
