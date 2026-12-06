// Third review: the path analysis of machines (`machine_paths.ts`) and the checks built on it.
// `// FAULT:` marks an output that is wrong today and `// OK:` one that is right. Each probe
// asserts what the checker does now, and where it can, runs the mock host to show what happens
import { describe, expect, it } from "vitest";
import { type Finding } from "../../../scripts/uxmodel/check";
import { definitionPred } from "../../../scripts/uxmodel/check_frame";
import { DESKTOP, machine, row } from "../../../scripts/uxmodel/machine";
import { MachinePaths } from "../../../scripts/uxmodel/machine_paths";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../../scripts/uxmodel/model";
import {
  and,
  atLeast,
  contains,
  eq,
  nonEmpty,
  not,
  or,
  state,
  type Pred,
} from "../../../scripts/uxmodel/predicate";
import { bool, kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const rule = (kind: "machines-sound" | "quiet-press"): Rule => ({ kind, id: kind, why: "review" });
const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "review",
  commands: { ids: [command] },
  anyOf,
});
const lines = (findings: readonly Finding[], id: string) =>
  findings.filter((f) => f.rule === id).map((f) => `${f.status} ${f.subject}: ${f.message}`);

const Shape = kind("R3Shape");
const sel = state("r3.sel", setOf(ref(Shape)));
const flag = state("r3.flag", bool);
const nested = state("r3.nested", optional(setOf(ref(Shape))));

