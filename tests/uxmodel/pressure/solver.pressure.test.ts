import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { Model, type Rule } from "../../../scripts/uxmodel/model";
import {
  always,
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  isEmpty,
  memberOf,
  never,
  nonEmpty,
  not,
  or,
  state,
  within,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { implies, satisfiable } from "../../../scripts/uxmodel/solve";
import {
  bool,
  kind,
  num,
  optional,
  orderedSet,
  ref,
  setOf,
  str,
  validateValue,
  variant,
} from "../../../scripts/uxmodel/types";

function guarantee(requires: Pred, when = always, expectEnabled = true) {
  const model = new Model();
  model.addCommand({ id: "action", name: "Action", requires, opaque: false, reads: [] });
  const rule: Rule = {
    kind: "enabled",
    id: "guarantee",
    why: "pressure",
    command: "action",
    when,
    expect: expectEnabled,
  };
  return check(model, { name: "pressure", rules: [rule] }).find((f) => f.rule === rule.id)!;
}

function subsets<T>(members: T[]): T[][] {
  return members.reduce<T[][]>(
    (sets, member) => [...sets, ...sets.map((s) => [...s, member])],
    [[]]
  );
}

// This evaluator does not call evalPred or any solver helper
function independent(p: Pred, values: ReadonlyMap<Term, unknown>): boolean {
  const members = (t: Term) => [...(values.get(t) as Iterable<unknown>)];
  const size = (t: Term) => {
    const v = values.get(t);
    return v == null ? 0 : Array.isArray(v) ? v.length : v instanceof Set ? v.size : 1;
  };
  switch (p.op) {
    case "const":
      return p.value;
    case "and":
      return p.args.every((a) => independent(a, values));
    case "or":
      return p.args.some((a) => independent(a, values));
    case "not":
      return !independent(p.arg, values);
    case "eq":
      return values.get(p.term) === p.value;
    case "in":
      return p.values.some((v) => v === values.get(p.term));
    case "is":
      return (values.get(p.term) as { tag: string })?.tag === p.tag;
    case "empty":
      return size(p.term) === 0;
    case "atLeast":
      return size(p.term) >= p.n;
    case "contains":
      return members(p.term).includes(p.value);
    case "within":
      return members(p.term).every((v) => members(p.of).includes(v));
    case "member":
      return values.get(p.term) != null && members(p.of).includes(values.get(p.term));
  }
}

describe("pressure: solver claims, with defects asserted as observations", () => {
  it("S1 proves a variant can never belong to a set that actually contains it", () => {
    const item = variant("Item", { Ready: { selected: bool } });
    const x = state("x", item);
    const items = state("items", setOf(item));
    const value = { tag: "Ready", selected: true };
    const values = new Map<Term, unknown>([
      [x, value],
      [items, new Set([value])],
    ]);
    for (const [term, v] of values) expect(validateValue(term.type, v)).toBeUndefined();
    const requirement = not(memberOf(x, items));
    expect(evalPred(requirement, (t) => values.get(t))).toBe(false);
    const actual = guarantee(requirement);
    expect(actual.status).toBe("proved");
    console.log("S1", actual, "valid concrete requirement=false");
  });

  it("S2 proves a variant set is empty if it is contained in another", () => {
    const item = variant("Item", { Ready: { selected: bool } });
    const a = state("a", orderedSet(item));
    const b = state("b", setOf(item));
    const value = { tag: "Ready", selected: true };
    const values = new Map<Term, unknown>([
      [a, [value]],
      [b, new Set([value])],
    ]);
    for (const [term, v] of values) expect(validateValue(term.type, v)).toBeUndefined();
    expect(independent(within(a, b), values)).toBe(true);
    expect(independent(isEmpty(a), values)).toBe(false);
    const actual = guarantee(isEmpty(a), within(a, b));
    expect(actual.status).toBe("proved");
    console.log("S2", actual, "a=b=[same Ready value]");
  });

  it("S3 a legal string constant collides with the solver's stand-in", () => {
    const x = state("x", str);
    const actual = guarantee(eq(x, "\u00000"));
    expect(actual.status).toBe("proved");
    expect(validateValue(x.type, "ordinary")).toBeUndefined();
    expect(evalPred(eq(x, "\u00000"), () => "ordinary")).toBe(false);
    console.log("S3", actual, "counterexample x=ordinary");
  });

  it("S4 negative atLeast erases witnesses needed by other atoms", () => {
    const x = state("x", str);
    const y = state("y", str);
    const s = state("s", setOf(str));
    const possible = and(atLeast(s, -10), memberOf(x, s), not(memberOf(y, s)));
    const values = new Map<Term, unknown>([
      [x, "a"],
      [y, "b"],
      [s, new Set(["a"])],
    ]);
    expect(independent(possible, values)).toBe(true);
    const actual = guarantee(not(possible));
    expect(actual.status).toBe("proved");
    console.log("S4", actual, "counterexample x=a y=b s={a}");
  });

  it("S5 variant fields are absent from a refutation that uses an impossible tag", () => {
    const mode = state(
      "mode",
      variant("Mode", {
        Impossible: { members: { t: "enum", name: "Empty", values: [] } },
        Ready: {},
      })
    );
    const result = implies(always, { op: "is", term: mode, tag: "Ready" });
    expect(result.status).toBe("fails");
    if (result.status !== "fails") throw new Error("expected the observed refutation");
    expect(validateValue(mode.type, result.witness.get(mode))).toBeDefined();
    expect(guarantee({ op: "is", term: mode, tag: "Ready" }).status).toBe("violated");
    console.log(
      "S5",
      [...result.witness].map(([t, v]) => [t.path, v]),
      "Ready is the only inhabitable tag"
    );
  });

  it("S6 cross element types stay unknown and ordinary optional witnesses remain distinct", () => {
    const x = state("x", optional(str));
    const y = state("y", optional(str));
    const a = state("a", setOf(str));
    const b = state("b", setOf(num));
    expect(implies(always, within(a, b)).status).toBe("unknown");
    expect(satisfiable(and(memberOf(x, a), nonEmpty(y), not(memberOf(y, a)))).status).toBe("yes");
    const root = kind("Root");
    const child = kind("Child", root);
    const roots = state("roots", setOf(ref(root)));
    const children = state("children", setOf(ref(child)));
    expect(implies(within(children, roots), within(children, roots)).status).toBe("holds");
    expect(guarantee(never, never).status).toBe("unverified");
  });

  it("S8 one variant tag can have several distinct valid members", () => {
    const items = state("items", setOf(variant("Item", { Ready: { selected: bool } })));
    const values = new Set([
      { tag: "Ready", selected: false },
      { tag: "Ready", selected: true },
    ]);
    expect(validateValue(items.type, values)).toBeUndefined();
    expect(evalPred(atLeast(items, 2), () => values)).toBe(true);
    const actual = guarantee(not(atLeast(items, 2)));
    expect(actual.status).toBe("proved");
    console.log("S8", actual, "two Ready members with distinct selected fields");
  });

  it("S7 compares 1200 generated implications with a separate evaluator on 256 small states", () => {
    const a = state("a", orderedSet(str));
    const b = state("b", setOf(str));
    const x = state("x", optional(str));
    const atoms = [
      isEmpty(a),
      nonEmpty(b),
      atLeast(a, 2),
      atLeast(b, 1),
      contains(a, "a"),
      contains(b, "b"),
      within(a, b),
      within(b, a),
      memberOf(x, a),
      memberOf(x, b),
      isEmpty(x),
      eq(x, "a"),
    ];
    const all: Map<Term, unknown>[] = [];
    for (const av of subsets(["a", "b", "c"]))
      for (const bv of subsets(["a", "b", "c"]))
        for (const xv of [undefined, "a", "b", "c"]) {
          all.push(
            new Map<Term, unknown>([
              [a, av],
              [b, new Set(bv)],
              [x, xv],
            ])
          );
        }
    let seed = 20261204;
    const next = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % n;
    };
    const atom = () => {
      const p = atoms[next(atoms.length)];
      return next(2) ? not(p) : p;
    };
    const formula = () => (next(2) ? and(atom(), atom()) : or(atom(), atom()));
    let proofs = 0;
    let refutations = 0;
    let unknown = 0;
    for (let i = 0; i < 1200; i++) {
      const p = formula();
      const q = formula();
      const result = implies(p, q);
      if (result.status === "holds") {
        proofs++;
        expect(
          all.some((v) => independent(p, v) && !independent(q, v)),
          `false proof at generated case ${i}`
        ).toBe(false);
      } else if (result.status === "fails") {
        refutations++;
        expect(independent(p, result.witness) && !independent(q, result.witness)).toBe(true);
        for (const [term, value] of result.witness)
          expect(validateValue(term.type, value)).toBeUndefined();
      } else unknown++;
    }
    expect(proofs).toBeGreaterThan(0);
    expect(refutations).toBeGreaterThan(0);
    console.log("S7", {
      generated: 1200,
      concreteStates: all.length,
      proofs,
      refutations,
      unknown,
    });
  });
});
