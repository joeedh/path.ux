// Review 12, A/C/D: max-controls over families, and group-by-group counting
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import {
  and,
  atLeast,
  eq,
  never,
  not,
  or,
  state,
  type Pred,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf, str } from "../../../scripts/uxmodel/types";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message} [${(f.given ?? []).join(",")}]`);

function famModel(members: Term, opts: { present?: Pred; fixed?: number; terms?: Term[] } = {}) {
  const m = new Model();
  m.addScope(scope("a", "a"));
  m.addTerm(members);
  for (const t of opts.terms ?? []) {
    m.addTerm(t);
  }
  m.addFamily({
    scope  : "a",
    pattern: "item:*",
    roles  : ["item"],
    members,
    ...(opts.present === undefined ? {} : { present: opts.present }),
  });
  for (let i = 0; i < (opts.fixed ?? 0); i++) {
    m.addNode({ scope: "a", key: `fixed${i}`, roles: ["item"] });
  }
  return m;
}
const mc = (max: number, extra: Rule[] = []): Rule[] => [
  { kind: "max-controls", id: "mc", why: "", role: "item", max },
  ...extra,
];
const run = (m: Model, rules: Rule[], snapshot?: Snapshot) =>
  pick(check(m, rulesFor(m, "t", rules), snapshot ? { snapshot } : {}), ["mc", "inv"]);
const readBack = (m: Model, terms: Term[]) =>
  schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), { protocols: [], terms }).model;

describe("review 12: max-controls with families", () => {
  for (const [name, type] of [
    ["ref", setOf(ref(kind("R12CK")))],
    ["string", setOf(str)],
    ["bool", setOf(bool)],
    ["enum3", setOf(enumOf("R12CE", "x", "y", "z"))],
  ] as const) {
    it(`a family over a ${name} set, max 2`, () => {
      const set = state(`r12c.${name}`, type);
      const m = famModel(set);
      const out = run(m, mc(2));
      console.log(name, out);
      if (name === "bool") {
        expect(out[0]).toMatch(/^mc proved/);
      }
      if (name === "enum3") {
        expect(out[0]).toMatch(/^mc violated/);
      }
      expect(run(readBack(m, [set]), mc(2))).toEqual(out);
    });
  }

  it("an invariant bounds an open set: proved; evidence breaking it withdraws the proof", () => {
    const set = state("r12c.inv", setOf(ref(kind("R12CI"))));
    const m = famModel(set);
    const rules = mc(2, [{ kind: "invariant", id: "inv", why: "", holds: not(atLeast(set, 3)) }]);
    const out = run(m, rules);
    console.log("bounded", out);
    expect(out.find((l) => l.startsWith("mc"))).toMatch(/^mc proved/);
    const snapshot: Snapshot = {
      values    : new Map<Term, unknown>([[set, new Set(["e1", "e2", "e3"])]]),
      commands  : new Map(),
      nodes: new Map([
        ["a/item:e1", { present: true, enabled: true }],
        ["a/item:e2", { present: true, enabled: true }],
        ["a/item:e3", { present: true, enabled: true }],
      ]),
      openScopes: ["a"],
    };
    const ev = run(m, rules, snapshot);
    console.log("bounded + evidence", ev);
    expect(ev.find((l) => l.startsWith("inv"))).toMatch(/violated/);
    expect(ev.find((l) => l.startsWith("mc"))).not.toMatch(/^mc proved/);
  });

  it("a family whose condition can never hold: proved", () => {
    const set = state("r12c.never", setOf(ref(kind("R12CN"))));
    const out = run(famModel(set, { present: never }), mc(2));
    console.log("never", out);
    expect(out[0]).toMatch(/^mc proved/);
  });

  it("a family whose condition contradicts an invariant: proved", () => {
    const set = state("r12c.contra", setOf(ref(kind("R12CC"))));
    const f = state("r12c.contra.f", bool);
    const out = run(
      famModel(set, { present: eq(f, true), terms: [f] }),
      mc(2, [{ kind: "invariant", id: "inv", why: "", holds: eq(f, false) }])
    );
    console.log("contra", out);
    expect(out.find((l) => l.startsWith("mc"))).toMatch(/^mc proved/);
  });

  it("a family plus fixed controls at the limit", () => {
    const set = state("r12c.fix", setOf(bool));
    const out = run(famModel(set, { fixed: 1 }), mc(2));
    console.log("fixed", out);
    // one fixed plus up to two bool members: three can be present
    expect(out[0]).toMatch(/^mc violated/);
  });
});

describe("review 12: group-by-group counting when the solver gives up", () => {
  // 24 flags put the direct question past the solver's bound, so `apart` decides
  const flags = Array.from({ length: 24 }, (_, i) => state(`r12g.f${i}`, bool));

  function many(present: (i: number) => Pred, extra: Term[] = []): Model {
    const m = new Model();
    m.addScope(scope("a", "a"));
    flags.forEach((f) => m.addTerm(f));
    extra.forEach((t) => m.addTerm(t));
    flags.forEach((_, i) =>
      m.addNode({ scope: "a", key: `k${i}`, roles: ["item"], present: present(i) })
    );
    return m;
  }

  it("pairs coupled by an invariant: at most 12 together", () => {
    // flag 2j and 2j+1 never both hold
    const inv: Rule[] = Array.from({ length: 12 }, (_, j) => ({
      kind : "invariant" as const,
      id   : `inv${j}`,
      why  : "",
      holds: not(and(eq(flags[2 * j]!, true), eq(flags[2 * j + 1]!, true))),
    }));
    const m = many((i) => eq(flags[i]!, true));
    const at12 = run(m, mc(12, inv));
    const at11 = run(m, mc(11, inv));
    console.log({ at12, at11 });
    expect(at12.find((l) => l.startsWith("mc"))).not.toMatch(/violated/);
    expect(at11.find((l) => l.startsWith("mc"))).not.toMatch(/proved/);
  });

  it("pairs coupled through a definition: at most 12 together", () => {
    const defs = Array.from({ length: 12 }, (_, j) => state(`r12g.d${j}`, bool));
    const m = many((i) => (i % 2 === 0 ? eq(flags[i]!, true) : eq(defs[(i - 1) / 2]!, true)), defs);
    // d_j is defined as not f_{2j}, so k_{2j} and k_{2j+1} never both show
    defs.forEach((d, j) => m.define(d, not(eq(flags[2 * j]!, true))));
    const at12 = run(m, mc(12));
    const at11 = run(m, mc(11));
    console.log({ defAt12: at12, defAt11: at11 });
    expect(at12[0]).not.toMatch(/violated/);
    expect(at11[0]).not.toMatch(/proved/);
  });

  it("an invariant over three flags: groups merge", () => {
    // exactly one of f0, f1, f2 at most; f3.. free
    const inv: Rule[] = [
      {
        kind : "invariant",
        id   : "inv",
        why  : "",
        holds: not(
          or(
            and(eq(flags[0]!, true), eq(flags[1]!, true)),
            and(eq(flags[1]!, true), eq(flags[2]!, true)),
            and(eq(flags[0]!, true), eq(flags[2]!, true))
          )
        ),
      },
    ];
    const m = many((i) => eq(flags[i]!, true));
    const at22 = run(m, mc(22, inv));
    const at21 = run(m, mc(21, inv));
    console.log({ at22, at21 });
    expect(at22.find((l) => l.startsWith("mc"))).not.toMatch(/violated/);
    expect(at21.find((l) => l.startsWith("mc"))).not.toMatch(/proved/);
  });

  it("an invariant with no terms of its own is still an assumption", () => {
    const m = many((i) => eq(flags[i]!, true));
    const out = run(m, mc(2, [{ kind: "invariant", id: "inv", why: "", holds: never }]));
    console.log("never inv", out);
  });
});

describe("review 12: an open set's family, by limit", () => {
  it("lists the result for limits 2 to 12", () => {
    const set = state("r12c.open", setOf(ref(kind("R12CO"))));
    const m = famModel(set);
    const out = [2, 3, 5, 6, 7, 8, 9, 12].map((n) => `${n}: ${run(m, mc(n))[0]}`);
    console.log(out);
  });
});