describe("review 3: what the host does that the analysis does not model", () => {
  it("K1 a key row out of the start state", () => {
    const doc = { flag: false, acted: 0 };
    const Act = tool({
      id      : "act",
      name    : "Act",
      requires: eq(flag, true),
      writes  : [],
      run     : () => void doc.acted++,
    });
    const def = machine("k", "idle", [
      row("idle", "key:Escape", "armed", { command: Act.id }),
      row("armed", "release", "idle", { restores: true }),
    ]);
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Act);
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    const findings = run(app, [rule("machines-sound"), route("act", ["gesture"])]);
    // FIXED: the row is a model problem, reported once through the row, and no gesture runs act
    const problem =
      "a key row out of the start state never fires, because the host sends a key to a machine only while it is away from its start state; bind Escape in a keymap to a command and start the machine on that command with a command:<id> row";
    expect(lines(findings, "well-formed")).toEqual([
      `violated model: machine k: idle --key:Escape--> armed: run act: ${problem}`,
    ]);
    expect(lines(findings, "machines-sound")).toEqual([
      `violated k: idle --key:Escape--> armed: run act: ${problem}`,
    ]);
    expect(lines(findings, "route.act")).toEqual([
      "violated act: needs a route by gesture; has button, and 1 route(s) that never work with desktop input",
    ]);
    app.pressKey("Escape");
    doc.flag = true;
    app.pressKey("Escape");
    expect(app.trace.map((e) => [e.takenBy, e.step?.to])).toEqual([
      ["nothing", undefined],
      ["nothing", undefined],
    ]);
  });

  it("K1 corrected: the key runs a command, and the machine starts on the command", () => {
    const doc = { flag: false, armed: 0 };
    const Arm = tool({
      id      : "arm",
      name    : "Arm",
      requires: eq(flag, true),
      writes  : [],
      run     : () => void doc.armed++,
    });
    const def = machine("k", "idle", [
      row("idle", "command:arm", "armed"),
      row("armed", "release", "idle", { restores: true }),
    ]);
    const app = appOf(
      doc,
      new Probe("ed", [keymap("km", [["Escape", Arm]])], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    const findings = run(app, [rule("machines-sound"), route("arm", ["hotkey"])]);
    expect(lines(findings, "route.arm")).toEqual(["proved arm: reachable by hotkey"]);
    expect(findings.find((f) => f.rule === "machines-sound")).toMatchObject({
      status : "proved",
      subject: "k",
      given  : ["command-writes:arm", "exclusive-gesture:k"],
    });
    // a refused arm starts nothing; once it runs, k takes the row with the key's input
    app.pressKey("Escape");
    doc.flag = true;
    app.pressKey("Escape");
    expect(app.trace.map((e) => [e.takenBy, e.command, e.ran, e.step])).toEqual([
      ["keymap km", "arm", false, undefined],
      [
        "keymap km",
        "arm",
        true,
        {
          machine: "k",
          from   : "idle",
          on     : "command:arm",
          row    : 0,
          to     : "armed",
          surface: "ed/surface:view",
        },
      ],
    ]);
    const traced = run(app, [rule("machines-sound")], { trace: true });
    expect(lines(traced, "conformance.machines")).toEqual([
      "observed machines: a declared row fired in each of 1 recorded input(s)",
    ]);
    expect(lines(traced, "exclusive-gesture:k")).toEqual([
      "observed k: 1 recorded gesture(s), and no input taken by anything else came during them",
    ]);
  });

  it("K2 a machine every press of which an earlier machine on the surface takes", () => {
    const doc = { flag: true, acted: 0 };
    const Act = tool({
      id      : "act",
      name    : "Act",
      requires: eq(flag, true),
      writes  : [],
      run     : () => void doc.acted++,
    });
    const first = machine("a", "idle", [
      row("idle", "press", "down"),
      row("down", "release", "idle", { restores: true }),
    ]);
    const second = machine("b", "idle", [
      row("idle", "press", "held", { command: Act.id }),
      row("held", "release", "idle", { restores: true }),
    ]);
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Act);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [
            [first, {}],
            [second, {}],
          ],
        });
      })
    );
    const findings = run(app, [rule("machines-sound"), route("act", ["gesture"])]);
    // FIXED: machines-sound judges b as the surface delivers events, as the route check does, and
    // reports held through the row that leads there
    expect(lines(findings, "machines-sound")).toEqual([
      "proved a: 2 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events",
      "violated b: idle --press--> held: run act: the row never fires, because a always takes the press first",
    ]);
    expect(lines(findings, "route.act")).toEqual([
      "violated act: needs a route by gesture; has button, and 1 route(s) that never work with desktop input",
    ]);
    // b never leaves idle
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    app.pointer(surface, "press", {});
    expect(app.trace.map((e) => e.takenBy)).toEqual(["machine a", "machine a", "machine a"]);
    expect(doc.acted).toBe(0);
  });

  describe("K2 shadowing that does not always happen", () => {
    const pressAnd = (id: string, when?: Pred) =>
      machine(id, "idle", [
        row("idle", "press", "down", { when }),
        row("down", "release", "idle", { restores: true }),
      ]);
    const soundOf = (surfaces: readonly (readonly ReturnType<typeof pressAnd>[])[]) => {
      const app = appOf(
        {},
        new Probe("ed", [], (ux) => {
          ux.state(flag, () => false);
          ux.state(nested, () => undefined);
          surfaces.forEach((machines, n) =>
            ux.surface(`view${n}`, {
              facts   : () => new Map(),
              machines: machines.map((def) => [def, {}] as const),
            })
          );
        })
      );
      const findings = run(app, [rule("machines-sound")]).filter(
        (f) => f.subject === "b" || f.subject.startsWith("b: ")
      );
      return lines(findings, "machines-sound");
    };
    const proved =
      "proved b: 2 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events";

    it("is live when the earlier machine takes the press only while a condition holds", () => {
      expect(soundOf([[pressAnd("a", eq(flag, true)), pressAnd("b")]])).toEqual([proved]);
    });

    it("is live when the machine is shadowed on one surface and not on another", () => {
      const b = pressAnd("b");
      expect(soundOf([[pressAnd("a"), b], [b]])).toEqual([proved]);
    });

    it("is undecided when the earlier machine's condition cannot be decided", () => {
      // the row and what follows it are left open, and nothing is proved through it
      expect(soundOf([[pressAnd("a", atLeast(nested, 2)), pressAnd("b")]])).toEqual([
        "unverified b: idle --press--> down: could not decide whether a always takes the press first: r3.nested nests a set or an optional, which the solver does not model",
        "unverified b: down --release--> idle (restores): could not decide whether the row can fire: r3.nested nests a set or an optional, which the solver does not model",
        "unverified b: down: could not decide whether a sequence of events leads to the state down: r3.nested nests a set or an optional, which the solver does not model",
      ]);
    });
  });

  it("K3 a toolbar click while a gesture holds the pointer", () => {
    const doc = { sel: new Set(["s1"]), moved: 0 };
    const Move = tool({
      id      : "move",
      name    : "Move",
      requires: nonEmpty(sel),
      writes  : [],
      run     : () => void doc.moved++,
    });
    const Clear = tool({
      id    : "clear",
      name  : "Clear",
      writes: [sel],
      run   : () => doc.sel.clear(),
    });
    const def = machine("m", "idle", [
      row("idle", "press", "drag", { when: nonEmpty(sel) }),
      row("drag", "release", "idle", { command: Move.id }),
      row("drag", "key:Escape", "idle", { restores: true }),
    ]);
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(sel, () => doc.sel);
        ux.toolbar().tool(Move).tool(Clear);
        surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    // FIXED: the proof carries nonEmpty(sel) from the press to the release, so it names the
    // assumption that nothing else changes state during the gesture, and the trace tests it
    const findings = run(app, [rule("machines-sound")]);
    expect(findings.find((f) => f.rule === "machines-sound")).toMatchObject({
      status : "proved",
      subject: "m",
      given  : ["command-writes:move", "exclusive-gesture:m"],
    });
    app.pointer(surface, "press", {});
    app.click("ed/cmd:clear");
    app.pointer(surface, "release", {});
    // OK: the host notes now say that a click on a control runs its tool during a gesture
    expect(app.model.hostNotes).toContain(
      "pointer: a machine away from its start state takes every pointer event on a surface and every key no focused text field takes, while a click on a control still runs its tool"
    );
    expect(app.trace.map((e) => [e.takenBy, e.command, e.ran])).toEqual([
      ["machine m", undefined, true],
      ["control ed/cmd:clear", "clear", true],
      ["machine m", "move", false],
    ]);
    const traced = run(app, [rule("machines-sound")], { trace: true });
    expect(traced.filter((f) => f.rule === "exclusive-gesture:m")).toEqual([
      {
        rule   : "exclusive-gesture:m",
        status : "violated",
        tier   : "trace",
        subject: "m",
        message:
          "input 1 (click ed/cmd:clear): control ed/cmd:clear took it, and the last step of m before it (input 0) ended in drag; it ran clear, which writes r3.sel, and r3.sel changed",
      },
    ]);
    expect(lines(traced, "machines-sound")).toEqual([
      "unverified m: 3 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events, but only given exclusive-gesture:m, which the evidence breaks",
    ]);
  });
});

