// Second review: machines, `when` and handler writes. `// FAULT:` marks an output that is wrong
// today, `// FIXED:` one that was wrong and is now asserted correct, and `// OK:` one that was
// right all along. Each probe asserts what the checker does now
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row, type MachineDef } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Via } from "../../../scripts/uxmodel/model";
import { eq, is, nonEmpty, state, type Pred, type Term } from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf, variant } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "review",
  commands: { ids: [command] },
  anyOf,
});
const rule = (kind: "machines-sound" | "quiet-press"): Rule => ({ kind, id: kind, why: "review" });
const statuses = (findings: readonly Finding[], id: string) =>
  findings.filter((f) => f.rule === id).map((f) => `${f.status} ${f.subject}`);

function surfaceModel(
  machines: MachineDef[],
  commands: { id: string; requires?: Pred; writes?: Term[] }[]
): Model {
  const model = new Model();
  model.addScope(scope("ed", "Ed"));
  for (const command of commands) {
    model.addCommand({ ...command, name: command.id, opaque: false, reads: [] });
    model.addRoute({
      command: command.id,
      via    : "gesture",
      scope  : "ed",
      node   : "ed/surface:view",
      machine: machines[0].id,
    });
  }
  for (const def of machines) {
    model.addMachine(def);
  }
  model.setSurface({
    node       : "ed/surface:view",
    scope      : "ed",
    machines   : machines.map((m) => m.id),
    rawHandlers: 0,
  });
  return model;
}

const Shape = kind("R2Shape");
const sel = state("r2.sel", setOf(ref(Shape)));
const dragging = state("r2.dragging", bool);
const x = state("r2.x", bool);

