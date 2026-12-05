import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../../scripts/uxmodel/check";
import { DeclaredWrites, Pointer, Selection, TOUCH } from "../../../../scripts/uxmodel/library";
import { machine, row } from "../../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../../scripts/uxmodel/model";
import {
  always,
  eq,
  is,
  isEmpty,
  memberOf,
  not,
  or,
  state,
  type Term,
} from "../../../../scripts/uxmodel/predicate";
import {
  bool,
  enumOf,
  kind,
  optional,
  orderedSet,
  ref,
  setOf,
  variant,
} from "../../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../../probe";

const show = (label: string, findings: readonly Finding[], filter?: (f: Finding) => boolean) => {
  const lines = findings
    .filter(filter ?? (() => true))
    .map(
      (f) =>
        `  ${f.status} [${f.tier}] ${f.rule}: ${f.subject}: ${f.message}${f.given ? ` (given ${f.given.join(",")})` : ""}`
    );
  console.log(`=== ${label}\n${lines.join("\n")}`);
};
const byRule =
  (...ids: string[]) =>
  (f: Finding) =>
    ids.some((id) => f.rule.startsWith(id));

describe("claim 1: false proofs", () => {
  it("A: a keymap whose condition can never hold refutes the hotkey route and the binding", () => {
    const Mode = variant("P1Mode", { select: {}, paint: {} });
    const mode = state("p1.mode", Mode);
    const doc = { mode: { tag: "select" }, count: 0 };
    const SelectAll = tool({
      id  : "p1.selectAll",
      name: "Select All",
      run : (d: typeof doc) => void d.count++,
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>(
        "ed",
        // typo: "selct" is not a tag of P1Mode, so this keymap never applies
        [keymap("ed.select", [["ctrl+a", SelectAll]], is(mode, "selct"))],
        (ux) => {
          ux.state(mode, () => doc.mode);
        }
      )
    );
    const rules: Rule[] = [
      {
        kind    : "route",
        id      : "r.selectAll",
        why     : "",
        commands: { ids: [SelectAll.id] },
        anyOf   : ["hotkey"],
      },
      { kind: "no-dead-bindings", id: "r.dead", why: "" },
    ];
    const findings = run(app, rules);
    show("1A static", findings, byRule("r."));
    for (const tag of ["select", "paint"]) {
      doc.mode = { tag };
      app.pressKey("ctrl+a");
    }
    console.log(
      "1A trace takenBy:",
      app.trace.map((e) => `${e.input} -> ${e.takenBy}`),
      "count",
      doc.count
    );
    expect(findings.find((f) => f.rule === "r.selectAll")?.status).toBe("violated");
    expect(findings.find((f) => f.rule === "r.dead")?.status).toBe("violated");
    expect(doc.count).toBe(0);
  });

  it("B: disjoint sub-kinds make the later binding dead, so the route is refuted", () => {
    const Shape = kind("P1Shape");
    const Circle = kind("P1Circle", Shape);
    const Square = kind("P1Square", Shape);
    const activeCircle = state("p1b.activeCircle", optional(ref(Circle)));
    const squares = state("p1b.squares", setOf(ref(Square)));
    const doc = { active: "c1" as string | undefined, squares: new Set(["s1"]), a: 0, b: 0 };
    const A = tool({ id: "p1b.a", name: "A", run: (d: typeof doc) => void d.a++ });
    const B = tool({ id: "p1b.b", name: "B", run: (d: typeof doc) => void d.b++ });
    const app = appOf(
      doc,
      new Probe<typeof doc>(
        "ed",
        [
          // applies unless the active circle is a square, which no circle is
          keymap("ed.first", [["x", A]], not(memberOf(activeCircle, squares))),
          keymap("ed.second", [["x", B]]),
        ],
        (ux) => {
          ux.state(activeCircle, () => doc.active);
          ux.state(squares, () => doc.squares);
        }
      )
    );
    const rules: Rule[] = [
      { kind: "route", id: "r.b", why: "", commands: { ids: [B.id] }, anyOf: ["hotkey"] },
      { kind: "no-dead-bindings", id: "r.dead", why: "" },
    ];
    const findings = run(app, rules);
    show("1B static", findings, byRule("r."));
    app.pressKey("x");
    doc.active = undefined;
    app.pressKey("x");
    console.log(
      "1B trace:",
      app.trace.map((e) => `${e.input} -> ${e.takenBy}`),
      "b ran",
      doc.b
    );
    // no circle is among the squares, so ed.first always takes x
    expect(findings.find((f) => f.rule === "r.b")?.status).toBe("violated");
    expect(findings.find((f) => f.rule === "r.dead")?.status).toBe("violated");
    expect(doc.b).toBe(0);
  });

  it("C: membership of a variant value in a set is unverified", () => {
    const V = variant("P1V", { a: {}, b: {} });
    const cur = state("p1c.cur", V);
    const hist = state("p1c.hist", setOf(V));
    const shared = { tag: "a" };
    const doc = { cur: shared, hist: new Set([shared]) };
    const Redo = tool({
      id      : "p1c.redo",
      name    : "Redo",
      requires: not(memberOf(cur, hist)),
      run     : () => {},
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(cur, () => doc.cur);
        ux.state(hist, () => doc.hist);
        ux.toolbar().tool(Redo);
      })
    );
    const rules: Rule[] = [
      { kind: "enabled", id: "r.redo", why: "", command: Redo.id, when: always, expect: true },
    ];
    const findings = run(app, rules, { snapshot: true });
    show("1C with snapshot", findings, byRule("r.", "valid"));
    console.log(
      "1C host refusal:",
      app.refusal(Redo),
      "snapshot enabled:",
      app.snapshot().commands.get(Redo.id)
    );
    expect(findings.find((f) => f.rule === "r.redo")?.status).toBe("unverified");
  });
});

