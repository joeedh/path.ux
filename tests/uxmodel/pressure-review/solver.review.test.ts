// Review probes for the solver fixes (a5e2e960, 3587aa91). `// FIXED:` marks an output that was
// wrong and is now asserted correct, `// OK:` one that was right all along
import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { Model, type Rule } from "../../../scripts/uxmodel/model";
import {
  always,
  and,
  atLeast,
  contains,
  eq,
  isEmpty,
  memberOf,
  nonEmpty,
  not,
  state,
  within,
  type Pred,
} from "../../../scripts/uxmodel/predicate";
import { implies, satisfiable } from "../../../scripts/uxmodel/solve";
import { kind, num, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { search } from "./search";

const Shape = kind("SrShape");
const Circle = kind("SrCircle", Shape);
const Big = kind("SrBig", Circle);
const Square = kind("SrSquare", Shape);

function enabledRule(model: Model, requires: Pred, rules: Rule[] = [], when: Pred = always) {
  model.addCommand({ id: "act", name: "Act", requires, opaque: false, reads: [] });
  const rule: Rule = {
    kind   : "enabled",
    id     : "enabled",
    why    : "review",
    command: "act",
    when,
    expect: true,
  };
  return check(model, { name: "review", rules: [...rules, rule] });
}

describe("review: solver", () => {
  it("SR1 an assumption tied to the question only through disjoint kinds is dropped", () => {
    const squares = state("sr1.squares", setOf(ref(Square)));
    const circle = state("sr1.circle", optional(ref(Circle)));
    // FIXED: relevantTo keeps an assumption whose kinds exclude a kind the question reads
    expect(satisfiable(eq(circle, "origin"), [contains(squares, "origin")]).status).toBe("no");
    expect(implies(always, not(eq(circle, "origin")), [contains(squares, "origin")]).status).toBe(
      "holds"
    );

    // the same through check(): a false violation of an `enabled` rule
    const model = new Model();
    model.addTerm(squares);
    model.addTerm(circle);
    const invariant: Rule = {
      kind : "invariant",
      id   : "origin-is-a-square",
      why  : "review",
      holds: contains(squares, "origin"),
    };
    const findings = enabledRule(model, not(eq(circle, "origin")), [invariant]);
    // FIXED: the invariant is kept, and the rule is proved from it
    expect(findings.find((f) => f.rule === "enabled")).toMatchObject({
      status: "proved",
      given : ["origin-is-a-square"],
    });
  });

  it("SR1b two invariants that contradict only through kinds are not reported", () => {
    const squares = state("sr1b.squares", setOf(ref(Square)));
    const circle = state("sr1b.circle", optional(ref(Circle)));
    const model = new Model();
    model.addTerm(squares);
    model.addTerm(circle);
    const rules: Rule[] = [
      { kind: "invariant", id: "a", why: "review", holds: contains(squares, "origin") },
      { kind: "invariant", id: "b", why: "review", holds: eq(circle, "origin") },
    ];
    const findings = enabledRule(model, eq(circle, "origin"), rules);
    // FIXED: the contradiction test follows kinds, and a rule resting on both is not proved
    expect(findings.filter((f) => f.status === "violated").map((f) => f.rule)).toEqual(["a", "b"]);
    expect(findings.find((f) => f.rule === "enabled")).toMatchObject({
      status: "unverified",
      given : ["a", "b"],
    });
  });

  it("SR2 atLeast with n = NaN takes every stand-in away", () => {
    const s = state("sr2.s", setOf(ref(Shape)));
    // FIXED: a threshold that is not a whole number is answered unknown
    expect(satisfiable(and(nonEmpty(s), not(atLeast(s, Number.NaN)))).status).toBe("unknown");
    const findings = enabledRule(new Model(), atLeast(s, Number.NaN), [], nonEmpty(s));
    // FIXED: atLeast(s, NaN) is never true, and the rule is not proved
    expect(findings.find((f) => f.rule === "enabled")?.status).toBe("unverified");
    // Infinity no longer asks for endless stand-ins, and a fraction is unknown as well
    expect(satisfiable(atLeast(s, Number.POSITIVE_INFINITY)).status).toBe("unknown");
    expect(implies(atLeast(s, 1.5), nonEmpty(s)).status).toBe("unknown");
  });

  it("SR2b atLeast with n = 0, -3 and 50", () => {
    const s = state("sr2b.s", setOf(ref(Shape)));
    // OK: zero and negative thresholds hold of every set
    expect(implies(always, atLeast(s, 0)).status).toBe("holds");
    expect(implies(always, atLeast(s, -3)).status).toBe("holds");
    // OK: a threshold larger than the enumerable universe is unknown, not refuted
    expect(satisfiable(atLeast(s, 50)).status).toBe("unknown");
    expect(implies(atLeast(s, 50), nonEmpty(s)).status).toBe("unknown");
  });

  it("SR3 a named constant that starts with the stand-in prefix passes the replay as any element", () => {
    const n = state("sr3.n", num);
    // FIXED: replay accepts only the stand-ins the search made, so the string is caught
    expect(satisfiable(eq(n, "\u0000x")).status).toBe("unknown");
    expect(enabledRule(new Model(), not(eq(n, "\u0000x")))[0].status).toBe("unverified");
    // OK: an ordinary string constant on a number term is caught by the replay
    expect(satisfiable(eq(n, "x")).status).toBe("unknown");
  });

  it("SR4 three levels of kinds, and the root kind against a sub-kind", () => {
    const shape = state("sr4.shape", optional(ref(Shape)));
    const circles = state("sr4.circles", setOf(ref(Circle)));
    const bigs = state("sr4.bigs", setOf(ref(Big)));
    const squares = state("sr4.squares", setOf(ref(Square)));
    // OK: a shape can be among the circles and among the bigs at once
    expect(satisfiable(and(memberOf(shape, circles), memberOf(shape, bigs))).status).toBe("yes");
    // OK: never among the bigs and the squares at once
    expect(satisfiable(and(memberOf(shape, bigs), memberOf(shape, squares))).status).toBe("no");
    // OK: bigs within squares forces bigs empty
    expect(implies(within(bigs, squares), isEmpty(bigs)).status).toBe("holds");
    // OK: circles within bigs does not force circles empty
    expect(implies(within(circles, bigs), isEmpty(circles)).status).toBe("fails");
  });

  it("SR5 the search over kinds, variants and atLeast", () => {
    const report = search({ implies, satisfiable }, 1500, 777);
    // OK: no disagreement with the evaluator
    expect(report.falseProofs).toEqual([]);
    expect(report.falseRefutations).toEqual([]);
    expect(report.falseExistence).toEqual([]);
    expect(report.falseNonExistence).toEqual([]);
    // FIXED: relevantTo follows kinds, so no assumption the kinds tie to the question is dropped
    expect(report.onlyThroughUnsharedAssumptions).toEqual([]);
    // 885 cases decided by the evaluator; the solver before the fixes left 118 and 9 unknown
    expect(report.generated - report.skipped).toBe(885);
    // the split search decided 7 that were too large to enumerate whole
    expect(report.impliesUnknown).toBe(315);
    expect(report.satUnknown).toBe(132);
  }, 600_000);
});
