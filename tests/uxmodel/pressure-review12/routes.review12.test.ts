// Review 12, A: menu routes through openers, and routes under `when`
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { and, eq, never, not, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status}: ${f.message} [${(f.given ?? []).join(",")}]`);

const a = state("r12r.a", bool);
const b = state("r12r.b", bool);
const c = state("r12r.c", bool);

interface Opts {
  readonly openers?: readonly (Pred | undefined)[];
  readonly row?: Pred;
  readonly requires?: Pred;
  readonly nested?: { readonly outer?: Pred; readonly inner?: Pred };
}

/** A command Go reachable only by a menu row in popup p. */
function build(o: Opts): Model {
  const m = new Model();
  m.addTerm(a);
  m.addTerm(b);
  m.addTerm(c);
  m.addScope(scope("ed", "ed"));
  m.addCommand({ id: "go", name: "Go", opaque: false, reads: [], requires: o.requires });
  let host = "ed";
  if (o.nested !== undefined) {
    m.addScope(scope("q", "q", "popup", "ed"));
    m.addNode({
      scope  : "ed",
      key    : "open:q",
      roles  : ["opener"],
      opens  : "q",
      present: o.nested.outer,
    });
    host = "q";
  }
  m.addScope(scope("p", "p", "popup", host));
  (o.openers ?? [undefined]).forEach((present, i) =>
    m.addNode({
      scope: host,
      key  : `open:p#${i}`,
      roles: ["opener"],
      opens: "p",
      ...(present === undefined ? {} : { present }),
      ...(o.nested?.inner !== undefined && i === 0 ? { present: o.nested.inner } : {}),
    })
  );
  m.addNode({
    scope  : "p",
    key    : "cmd:go",
    roles  : ["menu-row"],
    command: "go",
    ...(o.row === undefined ? {} : { present: o.row }),
  });
  m.addRoute({ command: "go", via: "menu", scope: "p", node: "p/cmd:go" });
  return m;
}

const route = (when?: Pred, extra: Rule[] = []): Rule[] => [
  {
    kind    : "route",
    id      : "rt",
    why     : "",
    commands: { ids: ["go"] },
    anyOf   : ["menu"],
    ...(when === undefined ? {} : { when }),
  },
  ...extra,
];
const run = (m: Model, rules: Rule[], snapshot?: Snapshot) =>
  pick(check(m, rulesFor(m, "t", rules), snapshot === undefined ? {} : { snapshot }), [
    "rt",
    "inv",
    "conformance.presence",
  ]);

describe("review 12 A: openers", () => {
  it("two openers, one never present, the other apart from the row: not violated", () => {
    const out = run(build({ openers: [never, eq(a, true)], row: eq(a, false) }), route());
    console.log(out);
    expect(out[0]).toMatch(/^rt unverified/);
  });

  it("two openers, one never present, the other with the row: proved", () => {
    const out = run(build({ openers: [never, eq(a, true)], row: eq(a, true) }), route());
    console.log(out);
    expect(out[0]).toMatch(/^rt proved/);
  });

  it("opener is a row in another popup whose opener can never be present: violated", () => {
    const out = run(build({ nested: { outer: never }, row: eq(a, true) }), route());
    console.log(out);
    expect(out[0]).toMatch(/^rt violated/);
  });

  it("opener is a row in another popup, conditions disjoint along the chain: unverified", () => {
    const out = run(
      build({ nested: { outer: eq(a, true), inner: eq(a, false) }, row: eq(b, true) }),
      route()
    );
    console.log(out);
    expect(out[0]).toMatch(/^rt unverified/);
  });

  it("`when` implies the row but contradicts every opener: unverified", () => {
    const out = run(
      build({ openers: [eq(a, true)], row: eq(b, true) }),
      route(and(eq(a, false), eq(b, true)))
    );
    console.log(out);
    expect(out[0]).toMatch(/^rt unverified: .*outlives its opener/);
  });

  it("the only opener is excluded by an invariant that evidence breaks: violation withdrawn", () => {
    const m = build({ openers: [eq(a, true)], row: undefined });
    const rules = route(undefined, [
      { kind: "invariant", id: "inv", why: "", holds: eq(a, false) },
    ]);
    expect(run(m, rules)[0]).toMatch(/^rt violated/);
    const snapshot: Snapshot = {
      values    : new Map([[a, true]]),
      commands  : new Map(),
      nodes     : new Map([["ed/open:p#0", { present: true, enabled: true }]]),
      openScopes: ["ed", "p"],
    };
    const out = run(m, rules, snapshot);
    console.log(out);
    expect(out.find((l) => l.startsWith("inv"))).toMatch(/violated/);
    expect(out[0]).not.toMatch(/^rt violated/);
  });
});