// ---- brute-force comparison of the solver with an evaluator over a fixed small universe ----
import { implies, satisfiable } from "../../../../scripts/uxmodel/solve";
import {
  and,
  atLeast,
  contains,
  evalPred,
  oneOf,
  within,
  type Pred,
} from "../../../../scripts/uxmodel/predicate";

describe("claim 1: brute force", () => {
  it("compares implies() with enumeration over a 4-element universe", () => {
    const K = kind("BK");
    const x = state("b.x", optional(ref(K)));
    const y = state("b.y", optional(ref(K)));
    const z = state("b.z", ref(K));
    const s = state("b.s", setOf(ref(K)));
    const t = state("b.t", orderedSet(ref(K)));
    const U = ["c1", "c2", "u0", "u1"];
    const subsets: Set<string>[] = [];
    for (let m = 0; m < 16; m++) subsets.push(new Set(U.filter((_, i) => m & (1 << i))));
    const opts = [undefined, ...U];
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const pick = <T>(a: readonly T[]) => a[rnd(a.length)];
    const scal = [x, y, z];
    const sets = [s, t];
    const consts = ["c1", "c2"];
    const atom = (): Pred => {
      switch (rnd(9)) {
        case 0:
          return eq(pick(scal), pick(consts));
        case 1:
          return oneOf(pick(scal), ...consts);
        case 2:
          return isEmpty(pick([...scal, ...sets]));
        case 3:
          return atLeast(pick(sets), 1 + rnd(3));
        case 4:
          return contains(pick(sets), pick(consts));
        case 5:
          return within(pick(sets), pick(sets));
        case 6:
          return memberOf(pick(scal), pick(sets));
        case 7:
          return memberOf(pick(scal), pick(sets));
        default:
          return isEmpty(pick(scal));
      }
    };
    const gen = (d: number): Pred => {
      if (d === 0 || rnd(3) === 0) return atom();
      const k = rnd(3);
      if (k === 0) return not(gen(d - 1));
      if (k === 1) return and(gen(d - 1), gen(d - 1));
      return or(gen(d - 1), gen(d - 1));
    };
    const brute = (p: Pred): boolean => {
      // true when p is satisfiable over the small universe
      for (const vx of opts)
        for (const vy of opts)
          for (const vz of U)
            for (const vs of subsets)
              for (const vt of subsets) {
                const m = new Map<Term, unknown>([
                  [x, vx],
                  [y, vy],
                  [z, vz],
                  [s, vs],
                  [t, vt],
                ]);
                if (evalPred(p, (term) => m.get(term))) return true;
              }
      return false;
    };
    let falseProofs = 0;
    let falseRefutes = 0;
    let unknowns = 0;
    const examples: string[] = [];
    for (let i = 0; i < Number(process.env.FUZZ ?? 400); i++) {
      const p = gen(Number(process.env.DEPTH ?? 2));
      const q = gen(Number(process.env.DEPTH ?? 2));
      const a = rnd(2) === 0 ? [gen(1)] : [];
      const r = implies(p, q, a);
      if (r.status === "unknown") {
        unknowns++;
        continue;
      }
      const cex = brute(and(...a, p, not(q)));
      if (r.status === "holds" && cex) {
        falseProofs++;
        examples.push(`p=${JSON.stringify(p)}`);
      }
      if (r.status === "fails" && !cex) falseRefutes++;
      const sat = satisfiable(p, a);
      if (sat.status === "no" && brute(and(...a, p))) falseProofs++;
    }
    console.log(
      `brute: false proofs ${falseProofs}, refutations not found in 4-universe ${falseRefutes}, unknown ${unknowns}`,
      examples.slice(0, 2)
    );
    expect(falseProofs).toBe(0);
  }, 120_000);
});

