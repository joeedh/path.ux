// Review 47: a release row the path search could not decide because unrelated press facts
// multiplied the state space; the solver now searches unrelated conjuncts apart
import { describe, expect, it, vi } from "vitest";

// every satisfiable call the path search makes, with the terms findModel will enumerate
const calls: { terms: string[]; status: string; reason?: string }[] = [];

vi.mock("../../scripts/uxmodel/solve", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../scripts/uxmodel/solve")>();
  const { and, termsOf } = await import("../../scripts/uxmodel/predicate");
  return {
    ...real,
    satisfiable: (p: Parameters<typeof real.satisfiable>[0], assume = []) => {
      const result = real.satisfiable(p, assume);
      const all = and(...real.relevantTo([p], assume), p);
      calls.push({
        terms : [...new Set(termsOf(all).map((t) => t.path))],
        status: result.status,
        ...(result.status === "unknown" ? { reason: result.reason } : {}),
      });
      return result;
    },
  };
});

import { firingRows } from "../../scripts/uxmodel/machine_issues";
import { DESKTOP, machine, row } from "../../scripts/uxmodel/machine";
import {
  and,
  atLeast,
  eq,
  fact,
  isEmpty,
  nonEmpty,
  not,
  or,
  state,
  within,
  type Pred,
} from "../../scripts/uxmodel/predicate";
import { satisfiable } from "../../scripts/uxmodel/solve";
import { bool, kind, ref, setOf } from "../../scripts/uxmodel/types";

const shape = kind("r47.shape");
const selection = state("r47.selection", setOf(ref(shape)));
const shapes = state("r47.shapes", setOf(ref(shape)));
const hits = fact("r47.box.hits", bool);
const shift = fact("r47.pointer.shift", bool);
const TOO_LARGE = "the state space is too large to enumerate";

// the selection is drawn from the shapes, and with no shapes nothing is selected
const PLAIN = [within(selection, shapes), or(not(isEmpty(shapes)), isEmpty(selection))];
// the same, with three more stand-ins in the shape universe (5 elements, 32 subsets per set)
const WIDE = [within(selection, shapes), atLeast(shapes, 3)];

const pressFacts = (n: number) => Array.from({ length: n }, (_, i) => fact(`r47.press${i}`, bool));

function verdicts(n: number, invariants: readonly Pred[]) {
  const def = machine("r47", "idle", [
    row("idle", "press", "boxing", { when: and(...pressFacts(n).map((f) => eq(f, true))) }),
    row("boxing", "release", "idle", {
      when   : or(eq(hits, true), and(eq(shift, false), nonEmpty(selection))),
      command: "select",
    }),
    row("boxing", "release", "idle"),
  ]);
  calls.length = 0;
  const out = firingRows(def, DESKTOP, invariants);
  const label = (t: { from: string; on: string; when?: unknown }) =>
    `${t.from}--${t.on}${t.when ? "[guarded]" : ""}`;
  return { sure: out.sure.map(label), maybe: out.maybe.map(label), calls: [...calls] };
}

const ALL_SURE = ["idle--press[guarded]", "boxing--release[guarded]", "boxing--release"];

describe("review 47: release rows after a press with many unrelated facts", () => {
  it("PLAIN invariants: decided for any number of press facts", () => {
    for (const n of [1, 2, 8, 10, 11, 12, 16]) {
      const v = verdicts(n, PLAIN);
      expect(v.sure, `n=${n}`).toEqual(ALL_SURE);
      expect(v.maybe, `n=${n}`).toEqual([]);
      expect(
        v.calls.filter((c) => c.status === "unknown"),
        `n=${n}`
      ).toEqual([]);
    }
  });

  it("WIDE invariants (5-element shape universe): decided past 8 press facts", () => {
    for (const n of [1, 2, 6, 7, 8, 12]) {
      const v = verdicts(n, WIDE);
      expect(v.maybe, `n=${n}`).toEqual([]);
      expect(v.sure, `n=${n}`).toEqual(ALL_SURE);
    }
  });

  it("the release-step query still carries every press fact as a renamed @1 copy", () => {
    const n = 12;
    const v = verdicts(n, PLAIN);
    // the query is as large as it was, and the solver searches its unrelated parts apart
    const release = v.calls.filter((c) => c.terms.length === n + 4);
    expect(release.length).toBeGreaterThan(0);
    for (const c of release) {
      expect(c.terms.filter((t) => t.endsWith("@1")).length).toBe(n);
      expect(c.status).not.toBe("unknown");
    }
  });

  it("satisfiable alone: a 7-element set (128 values) beside independent booleans", () => {
    const bools = (k: number) => pressFacts(k).map((f) => eq(f, true));
    // atLeast 7 gives the shape universe 7 stand-ins, so the set has 2^7 = 128 values
    expect(satisfiable(and(atLeast(selection, 7), ...bools(11))).status).toBe("yes");
    expect(satisfiable(and(atLeast(selection, 7), ...bools(12))).status).toBe("yes");
    expect(satisfiable(and(atLeast(selection, 7), ...bools(40))).status).toBe("yes");
    // one conjunct that reads them all still multiplies them, and is still too large
    const r = satisfiable(and(atLeast(selection, 7), or(not(atLeast(selection, 7)), ...bools(12))));
    expect(r).toEqual({ status: "unknown", reason: TOO_LARGE });
  });
});
