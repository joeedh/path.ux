import { describe, expect, it } from "vitest";
import {
  and,
  atLeast,
  contains,
  eq,
  evalPred,
  is,
  isEmpty,
  memberOf,
  nonEmpty,
  not,
  or,
  predText,
  state,
  within,
} from "../../scripts/uxmodel/predicate";
import { never } from "../../scripts/uxmodel/predicate";
import { implies, satisfiable, witnessText } from "../../scripts/uxmodel/solve";
import {
  bool,
  enumOf,
  kind,
  optional,
  orderedSet,
  ref,
  setOf,
  str,
  variant,
} from "../../scripts/uxmodel/types";

const Item = kind("Item");
const mode = state("t.mode", variant("Mode", { Select: {}, Draw: {} }));
const items = state("t.items", setOf(ref(Item)));
const selection = state("t.selection", orderedSet(ref(Item)));
const active = state("t.active", optional(ref(Item)));
const locked = state("t.locked", bool);
const mods = state("t.mods", setOf(enumOf("Mod", "shift", "ctrl", "alt")));
const name = state("t.name", str);

describe("predicates", () => {
  it("evaluates against live values", () => {
    const values = new Map<unknown, unknown>([
      [mode, { tag: "Draw" }],
      [selection, new Set(["a", "b"])],
      [items, new Set(["a", "b", "c"])],
      [active, "b"],
      [mods, new Set(["shift"])],
    ]);
    const env = (term: unknown) => values.get(term);

    expect(evalPred(is(mode, "Draw"), env)).toBe(true);
    expect(evalPred(atLeast(selection, 2), env)).toBe(true);
    expect(evalPred(atLeast(selection, 3), env)).toBe(false);
    expect(evalPred(within(selection, items), env)).toBe(true);
    expect(evalPred(within(items, selection), env)).toBe(false);
    expect(evalPred(memberOf(active, selection), env)).toBe(true);
    expect(evalPred(isEmpty(active), env)).toBe(false);
  });

  it("prints the way the text form spells it", () => {
    expect(predText(and(is(mode, "Select"), nonEmpty(items)))).toBe(
      "t.mode is Select and t.items is not empty"
    );
    expect(predText(not(or(eq(locked, true), isEmpty(selection))))).toBe(
      "not (t.locked = true or t.selection is empty)"
    );
  });
});

describe("solver", () => {
  it("proves an implication over a closed type", () => {
    expect(implies(is(mode, "Draw"), not(is(mode, "Select"))).status).toBe("holds");
  });

  it("returns a state that breaks a false implication", () => {
    const result = implies(nonEmpty(items), nonEmpty(selection));
    expect(result.status).toBe("fails");
    if (result.status === "fails") {
      expect(witnessText(result.witness)).toBe("t.items = {1 element}, t.selection = {}");
    }
  });

  it("uses an invariant as an assumption", () => {
    const invariant = within(selection, items);
    expect(implies(nonEmpty(selection), nonEmpty(items)).status).toBe("fails");
    expect(implies(nonEmpty(selection), nonEmpty(items), [invariant]).status).toBe("holds");
  });

  it("relates an optional reference to a set", () => {
    const invariant = or(isEmpty(active), memberOf(active, selection));
    expect(implies(not(isEmpty(active)), nonEmpty(selection), [invariant]).status).toBe("holds");
    expect(implies(nonEmpty(selection), not(isEmpty(active)), [invariant]).status).toBe("fails");
  });

  it("separates sizes up to the largest a predicate asks about", () => {
    expect(implies(atLeast(selection, 2), atLeast(selection, 1)).status).toBe("holds");
    expect(implies(atLeast(selection, 1), atLeast(selection, 2)).status).toBe("fails");
    expect(
      satisfiable(and(atLeast(selection, 2), within(selection, items), isEmpty(items))).status
    ).toBe("no");
  });

  it("enumerates a set of enum values in full", () => {
    const shiftOnly = and(
      contains(mods, "shift"),
      not(contains(mods, "ctrl")),
      not(contains(mods, "alt"))
    );
    expect(satisfiable(shiftOnly).status).toBe("yes");
    expect(implies(isEmpty(mods), not(contains(mods, "shift"))).status).toBe("holds");
  });

  it("treats an open scalar as the constants named plus one other value", () => {
    expect(satisfiable(and(not(eq(name, "a")), not(eq(name, "b")))).status).toBe("yes");
    expect(implies(eq(name, "a"), not(eq(name, "b"))).status).toBe("holds");
  });
});

describe("solver: soundness cases from review", () => {
  const a = state("r.a", setOf(ref(Item)));
  const b = state("r.b", setOf(ref(Item)));

  it("sizes the universe the same whatever order the atoms come in", () => {
    const apart = not(within(a, b));
    expect(satisfiable(and(apart, atLeast(a, 2), atLeast(b, 2))).status).toBe("yes");
    expect(satisfiable(and(atLeast(a, 2), atLeast(b, 2), apart)).status).toBe("yes");
    expect(implies(and(apart, atLeast(a, 2)), not(atLeast(b, 2))).status).toBe("fails");
  });

  it("lets a reference to a sub-kind be a member of a set of its parent kind", () => {
    const Sub = kind("SubItem", Item);
    const one = state("r.one", optional(ref(Sub)));
    expect(implies(and(eq(one, "r1"), memberOf(one, items)), never).status).toBe("fails");
  });

  it("declines a type it has no abstraction for", () => {
    const nested = state("r.nested", optional(setOf(ref(Item))));
    expect(satisfiable(atLeast(nested, 2)).status).toBe("unknown");
  });

  it("ignores an assumption that shares no state with the question", () => {
    const unrelated = eq(state("r.flag", bool), true);
    expect(implies(nonEmpty(a), nonEmpty(a), [unrelated, never]).status).toBe("holds");
    expect(implies(nonEmpty(a), nonEmpty(b), [unrelated]).status).toBe("fails");
  });
});