describe("review 2: what an earlier row leaves in place", () => {
  it("M1 a press guard that the release's command requires, with no handler at all", () => {
    const doc = { sel: new Set<string>(), moved: 0 };
    const Move = tool({
      id      : "move",
      name    : "Move",
      requires: nonEmpty(sel),
      writes  : [],
      run     : () => void doc.moved++,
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
        ux.toolbar().tool(Move);
        surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    // FIXED: nothing writes sel while the machine holds the pointer, so the press guard is still
    // a fact at the release, and move never refuses
    expect(statuses(run(app, [rule("machines-sound")]), "machines-sound")).toEqual(["proved m"]);
    // with the selection empty the press finds no row, so the release reaches no row either
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    doc.sel.add("s1");
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    expect(app.trace.map((e) => [e.takenBy, e.command, e.ran])).toEqual([
      ["nothing", undefined, false],
      ["nothing", undefined, false],
      ["machine m", undefined, true],
      ["machine m", "move", true],
    ]);
  });

  it("M2 a handler on an earlier row writes what a later command requires", () => {
    const rows = [
      row("idle", "press", "drag", { does: "grab" }),
      row("drag", "release", "idle", { command: "drop" }),
      row("drag", "key:Escape", "idle", { restores: true }),
    ];
    const commands = [{ id: "drop", requires: eq(dragging, true) }];
    const rules = { name: "r", rules: [rule("machines-sound")] };
    // FIXED: grab declares no writes, so it may set dragging, and no path to the release leaves
    // dragging as the start state had it
    const open = surfaceModel([machine("m", "idle", rows)], commands);
    const openFindings = check(open, rules);
    expect(statuses(openFindings, "machines-sound")).toEqual([
      "unverified m: drag --release--> idle",
    ]);
    expect(openFindings.find((f) => f.rule === "machines-sound")?.message).toBe(
      "could not decide whether the row can fire while drop refuses: the handler grab may change what the requirement of drop reads"
    );
    // FIXED: the same when grab declares that it writes dragging
    const declared = surfaceModel(
      [machine("m", "idle", rows, undefined, { grab: [dragging] })],
      commands
    );
    expect(statuses(check(declared, rules), "machines-sound")).toEqual([
      "unverified m: drag --release--> idle",
    ]);
    // OK: a grab that declares it writes nothing leaves dragging as the press found it
    const quiet = surfaceModel([machine("m", "idle", rows, undefined, { grab: [] })], commands);
    expect(statuses(check(quiet, rules), "machines-sound")).toEqual([
      "violated m: drag --release--> idle",
    ]);
  });

  it("M3 a row the path to its state makes unfireable is proved a route, and a loud press", () => {
    const released = surfaceModel(
      [
        machine("m", "idle", [
          row("idle", "press", "drag", { when: eq(x, true) }),
          row("drag", "release", "idle", { when: eq(x, false), command: "act" }),
          row("drag", "release", "idle"),
          row("drag", "key:Escape", "idle", { restores: true }),
        ]),
      ],
      [{ id: "act" }]
    );
    const rules = {
      name : "r",
      rules: [rule("machines-sound"), rule("quiet-press"), route("act", ["gesture"])],
    };
    const first = check(released, rules);
    // FIXED: x is true when the press leaves idle and nothing writes it, so the row that runs
    // act never fires, and the route is refuted
    expect(statuses(first, "route.act")).toEqual(["violated act"]);
    expect(statuses(first, "machines-sound")).toEqual([
      "violated m: drag --release--> idle [r2.x = false]: run act",
      "violated m: act",
    ]);
    expect(first.find((f) => f.rule === "machines-sound")?.message).toBe(
      "the guard can never hold in drag, where r2.x = true always holds"
    );

    const pressed = surfaceModel(
      [
        machine("m", "idle", [
          row("idle", "press", "armed", { when: eq(x, true) }),
          row("armed", "press", "idle", { when: eq(x, false), command: "act" }),
          row("armed", "press", "idle"),
          row("armed", "key:Escape", "idle", { restores: true }),
        ]),
      ],
      [{ id: "act" }]
    );
    // FIXED: the same row on a second press never fires, so no press runs a command
    expect(statuses(check(pressed, rules), "quiet-press")).toEqual(["proved machines"]);
  });

  it("M4 a handler that writes the input of a derived term `when` reads", () => {
    const Mode = variant("R2Mode", { Read: {}, Write: {} });
    const mode = state("r2.mode", Mode);
    const writing = state("r2.writing", bool);
    const doc = { mode: { tag: "Write" } };
    const Save = tool({
      id      : "save",
      name    : "Save",
      requires: eq(writing, true),
      writes  : [],
      run     : () => {},
    });
    // toRead declares mode, and writing is derived from mode, as DeclaredWrites expects
    const def = machine(
      "w",
      "idle",
      [
        row("idle", "press", "drag", { does: "toRead" }),
        row("drag", "release", "idle", { command: Save.id }),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      eq(writing, true),
      { toRead: [mode] }
    );
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.toolbar().tool(Save);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [[def, { toRead: () => void (doc.mode = { tag: "Read" }) }]],
        });
      })
    );
    app.derive(writing, is(mode, "Write"));
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    // the release fired the row, and save refused
    expect(app.trace[1]).toMatchObject({ takenBy: "machine w", command: "save", ran: false });
    const findings = run(app, [rule("machines-sound")], { trace: true });
    // FIXED: `when` reads writing, which is derived from mode, and toRead writes mode, so `when`
    // is not a fact at the release
    expect(statuses(findings, "machines-sound")).toEqual(["unverified w: drag --release--> idle"]);
    expect(findings.filter((f) => f.status === "violated")).toEqual([]);
  });

  it("M5 a handler that declares it writes nothing, and does", () => {
    const doc = { x: true };
    const Act = tool({ id: "act", name: "Act", requires: eq(x, true), writes: [], run: () => {} });
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "press", "drag"),
        row("drag", "move", "drag", { does: "flip" }),
        row("drag", "release", "idle", { command: Act.id }),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      eq(x, true),
      { flip: [] }
    );
    let surface = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(x, () => doc.x);
        ux.toolbar().tool(Act);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [[def, { flip: () => void (doc.x = false) }]],
        });
      })
    );
    app.pointer(surface, "press", {});
    app.pointer(surface, "move", {});
    app.pointer(surface, "release", {});
    expect(app.trace[2]).toMatchObject({ command: "act", ran: false });
    const findings = run(app, [rule("machines-sound")], { trace: true });
    // FIXED: the trace holds flip to its `writes`, and the proof that rests on flip writing
    // nothing is withdrawn
    expect(statuses(findings, "machines-sound")).toEqual(["unverified m"]);
    expect(findings.filter((f) => f.status === "violated")).toEqual([
      {
        rule   : "handler-writes:m.flip",
        status : "violated",
        tier   : "trace",
        subject: "the handler flip of m",
        message:
          "input 1 (pointer move ed/surface:view): the handler flip of m changed r2.x, which it does not declare",
      },
    ]);
    // without the trace the proof stands, and names the declaration and the exclusive gesture it
    // rests on
    expect(
      run(app, [rule("machines-sound")]).find((f) => f.rule === "machines-sound")
    ).toMatchObject({
      status: "proved",
      given : ["handler-writes:m.flip", "command-writes:act", "exclusive-gesture:m"],
    });
  });

  it("M6 a row with a handler and a command: the handler's write is laid on the command", () => {
    const y = state("r2.y", bool);
    const marked = (writes?: Record<string, Term[]>) => {
      const doc = { x: false, y: false };
      const Act = tool({ id: "act", name: "Act", writes: [x], run: () => void (doc.x = true) });
      const def = machine(
        "m",
        "idle",
        [
          row("idle", "press", "drag"),
          row("drag", "release", "idle", { does: "mark", command: Act.id }),
          row("drag", "key:Escape", "idle", { restores: true }),
        ],
        undefined,
        writes
      );
      let surface = "";
      const app = appOf(
        doc,
        new Probe("ed", [], (ux) => {
          ux.state(x, () => doc.x);
          ux.state(y, () => doc.y);
          ux.toolbar().tool(Act);
          surface = ux.surface("view", {
            facts   : () => new Map(),
            machines: [[def, { mark: () => void (doc.y = true) }]],
          });
        })
      );
      app.pointer(surface, "press", {});
      app.pointer(surface, "release", {});
      return run(app, [rule("machines-sound")], { trace: true });
    };
    const writesOf = (findings: readonly Finding[]) =>
      findings
        .filter((f) => f.rule === "conformance.writes")
        .map((f) => `${f.status}: ${f.message}`);

    // FIXED: mark declares y, and act declares x. DeclaredWrites leaves out both, which leaves
    // nothing to compare at the one input that ran act
    const declared = marked({ mark: [y] });
    expect(writesOf(declared)).toEqual([]);
    expect(declared.filter((f) => f.status === "violated")).toEqual([]);
    expect(declared.find((f) => f.rule === "handler-writes:m.mark")?.status).toBe("observed");

    // a mark that declares no writes may have made the change, so act is not blamed for it
    expect(writesOf(marked())).toEqual([
      "unverified: input 1 (pointer release ed/surface:view): r2.y changed, and the handler mark that ran with act declares no writes, so the change is not attributed to act",
    ]);

    // a change that neither declares is a fault of one of the two, and the proof that rests on
    // mark's declaration is withdrawn
    const neither = marked({ mark: [] });
    expect(writesOf(neither)).toEqual([
      "violated: input 1 (pointer release ed/surface:view): act or the handler mark of m changed r2.y, which neither declares",
    ]);
    expect(statuses(neither, "machines-sound")).toEqual(["unverified m"]);
  });

  it("M7 two paths to one state, one through a handler that writes `when`", () => {
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "press", "a"),
        row("idle", "hold", "b", { does: "touch" }),
        row("a", "move", "c"),
        row("b", "move", "c"),
        row("c", "release", "idle", { command: "act" }),
        row("a", "key:Escape", "idle", { restores: true }),
        row("b", "key:Escape", "idle", { restores: true }),
        row("c", "key:Escape", "idle", { restores: true }),
      ],
      eq(x, true),
      { touch: [x] }
    );
    const findings = check(surfaceModel([def], [{ id: "act", requires: eq(x, true) }]), {
      name : "r",
      rules: [rule("machines-sound")],
    });
    // OK: c is reached through touch on one path, so `when` is not assumed at its release
    expect(statuses(findings, "machines-sound")).toEqual(["unverified m: c --release--> idle"]);
  });

  it("M8 a row out of a state nothing reaches is said to fire", () => {
    const def = machine("m", "idle", [
      row("idle", "press", "idle"),
      row("ghost", "release", "idle", { command: "act" }),
    ]);
    const findings = check(surfaceModel([def], [{ id: "act", requires: eq(x, true) }]), {
      name : "r",
      rules: [rule("machines-sound")],
    });
    // OK: ghost is unreachable, and act with it
    expect(statuses(findings, "machines-sound")).toEqual([
      "violated m: ghost",
      "violated m: act",
      "violated m: ghost --release--> idle",
    ]);
    // FIXED (cosmetic): the third finding says that the row never fires, and why
    expect(findings.at(-1)?.message).toBe(
      "the row never fires, because no sequence of events leads to its state ghost"
    );
  });
});