describe("review 12 A: claim 3, routes under `when`", () => {
  it("`when` contradicting requires: an always-present row and a conditional row agree", () => {
    const when = eq(a, false);
    const plain = run(build({ requires: eq(a, true) }), route(when));
    const cond = run(build({ requires: eq(a, true), row: eq(b, true) }), route(eq(b, true)));
    const condWhen = run(
      build({ requires: eq(a, true), row: eq(b, true) }),
      route(and(when, eq(b, true)))
    );
    console.log({ plain, cond, condWhen });
    // the same question: does a menu route run go while a is false? go is refused throughout
    expect(plain[0]!.split(":")[0]).toBe(condWhen[0]!.split(":")[0]);
  });

  it("refused under `when` only: the message does not say the row is present only where refused", () => {
    // the row is present wherever b holds; go runs where a holds; `when` asks for b and not a
    const out = run(
      build({ requires: eq(a, true), row: eq(b, true) }),
      route(and(eq(b, true), eq(a, false)))
    );
    console.log(out);
    expect(out[0]).not.toMatch(/present only where the command is refused/);
  });

  it("`when` unsatisfiable on its own, conditional row: not violated", () => {
    const out = run(build({ row: eq(b, true) }), route(and(eq(c, true), not(eq(c, true)))));
    console.log(out);
    expect(out[0]).not.toMatch(/^rt violated/);
  });

  it("`when` unsatisfiable on its own, unconditional row", () => {
    const out = run(build({}), route(and(eq(c, true), not(eq(c, true)))));
    console.log(out);
    expect(out[0]).not.toMatch(/^rt violated/);
  });

  it("`requires` absent, `when` implies row: proved and names presence", () => {
    const out = run(build({ row: eq(b, true) }), route(eq(b, true)));
    console.log(out);
    expect(out[0]).toMatch(/^rt proved.*present:p\/cmd:go/);
  });

  it("requires present, when compatible: proved, and requires is not given", () => {
    const out = run(
      build({ requires: eq(a, true), row: eq(b, true) }),
      route(and(eq(a, true), eq(b, true)))
    );
    console.log(out);
    expect(out[0]).toMatch(/^rt proved/);
    expect(out[0]).not.toMatch(/requires/);
  });
});

describe("review 12 D: route results read back from JSON", () => {
  const readBack = (m: Model) =>
    schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), { protocols: [], terms: [a, b, c] })
      .model;
  for (const [name, o, when] of [
    ["plain refused", { requires: eq(a, true) }, eq(a, false)],
    ["cond refused", { requires: eq(a, true), row: eq(b, true) }, and(eq(a, false), eq(b, true))],
    ["unsat when", { row: eq(b, true) }, and(eq(c, true), not(eq(c, true)))],
    ["two openers", { openers: [never, eq(a, true)], row: eq(a, true) }, undefined],
  ] as const) {
    it(name, () => {
      const m = build(o as Opts);
      expect(run(readBack(m), route(when as Pred | undefined))).toEqual(
        run(m, route(when as Pred | undefined))
      );
    });
  }
});