describe("claim 2: proofs that survive broken evidence", () => {
  it("A: a quiet-press proof records the invariant it rests on, and is withdrawn", () => {
    const allowed = state("p2.allowed", bool);
    const armed = state("p2.armed", bool);
    const doc = { allowed: true, armed: false };
    const M = machine("p2.m", "idle", [
      row("idle", "press", "idle", { when: eq(allowed, true), does: "arm" }),
      row("idle", "press", "idle"),
    ]);
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(allowed, () => doc.allowed);
        ux.state(armed, () => doc.armed);
        ux.surface("view", {
          facts   : () => new Map(),
          machines: [[M, { arm: () => void (doc.armed = true) }]],
        });
      })
    );
    const rules: Rule[] = [
      { kind: "invariant", id: "inv.never-allowed", why: "", holds: eq(allowed, false) },
      { kind: "quiet-press", id: "r.quiet", why: "" },
    ];
    const alone = run(app, rules);
    show("2A static only", alone, byRule("r.", "inv."));
    expect(alone.find((f) => f.rule === "r.quiet")).toMatchObject({
      status: "proved",
      given : ["inv.never-allowed"],
    });
    const broken = run(app, rules, { snapshot: true });
    show("2A with snapshot breaking the invariant", broken, byRule("r.", "inv."));
    expect(broken.find((f) => f.rule === "r.quiet")?.status).toBe("unverified");
  });

  it("B: an invariant broken only in the first recorded state is violated", () => {
    const Item = kind("P2Item");
    const items = state("p2b.items", orderedSet(ref(Item)));
    const all = state("p2b.all", setOf(ref(Item)));
    const doc = { items: ["x"], all: new Set<string>() };
    const Fix = tool({
      id    : "p2b.fix",
      name  : "Fix",
      writes: [all],
      run   : (d: typeof doc) => void d.all.add("x"),
    });
    const Del = tool({
      id      : "p2b.del",
      name    : "Delete",
      requires: or(isEmpty(items), not(isEmpty(all))),
      run     : () => {},
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(items, () => doc.items);
        ux.state(all, () => doc.all);
        ux.toolbar().tool(Fix).tool(Del);
      })
    );
    app.click("ed/cmd:p2b.fix");
    const rules: Rule[] = [
      { kind: "invariant", id: "inv.items-exist", why: "", holds: within(items, all) },
      { kind: "enabled", id: "r.del", why: "", command: Del.id, when: always, expect: true },
    ];
    console.log(
      "2B before input 0:",
      [...app.trace[0].before.values].map(
        ([k, v]) => `${k.path}=${JSON.stringify([...(v as Iterable<unknown>)])}`
      )
    );
    const findings = run(app, rules, { trace: true });
    show("2B trace only", findings, byRule("r.", "inv."));
    expect(findings.find((f) => f.rule === "inv.items-exist")?.status).toBe("violated");
    expect(findings.find((f) => f.rule === "r.del")?.status).toBe("unverified");
  });

  it("C: a proof under a profile assumption is withdrawn by a trace that breaks it", () => {
    const M = machine("p2c.m", "idle", [
      row("idle", "press", "idle", { when: eq(Pointer.button, "left") }),
    ]);
    const doc = {};
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.surface<{ button: string }>("view", {
          facts: (e) =>
            new Map<Term, unknown>([
              [Pointer.button, e.button],
              [Pointer.mods, new Set()],
            ]),
          machines: [[M, {}]],
        });
      })
    );
    app.pointer("ed/surface:view", "press", { button: "right" });
    const rules: Rule[] = [{ kind: "press-covered", id: "r.cover", why: "", within: always }];
    console.log(
      "2C trace:",
      app.trace.map((e) => `${e.input} -> ${e.takenBy}`)
    );
    const findings = run(app, rules, { trace: true, profile: TOUCH });
    show("2C touch + trace", findings, byRule("r.", "conformance", "profile"));
    expect(findings.find((f) => f.rule === "profile:touch")?.status).toBe("violated");
    expect(findings.find((f) => f.rule === "r.cover")).toMatchObject({
      status: "unverified",
      given : ["profile:touch"],
    });
  });
});