describe("review 3: the path analysis itself", () => {
  it("P1 a refused command still moves the machine, as the analysis assumes", () => {
    const doc = { flag: false };
    const Act = tool({
      id      : "act",
      name    : "Act",
      requires: eq(flag, true),
      writes  : [],
      run     : () => {},
    });
    const def = machine("m", "idle", [
      row("idle", "press", "a", { command: Act.id }),
      row("a", "release", "idle", { restores: true }),
    ]);
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Act);
        surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    app.pointer(surface, "press", {});
    // OK: the host fires the row, moves to a and refuses act, which writes nothing
    expect(app.trace[0]).toMatchObject({ command: "act", ran: false, step: { to: "a" } });
    expect(lines(run(app, [rule("machines-sound")]), "machines-sound")).toEqual([
      "violated m: idle --press--> a: the row can fire while act refuses: r3.flag = false",
    ]);
  });

  it("P2 `when` read again after a command cleared what it reads", () => {
    const doc = { sel: new Set(["s1"]), moved: 0 };
    const Move = tool({
      id      : "move",
      name    : "Move",
      requires: nonEmpty(sel),
      writes  : [sel],
      run: () => {
        doc.moved++;
        doc.sel.clear();
      },
    });
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "press", "drag", { command: Move.id }),
        row("drag", "release", "idle", { command: Move.id }),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      nonEmpty(sel)
    );
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(sel, () => doc.sel);
        ux.toolbar().tool(Move);
        surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    // OK: the press is proved, since `when` is read again at every start, and the release is left
    // open, since move declares it writes sel and may leave it either way
    expect(lines(run(app, [rule("machines-sound")]), "machines-sound")).toEqual([
      "unverified m: drag --release--> idle: could not decide whether the row can fire while move refuses: the command move may change what the requirement of move reads",
    ]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    app.pointer(surface, "press", {});
    expect(app.trace.map((e) => [e.takenBy, e.command, e.ran])).toEqual([
      ["machine m", "move", true],
      ["machine m", "move", false],
      ["nothing", undefined, false],
    ]);
  });

  it("P3 a row whose only path loops once to set what it reads", () => {
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "press", "a", { when: eq(flag, false) }),
        row("a", "move", "b", { does: "set" }),
        row("b", "move", "a"),
        row("a", "release", "done", { when: eq(flag, true) }),
        row("done", "release", "idle"),
        row("a", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { set: [flag] }
    );
    const paths = new MachinePaths(def, { profile: DESKTOP, assume: [] });
    // OK: the release fires after press, move, move, and the analysis says unknown, not no
    expect(paths.fires(3)).toBe("unknown");
    expect(paths.stateReach("done")).toBe("unknown");
  });

  it("P4 a fact read through a derived term over another derived term and a set", () => {
    const x = state("r3.x", bool);
    const y = state("r3.y", bool);
    const z = state("r3.z", bool);
    const w = state("r3.w", bool);
    const definitions = [
      { term: z, is: and(eq(x, true), eq(y, true)) },
      { term: w, is: or(eq(z, true), contains(sel, "a")) },
    ];
    const assume = definitions.map(definitionPred);
    const build = (writes: Parameters<typeof machine>[4]) =>
      new MachinePaths(
        machine(
          "m",
          "idle",
          [
            row("idle", "press", "drag", { when: eq(w, false) }),
            row("drag", "move", "drag", { does: "h" }),
            row("drag", "release", "idle", { command: "c" }),
          ],
          undefined,
          writes
        ),
        {
          profile: DESKTOP,
          assume,
          effects: { commandWrites: () => [], definitions },
        }
      );
    // OK: writing the set (or y two levels down) kills the fact `w = false`; writing nothing keeps it
    expect(build({ h: [sel] }).holds(2, eq(w, false)).status).toBe("unverified");
    expect(build({ h: [y] }).holds(2, eq(w, false)).status).toBe("unverified");
    expect(build({ h: [] }).holds(2, eq(w, false)).status).toBe("proved");
    expect(build({ h: [] }).holds(2, not(contains(sel, "a"))).status).toBe("proved");
  });
});

