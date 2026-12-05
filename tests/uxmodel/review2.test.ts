import { describe, expect, it } from "vitest";
import { Selection } from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import {
  always,
  eq,
  fact,
  is,
  memberOf,
  not,
  state,
  type Pred,
  type Term,
} from "../../scripts/uxmodel/predicate";
import { implies } from "../../scripts/uxmodel/solve";
import { canonical } from "../../scripts/uxmodel/trace";
import {
  bool,
  enumOf,
  kind,
  orderedSet,
  ref,
  setOf,
  str,
  variant,
} from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const noop = () => {};
const Item = kind("R2Item");

describe("review 2: the solver", () => {
  it("gives each scalar term an element of its own", () => {
    const x = state("r2.x", ref(Item));
    const y = state("r2.y", ref(Item));
    const members = state("r2.members", setOf(ref(Item)));
    expect(implies(memberOf(x, members), memberOf(y, members)).status).toBe("fails");

    const a = state("r2.a", str);
    const b = state("r2.b", str);
    const names = state("r2.names", setOf(str));
    expect(implies(memberOf(a, names), memberOf(b, names)).status).toBe("fails");
  });

  it("declines to compare a term with a set of another type", () => {
    const name = state("r2.name", str);
    const letters = state("r2.letters", setOf(enumOf("R2Letter", "a", "b")));
    expect(implies(always, not(memberOf(name, letters)))).toEqual({
      status: "unknown",
      reason: "r2.name and r2.letters hold different types of element",
    });
  });
});

describe("review 2: proofs and the invariants under them", () => {
  const ra = state("r2.ra", bool);
  const rb = state("r2.rb", bool);
  const armed = state("r2.armed", bool);
  const Go = tool({ id: "r2.go", name: "Go", requires: eq(rb, true), run: noop });
  const invariant = (id: string, holds: Pred): Rule => ({
    kind: "invariant",
    id,
    why: "test",
    holds,
  });

  it("reports invariants that cannot hold together, and proves nothing from them", () => {
    const doc = { ra: true, rb: true };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(ra, () => doc.ra);
        ux.state(rb, () => doc.rb);
        ux.toolbar().tool(Go);
      })
    );
    const findings = run(app, [
      invariant("i1", eq(rb, true)),
      invariant("i2", eq(rb, false)),
      {
        kind   : "enabled",
        id     : "go-works",
        why    : "test",
        command: Go.id,
        when   : eq(ra, true),
        expect : true,
      },
    ]);
    expect(listed(findings, "violated")).toEqual([
      "i1: cannot hold together with the other invariants over the same state",
      "i2: cannot hold together with the other invariants over the same state",
    ]);
    expect(statusOf(findings, "go-works")).toEqual(["unverified"]);
  });

  it("withdraws a proof about a surface when a snapshot breaks the invariant under it", () => {
    const doc = { armed: false };
    const Press = machine("r2.press", "idle", [
      row("idle", "press", "idle", { when: eq(armed, true) }),
    ]);
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(armed, () => doc.armed);
        ux.surface<object>("view", { facts: () => new Map(), machines: [[Press, {}]] });
      })
    );
    const rules: Rule[] = [
      invariant("always-armed", eq(armed, true)),
      { kind: "press-covered", id: "covered", why: "test", within: always },
    ];
    expect(statusOf(run(app, rules), "covered")).toEqual(["proved"]);
    expect(listed(run(app, rules, { snapshot: true }), "unverified")).toEqual([
      "covered: every press has a declared row, but only given always-armed, which the evidence breaks",
    ]);
  });
});

describe("review 2: routes", () => {
  it("does not count a hotkey whose binding an earlier keymap always takes", () => {
    const One = tool({ id: "r2.one", name: "One", run: noop });
    const Two = tool({ id: "r2.two", name: "Two", run: noop });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("first", [["X", One]]), keymap("second", [["X", Two]])], noop)
    );
    const findings = run(app, [
      {
        kind    : "route",
        id      : "reachable",
        why     : "test",
        commands: { all: true },
        anyOf   : ["hotkey"],
      },
    ]);
    expect(listed(findings, "violated")).toEqual([
      "reachable: needs a route by hotkey; has none, and 1 route(s) that never work with desktop input",
    ]);
    expect(listed(findings, "proved")).toEqual(["reachable: reachable by hotkey"]);
  });

  it("keeps two claims of one protocol in one editor apart when comparing keys", () => {
    const rows = state("r2.rows", orderedSet(ref(Item)));
    const cells = state("r2.cells", orderedSet(ref(Item)));
    const AllRows = tool({ id: "r2.all_rows", name: "All Rows", run: noop });
    const AllCells = tool({ id: "r2.all_cells", name: "All Cells", run: noop });
    const None = tool({ id: "r2.none", name: "None", run: noop });
    const app = appOf(
      null,
      new Probe<null>(
        "a",
        [
          keymap("a", [
            ["ctrl+A", AllRows],
            ["ctrl+shift+A", AllCells],
          ]),
        ],
        (ux) => {
          ux.toolbar().tool(AllRows).tool(AllCells).tool(None);
          ux.implement(Selection, {
            kind   : Item,
            state  : { items: rows },
            actions: { selectAll: AllRows, selectNone: None },
            as     : "rows",
          });
          ux.implement(Selection, {
            kind   : Item,
            state  : { items: cells },
            actions: { selectAll: AllCells, selectNone: None },
            as     : "cells",
          });
        }
      )
    );
    const findings = run(app, [
      {
        kind    : "consistent-chords",
        id      : "same-key",
        why     : "test",
        protocol: "Selection",
        action  : "selectAll",
      },
    ]);
    expect(listed(findings, "violated")).toHaveLength(1);
    expect(listed(findings, "violated")[0]).toContain("ctrl+A");
    expect(listed(findings, "violated")[0]).toContain("ctrl+shift+A");
  });
});

