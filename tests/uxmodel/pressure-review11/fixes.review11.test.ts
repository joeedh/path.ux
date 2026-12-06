// Review 11 fixes: an opener's condition proves a menu route and never refutes one, and a family
// counts toward max-controls
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { always, and, eq, never, not, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 11 item 1: a menu row and its opener", () => {
  const flag = state("r11x.flag", bool);
  const other = state("r11x.other", bool);
  const Go = tool({
    id      : "r11x.go",
    name    : "Go",
    requires: eq(other, true),
    reads   : [other],
    run     : () => {},
  });
  const make = (opener: Pred | undefined, row: Pred) =>
    appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.menu("m", "M", opener === undefined ? {} : { present: opener }).tool(Go, {
          present: row,
        });
      })
    );
  const rule = (when?: Pred): Rule => ({
    kind    : "route",
    id      : "rt",
    why     : "",
    commands: { ids: [Go.id] },
    anyOf   : ["menu"],
    ...(when === undefined ? {} : { when }),
  });
  const run = (app: ReturnType<typeof make>, when?: Pred) =>
    pick(check(app.model, rulesFor(app.model, "t", [rule(when)])), ["rt"])[0];

  it("is proved where the opener, the row and requires hold together", () => {
    expect(run(make(eq(flag, true), eq(flag, true)))).toMatch(/^rt proved/);
  });

  it("is proved under a `when` that implies the opener, the row and requires", () => {
    const when = and(eq(flag, true), eq(other, true));
    expect(run(make(eq(flag, true), eq(flag, true)), when)).toMatch(/^rt proved/);
  });

  it("is undecided under a `when` that leaves the opener absent", () => {
    expect(run(make(eq(flag, true), eq(other, true)), eq(other, true))).toMatch(
      /^rt unverified: .*whether a popup outlives its opener is not stated/
    );
  });

  it("is violated when no opener can ever be present", () => {
    expect(run(make(never, eq(flag, true)))).toMatch(/^rt violated/);
  });

  it("is proved when the row is present only where the command is refused, as requires is not read", () => {
    expect(run(make(undefined, eq(other, false)))).toMatch(
      /^rt proved: reachable by menu where r11x.other = false$/
    );
  });

  it("is undecided when the row and the opener are never present together", () => {
    expect(run(make(eq(flag, true), not(eq(flag, true))))).toMatch(
      /^rt unverified: .*whether a popup outlives its opener is not stated/
    );
  });
});

describe("review 11 item 5: max-controls counts the members of a family", () => {
  const make = (members: ReturnType<typeof state>, extra = 0) => {
    const K = kind(`R11Y${members.path}`);
    const Pick = tool({ id: `${members.path}.pick`, name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(members, () => new Set());
        ux.items(K, members, Pick);
      })
    );
    for (let i = 0; i < extra; i++) {
      app.model.addNode({ scope: "a", key: `fixed${i}`, roles: ["item"] });
    }
    return app;
  };
  const max = (app: ReturnType<typeof make>, n: number) =>
    pick(
      check(
        app.model,
        rulesFor(app.model, "t", [
          { kind: "max-controls", id: "mc", why: "", role: "item", max: n },
        ])
      ),
      ["mc"]
    )[0];

  it("is unverified when the solver cannot build a state with that many members", () => {
    const set = state("r11y.many", setOf(ref(kind("R11YMany"))));
    expect(max(make(set), 9)).toMatch(
      /^mc unverified: .*; a state with 3 of them present was found, and whether more than 9 of them can be present together could not be decided$/
    );
  });

  it("is proved when the members' type bounds the family", () => {
    const set = state("r11y.two", setOf(enumOf("R11YTwo", "x", "y")));
    expect(max(make(set), 2)).toMatch(/^mc proved/);
  });

  it("is violated when the solver finds enough members present", () => {
    const set = state("r11y.three", setOf(enumOf("R11YThree", "x", "y", "z")));
    expect(max(make(set), 2)).toMatch(/^mc violated: .*more than 2 of them can be present/);
  });

  it("is violated when the controls outside families already pass the limit", () => {
    const set = state("r11y.fixed", setOf(ref(kind("R11YFixed"))));
    expect(max(make(set, 3), 2)).toMatch(/^mc violated/);
  });
});

describe("review 11 item 1: a surface in a popup whose opener exists only in some states", () => {
  it("is not proved press-covered on the opener's condition alone", () => {
    const flag = state("r11z.flag", bool);
    const model = new Model();
    model.addTerm(flag);
    model.addScope(scope("a", "a"));
    model.addScope(scope("p", "p", "popup", "a"));
    model.addNode({ scope: "a", key: "open:p", roles: ["o"], opens: "p", present: eq(flag, true) });
    model.addNode({ scope: "p", key: "surface:s", roles: ["pointer-surface"] });
    model.addMachine(
      machine("m", "idle", [row("idle", "press", "idle", { when: eq(flag, true) })])
    );
    model.setSurface({ node: "p/surface:s", scope: "p", machines: ["m"], rawHandlers: 0 });
    const out = check(
      model,
      rulesFor(model, "t", [{ kind: "press-covered", id: "pc", why: "", within: always }])
    );
    // a press while flag is false reaches the surface if the popup outlived its opener
    expect(pick(out, ["pc"])[0]).toMatch(
      /^pc unverified: .*whether a popup outlives its opener is not stated/
    );
  });
});
