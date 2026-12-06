// Second review: relevance through chains of assumptions, kinds three deep, and atLeast edges.
// `// OK:` marks an output that is right today
import { describe, expect, it } from "vitest";
import {
  and,
  atLeast,
  contains,
  eq,
  memberOf,
  not,
  state,
  within,
} from "../../../scripts/uxmodel/predicate";
import { implies, satisfiable } from "../../../scripts/uxmodel/solve";
import { kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { search } from "./search2";

const Shape = kind("S2Shape");
const Circle = kind("S2Circle", Shape);
const Big = kind("S2Big", Circle);
const Square = kind("S2Square", Shape);
const hover = state("s2.hover", optional(ref(Shape)));
const other = state("s2.other", optional(ref(Shape)));
const shapes = state("s2.shapes", setOf(ref(Shape)));
const circles = state("s2.circles", setOf(ref(Circle)));
const bigs = state("s2.bigs", setOf(ref(Big)));
const squares = state("s2.squares", setOf(ref(Square)));

describe("review 2: relevance through chains", () => {
  it("S1 one link by a shared term and one by kinds, in either order", () => {
    // OK: the question reads only root-kind terms; other links by term, squares by kinds
    expect(
      implies(eq(hover, "k1"), not(eq(other, "k1")), [
        memberOf(other, bigs),
        contains(squares, "k1"),
      ]).status
    ).toBe("holds");
    // OK: the assumption that links by kinds listed first
    expect(
      implies(eq(hover, "k1"), not(eq(other, "k1")), [
        contains(squares, "k1"),
        memberOf(other, bigs),
      ]).status
    ).toBe("holds");
    // OK: a shared term first, then kinds
    expect(
      satisfiable(contains(bigs, "k1"), [within(shapes, squares), contains(shapes, "k1")]).status
    ).toBe("no");
  });

  it("S2 kinds three deep, through a root-kind optional", () => {
    // OK: k1 is the hovered shape, which is a square, so no big holds it
    expect(
      satisfiable(contains(bigs, "k1"), [eq(hover, "k1"), memberOf(hover, squares)]).status
    ).toBe("no");
    // OK: circles and squares with two members each cannot nest
    expect(
      implies(and(atLeast(circles, 2), atLeast(squares, 2)), not(within(circles, squares))).status
    ).toBe("holds");
  });

  it("S3 atLeast past the witness budget, and a threshold given as a string", () => {
    // OK: unknown, not a guess
    expect(satisfiable(atLeast(shapes, 9)).status).toBe("unknown");
    expect(satisfiable(atLeast(shapes, "2" as unknown as number)).status).toBe("unknown");
    // a lost result: three of each kind exceeds the universe limit
    expect(
      satisfiable(and(atLeast(circles, 3), atLeast(squares, 3), within(circles, shapes))).status
    ).toBe("unknown");
  });

  it("S4 the search with chained assumptions", () => {
    const report = search({ implies, satisfiable }, 600, 4242);
    // OK: no disagreement with the evaluator, and no decided answer that changes when every
    // assumption is moved into the question
    expect(report.falseProofs).toEqual([]);
    expect(report.falseRefutations).toEqual([]);
    expect(report.falseExistence).toEqual([]);
    expect(report.falseNonExistence).toEqual([]);
    expect(report.onlyThroughUnsharedAssumptions).toEqual([]);
    expect(report.relevanceDrops).toEqual([]);
    expect(report.generated - report.skipped).toBe(324);
    // the split search decided 9 that were too large to enumerate whole
    expect(report.impliesUnknown).toBe(175);
    expect(report.satUnknown).toBe(68);
    expect(report.unknownReasons).toEqual({
      "the state space is too large to enumerate"                                         : 99,
      "T needs N elements, which is too many to enumerate"                                : 8,
      "T has at least N compares variant values, whose identity the solver does not model": 13,
      "T in T compares variant values, whose identity the solver does not model"          : 55,
    });
  }, 600_000);
});