describe("claim 3: violations no real state shows", () => {
  it("A: machines-sound counts the earlier row that shadows part of a guard", () => {
    const locked = state("p3.locked", bool);
    const doc = { locked: true, deleted: 0 };
    const Delete = tool({
      id      : "p3.delete",
      name    : "Delete",
      requires: eq(locked, false),
      run     : (d: typeof doc) => void d.deleted++,
    });
    const M = machine("p3.m", "idle", [
      row("idle", "press", "idle", { when: eq(locked, true) }),
      row("idle", "press", "idle", { command: "p3.delete" }),
    ]);
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(locked, () => doc.locked);
        ux.toolbar().tool(Delete);
        ux.surface("view", { facts: () => new Map(), machines: [[M, {}]] });
      })
    );
    app.pointer("ed/surface:view", "press", {});
    doc.locked = false;
    app.pointer("ed/surface:view", "press", {});
    console.log(
      "3A trace:",
      app.trace.map((e) => `${e.input} row ${e.step?.row} cmd ${e.command} ran ${e.ran}`)
    );
    const findings = run(app, [{ kind: "machines-sound", id: "r.ms", why: "" }]);
    show("3A", findings, byRule("r."));
    expect(findings.filter(byRule("r.")).map((f) => f.status)).toEqual(["proved"]);
  });

  it("B: a custom iterable selection is copied by its items, so its changes are seen", () => {
    const Shape = kind("P3Shape");
    const items = state("p3b.items", orderedSet(ref(Shape)));
    const active = state("p3b.active", optional(ref(Shape)));
    class Sel implements Iterable<string> {
      #items: string[] = [];
      add(id: string) {
        if (!this.#items.includes(id)) this.#items.push(id);
      }
      [Symbol.iterator]() {
        return this.#items[Symbol.iterator]();
      }
    }
    const doc = { sel: new Sel(), active: "a" as string | undefined };
    doc.sel.add("a");
    const Add = tool({
      id    : "p3b.add",
      name  : "Add b",
      writes: [],
      run   : (d: typeof doc) => d.sel.add("b"),
    });
    const SelectAll = tool({ id: "p3b.all", name: "All", run: () => {} });
    const SelectNone = tool({ id: "p3b.none", name: "None", run: () => {} });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(items, () => doc.sel);
        ux.state(active, () => doc.active);
        ux.toolbar().tool(Add).tool(SelectAll).tool(SelectNone);
        ux.implement(Selection, {
          kind   : Shape,
          state  : { items, active },
          actions: { selectAll: SelectAll, selectNone: SelectNone },
        });
      })
    );
    console.log("3B real: active in sel?", [...doc.sel].includes(doc.active!));
    const snap = run(app, [{ kind: "valid-state", id: "valid", why: "" }], { snapshot: true });
    show("3B snapshot", snap, byRule("valid", "Selection"));
    expect(snap.filter((f) => f.tier === "snapshot").map((f) => `${f.status} ${f.rule}`)).toEqual([
      "observed valid",
      "observed valid",
      "observed Selection.active-is-selected@ed",
    ]);
    app.click("ed/cmd:p3b.add");
    console.log("3B/5 real after Add:", [...doc.sel]);
    const trace = run(app, [DeclaredWrites], { trace: true });
    show(
      "3B/5 trace after Add (declares writes: [])",
      trace,
      byRule("trace.", "conformance.writes", "conformance.declared")
    );
    // Add declares that it writes nothing, and it added to the selection
    expect(trace.find((f) => f.rule === "trace.declared-writes")?.status).toBe("violated");
    expect(trace.find((f) => f.rule === "conformance.writes")?.status).toBe("violated");
  });

  it("C: an opaque check is not blamed when only its closed requires changed", () => {
    const gate = state("p3c.gate", bool);
    const other = state("p3c.other", bool);
    const doc = { gate: false, other: false };
    const T = tool({
      id      : "p3c.t",
      name    : "T",
      requires: eq(gate, true),
      canRun  : () => true,
      reads   : [other],
      run     : () => {},
    });
    const Flip = tool({
      id    : "p3c.flip",
      name  : "Flip",
      writes: [gate],
      run   : (d: typeof doc) => void (d.gate = !d.gate),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(gate, () => doc.gate);
        ux.state(other, () => doc.other);
        ux.toolbar().tool(T).tool(Flip);
      })
    );
    app.click("ed/cmd:p3c.flip");
    const findings = run(app, [], { trace: true });
    show("3C", findings, byRule("conformance.opaque"));
    // the requires held on neither side of the one input, so nothing about the code was tested
    expect(findings.filter(byRule("conformance.opaque")).map((f) => f.status)).toEqual([]);
  });
});