describe("review 2: the trace", () => {
  const Mode = variant("R2Mode", { Read: {}, Write: {} });
  const mode = state("r2.mode", Mode);
  const writing = state("r2.writing", bool);

  it("does not call a derived state a stray write", () => {
    const doc = { mode: { tag: "Read" } };
    const Write = tool({
      id    : "r2.write",
      name  : "Write",
      writes: [mode],
      run   : (ctx: typeof doc) => void (ctx.mode = { tag: "Write" }),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.toolbar().tool(Write);
      })
    );
    app.derive(writing, is(mode, "Write"));
    app.click("a/cmd:r2.write");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([]);
  });

  it("sees a declared value changed in place", () => {
    const Size = variant("R2Size", { Box: { big: bool } });
    const size = state("r2.size", Size);
    const doc = { size: { tag: "Box", big: false } };
    const Grow = tool({
      id    : "r2.grow",
      name  : "Grow",
      writes: [],
      run   : (ctx: typeof doc) => void (ctx.size.big = true),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(size, () => doc.size);
        ux.toolbar().tool(Grow);
      })
    );
    app.click("a/cmd:r2.grow");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      "conformance.writes: input 0 (click a/cmd:r2.grow): r2.grow changed r2.size, which it does not declare",
      "command-writes:r2.grow: input 0 (click a/cmd:r2.grow): r2.grow changed r2.size, which it does not declare",
    ]);
  });

  it("spells out values that hold other values", () => {
    const pairs = state("r2.pairs", setOf(str));
    expect(canonical(pairs, new Set([{ b: 2, a: new Set(["z", "y"]) }]))).toBe(
      '{(a:{"y","z"},b:2)}'
    );
    expect(canonical(pairs, new Set([{ a: 1 }]))).not.toBe(canonical(pairs, new Set([{ a: 2 }])));
  });
});

describe("review 2: the host", () => {
  const on = fact("r2.on", enumOf("R2On", "handle", "body"));
  const facts = (event: { on?: string }) => new Map<Term, unknown>([[on, event.on ?? "body"]]);

  it("lets a gesture on one surface hold the pointer on every other", () => {
    const Hold = (id: string) =>
      machine(id, "idle", [row("idle", "press", "held"), row("held", "release", "idle")]);
    let first = "";
    let second = "";
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        first = ux.surface<{ on?: string }>("first", { facts, machines: [[Hold("r2.first"), {}]] });
        second = ux.surface<{ on?: string }>("second", {
          facts,
          machines: [[Hold("r2.second"), {}]],
        });
      })
    );
    app.pointer(first, "press", {});
    expect(app.pointer(second, "press", {})).toBe(false);
    expect(app.trace[1].takenBy).toBe("machine r2.first");
    expect(app.trace[1].after.owner).toBe("r2.first");
    app.pointer(first, "release", {});
    expect(app.pointer(second, "press", {})).toBe(true);
  });

  it("guards a key pressed during a gesture with the facts of the last pointer event", () => {
    const fired: string[] = [];
    const Grab = machine("r2.grab", "idle", [
      row("idle", "press", "held"),
      row("held", "key:X", "idle", { when: eq(on, "handle"), does: "snap" }),
      row("held", "release", "idle"),
    ]);
    let view = "";
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        view = ux.surface<{ on?: string }>("view", {
          facts,
          machines: [[Grab, { snap: () => void fired.push("snap") }]],
        });
      })
    );
    app.pointer(view, "press", { on: "body" });
    app.pressKey("X");
    expect(fired).toEqual([]);
    app.pointer(view, "release", {});

    app.pointer(view, "press", { on: "handle" });
    app.pressKey("X");
    expect(fired).toEqual(["snap"]);
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([]);
  });

  it("does not restore the positions of an earlier drag", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 5 });
    app.pointer(canvas.view, "release", {});
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pressKey("Escape");
    expect(doc.shapes.get("s1")?.x).toBe(5);
  });
});

describe("review 2: waivers", () => {
  it("reports a stale waiver for a rule the checker supplies itself", () => {
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.waive({
          rule   : "well-formed",
          subject: "nothing",
          why    : "left over from an earlier fault",
        });
      })
    );
    expect(listed(run(app, []), "violated")).toEqual([
      "well-formed: a waiver names this subject, and the rule does not report it",
    ]);
  });

  it("says nothing about a waiver for a rule that was not applied", () => {
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.waive({
          rule   : "some.other-rule",
          subject: "nothing",
          why    : "belongs to another rule set",
        });
      })
    );
    expect(listed(run(app, []), "violated")).toEqual([]);
  });
});