describe("review 3: the checks built on it", () => {
  it("R1 a gesture route through a row that fires but whose command always refuses there", () => {
    const doc = { flag: false };
    const Act = tool({
      id      : "act",
      name    : "Act",
      requires: eq(flag, true),
      writes  : [],
      run     : () => {},
    });
    const def = machine("m", "idle", [
      row("idle", "press", "held", { when: eq(flag, false) }),
      row("held", "release", "idle", { command: Act.id }),
      row("held", "key:Escape", "idle", { restores: true }),
    ]);
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Act);
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    const findings = run(app, [rule("machines-sound"), route("act", ["gesture"])]);
    // OK by the route rule's definition (an input that invokes the command, as for a button whose
    // command never runs), and machines-sound reports the refusal. The gesture never runs act
    expect(lines(findings, "route.act")).toEqual(["proved act: reachable by button, gesture"]);
    expect(lines(findings, "machines-sound")).toEqual([
      "violated m: held --release--> idle: the row can fire while act refuses: r3.flag = false",
    ]);
  });

  it("R2 quiet-press with a press handler declared to write nothing", () => {
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "press", "drag", { does: "grab" }),
        row("drag", "release", "idle"),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { grab: [] }
    );
    const app = appOf(
      {},
      new Probe("ed", [], (ux) => {
        ux.surface("view", { facts: () => new Map(), machines: [[def, { grab: () => {} }]] });
      })
    );
    // lost result: grab declares it writes nothing, which would prove the press quiet given
    // handler-writes:m.grab, the way machine proofs rest on it
    expect(lines(run(app, [rule("quiet-press")]), "quiet-press")).toEqual([
      "unverified m: idle --press--> drag: grab: runs the handler grab on the press, and only a trace shows whether that changes declared state",
    ]);
  });
});