describe("claim 4: contracts as trace records", () => {
  function undoApp(broken: boolean) {
    const Item = kind("P4Item");
    const items = state("p4.items", orderedSet(ref(Item)));
    const doc = { items: [] as string[], stack: [] as string[][], next: 0 };
    const Add = tool({
      id    : "p4.add",
      name  : "Add",
      writes: [items],
      run: (d: typeof doc) => {
        d.stack.push([...d.items]);
        d.items = [...d.items, `i${d.next++}`];
      },
    });
    const Undo = tool({
      id    : "p4.undo",
      name  : "Undo",
      writes: [items],
      run: (d: typeof doc) => {
        const prev = d.stack.pop();
        // the broken app's second undo does nothing
        if (prev !== undefined && !(broken && d.stack.length === 0)) d.items = prev;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(items, () => doc.items);
        ux.toolbar().tool(Add).tool(Undo);
      })
    );
    for (const n of ["add", "add", "undo", "undo"]) app.click(`ed/cmd:p4.${n}`);
    return { app, items };
  }
  it("A: each undo restores the state before the command it undoes", () => {
    for (const broken of [false, true]) {
      const { app, items } = undoApp(broken);
      const noUntil: Rule = {
        kind : "trace",
        id   : "undo.no-until",
        why  : "",
        at   : { command: "p4.undo", ran: true },
        keeps: { terms: [items] },
        since: { event: { command: "p4.add", ran: true }, state: "before" },
      };
      const withUntil: Rule = {
        ...noUntil,
        id   : "undo.until",
        since: { ...noUntil.since!, until: { command: "p4.undo" } },
      };
      console.log(
        `4A ${broken ? "BROKEN" : "correct"} items trail:`,
        app.trace.map((e) => JSON.stringify(e.after.values.get(items)))
      );
      show(
        `4A ${broken ? "BROKEN" : "correct"} app`,
        run(app, [noUntil, withUntil], { trace: true }),
        byRule("undo.")
      );
    }
  });
});

describe("claim 5: declared state that changes unseen", () => {
  it("A: a command that declares no writes changes declared state, and no check says so", () => {
    const flag = state("p5.flag", bool);
    const other = state("p5.other", bool);
    const doc = { flag: false, other: false };
    const Silent = tool({
      id  : "p5.silent",
      name: "Silent",
      run : (d: typeof doc) => void (d.flag = true),
    });
    const Honest = tool({
      id    : "p5.honest",
      name  : "Honest",
      writes: [other],
      run   : (d: typeof doc) => void (d.other = true),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.state(other, () => doc.other);
        ux.toolbar().tool(Silent).tool(Honest);
      })
    );
    app.click("ed/cmd:p5.silent");
    app.click("ed/cmd:p5.honest");
    console.log(
      "5A changed:",
      app.trace.map(
        (e) =>
          `${e.input}: ${[...e.after.values].filter(([k, v]) => v !== e.before.values.get(k)).map(([k]) => k.path)}`
      )
    );
    const findings = run(app, [DeclaredWrites], { trace: true });
    show("5A all findings (trace)", findings);
    expect(
      findings.filter((f) => f.rule === "conformance.writes").map((f) => `${f.status} ${f.subject}`)
    ).toEqual(["observed commands", "unverified p5.silent"]);
  });

  it("B: reordering an ordered set inside a variant field is a change", () => {
    const Layer = kind("P5Layer");
    const Tool = variant("P5Tool", { arrange: { order: orderedSet(ref(Layer)) }, idle: {} });
    const toolState = state("p5b.tool", Tool);
    const doc = { tool: { tag: "arrange", order: ["a", "b"] } };
    const Swap = tool({
      id    : "p5b.swap",
      name  : "Swap",
      writes: [],
      run   : (d: typeof doc) => void (d.tool = { tag: "arrange", order: ["b", "a"] }),
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [], (ux) => {
        ux.state(toolState, () => doc.tool);
        ux.toolbar().tool(Swap);
      })
    );
    app.click("ed/cmd:p5b.swap");
    console.log("5B real after:", JSON.stringify(doc.tool));
    const findings = run(app, [DeclaredWrites, { kind: "valid-state", id: "valid", why: "" }], {
      trace   : true,
      snapshot: true,
    });
    show("5B", findings, byRule("trace.", "conformance", "valid"));
    expect(findings.find((f) => f.rule === "trace.declared-writes")?.status).toBe("violated");
    expect(findings.find((f) => f.rule === "conformance.writes")?.status).toBe("violated");
  });
});

void enumOf;
void rulesFor;
void check;
