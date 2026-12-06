// Review 4: probes of the command start rows, shadowed rows, exclusive gestures and the
// no-row-matched rule. Each test pins what the checker does today: `FAULT:` marks a wrong claim,
// `OK:` a right one, and `FIXED:` a claim that was wrong and is now right
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { TOUCH } from "../../../scripts/uxmodel/library";
import { machine, row, type MachineDef } from "../../../scripts/uxmodel/machine";
import {
  keymap,
  tool,
  type KeymapSpec,
  type ToolDef,
} from "../../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../../scripts/uxmodel/model";
import { eq, state, type Pred, type Term } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

interface Doc {
  flag: boolean;
}

const flag = state("r4.flag", bool);
const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "test" };
const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "test",
  commands: { ids: [command] },
  anyOf,
});
const lines = (findings: readonly Finding[], rule: string) =>
  findings.filter((f) => f.rule === rule).map((f) => `${f.status} ${f.subject}: ${f.message}`);
const steps = (trace: readonly { takenBy: string; ran: boolean; step?: { machine: string } }[]) =>
  trace.map((e) => [e.takenBy, e.ran, e.step?.machine]);

/** A tool named `arm` that the probes start machines on. */
function armTool(o: { requires?: Pred; writes?: readonly Term[]; run?: (doc: Doc) => void }) {
  return (doc: Doc): ToolDef<Doc> =>
    tool<Doc>({
      id      : "arm",
      name    : "Arm",
      requires: o.requires,
      writes  : o.writes,
      run     : () => o.run?.(doc),
    });
}

interface Setup {
  readonly machines: readonly (readonly [MachineDef, Record<string, () => void>?])[];
  readonly arm?: (doc: Doc) => ToolDef<Doc>;
  readonly maps?: (arm: ToolDef<Doc>, other: ToolDef<Doc>) => KeymapSpec<Doc>[];
  readonly button?: boolean;
  readonly surfaces?: number;
  readonly flag?: boolean;
}

/** One editor with a flag, `arm`, `act` (needs the flag) and `act2`, and machines on surfaces. */
function appWith(setup: Setup) {
  const doc: Doc = { flag: setup.flag ?? true };
  const Arm = (setup.arm ?? armTool({ writes: [] }))(doc);
  const Other = tool<Doc>({ id: "other", name: "Other", writes: [], run: () => {} });
  const Act = tool<Doc>({
    id      : "act",
    name    : "Act",
    requires: eq(flag, true),
    writes  : [],
    run     : () => {},
  });
  const Act2 = tool<Doc>({ id: "act2", name: "Act2", writes: [], run: () => {} });
  const surfaces: string[] = [];
  const app = appOf(
    doc,
    new Probe("ed", setup.maps?.(Arm, Other) ?? [], (ux) => {
      ux.state(flag, () => doc.flag);
      if (setup.button ?? true) {
        ux.toolbar().tool(Arm);
      }
      ux.menu("m", "M").tool(Act).tool(Act2).tool(Other);
      for (let n = 0; n < (setup.surfaces ?? 1); n++) {
        surfaces.push(
          ux.surface(`v${n}`, {
            facts   : () => new Map(),
            machines: setup.machines.map(([def, handlers]) => [def, handlers ?? {}] as const),
          })
        );
      }
    })
  );
  return { app, doc, surfaces };
}

/** A machine that starts on `arm` and whose release runs `command`. */
const armed = (id: string, command?: string, when?: Pred) =>
  machine(id, "idle", [
    row("idle", "command:arm", "armed", { when }),
    row("armed", "release", "idle", { command }),
    row("armed", "key:Escape", "idle", { restores: true }),
  ]);

describe("review 4: command start rows", () => {
  it("F1 a row past a start row that may never fire is said to fire, so a gesture route is proved", () => {
    // m1 is listed first and has no guard, so the host always gives it arm and m2 never starts
    const rival = appWith({ machines: [[armed("m1")], [armed("m2", "act2")]] });
    const findings = run(rival.app, [sound, route("act2", ["gesture"])]);
    // OK: the start row of m2 and its state are undecided
    expect(lines(findings, "machines-sound")).toContain(
      "unverified m2: idle --command:arm--> armed: could not decide whether the row can fire: m1 also start on arm and may take it first"
    );
    expect(lines(findings, "machines-sound")).toContain(
      "unverified m2: armed --release--> idle: run act2: could not decide whether the row can fire: it is reached through idle --command:arm--> armed, which may not fire: m1 also start on arm and may take it first"
    );
    // FIXED: a row is no surer than the start row on the path to it, so the release row and the
    // gesture route through it are undecided
    expect(lines(findings, "route.act2")).toEqual([
      "unverified act2: could not decide whether a route by gesture works; has menu",
    ]);
    rival.app.click("ed/cmd:arm");
    rival.app.pointer(rival.surfaces[0], "release", {});
    expect(steps(rival.app.trace)).toEqual([
      ["control ed/cmd:arm", true, "m1"],
      ["machine m1", true, "m1"],
    ]);

    // the same with an opaque command that always refuses
    const opaque = appWith({
      machines: [[armed("m2", "act2")]],
      arm: (doc) =>
        tool<Doc>({
          id    : "arm",
          name  : "Arm",
          writes: [],
          canRun: () => ({ reason: "never" }),
          run   : () => void doc,
        }),
    });
    // FIXED: as above; arm decides in code whether it runs, so the route is undecided
    expect(lines(run(opaque.app, [route("act2", ["gesture"])]), "route.act2")).toEqual([
      "unverified act2: could not decide whether a route by gesture works; has menu",
    ]);
  });

  it("F2 a trace step on a command: row reads the guard after the row's own handler ran", () => {
    const def = machine(
      "m",
      "idle",
      [
        row("idle", "command:arm", "armed", { when: eq(flag, true), does: "h" }),
        row("armed", "release", "idle"),
        row("armed", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { h: [flag] }
    );
    let doc: Doc | undefined;
    const { app } = appWith({
      machines: [[def, { h: () => void (doc!.flag = false) }]],
      arm: (d) => {
        doc = d;
        return armTool({ writes: [] })(d);
      },
    });
    // the host reads the guard after arm and before h, as its notes say, and the row fires
    app.click("ed/cmd:arm");
    expect(steps(app.trace)).toEqual([["control ed/cmd:arm", true, "m"]]);
    // FIXED: h may write what the guard reads, and the trace holds the state only after h, so
    // the step is not judged
    expect(lines(run(app, [], { trace: true }), "conformance.machines")).toEqual([
      "unverified machines: input 0 (click ed/cmd:arm): a guard of m is read after arm ran and before the handler h ran, which may write what the guard reads, and the trace records the state only after both, so the step was not checked",
    ]);

    // a handler that declares it writes nothing the guard reads leaves the guard readable after it
    const quiet = appWith({
      machines: [[machine("m", "idle", def.transitions, undefined, { h: [] }), { h: () => {} }]],
    });
    quiet.app.click("ed/cmd:arm");
    expect(lines(run(quiet.app, [], { trace: true }), "conformance.machines")).toEqual([
      "observed machines: a declared row fired in each of 1 recorded input(s)",
    ]);
  });

  it("F3 a command whose writes leave out what it changes: the static result outlives the trace", () => {
    // arm needs the flag false and sets it, while declaring that it writes nothing
    const lie = appWith({
      flag    : false,
      machines: [
        [
          machine("k", "idle", [
            row("idle", "command:arm", "armed", { when: eq(flag, true) }),
            row("armed", "key:Escape", "idle", { restores: true }),
          ]),
        ],
      ],
      arm     : armTool({ requires: eq(flag, false), writes: [], run: (doc) => (doc.flag = true) }),
    });
    lie.app.click("ed/cmd:arm");
    expect(steps(lie.app.trace)).toEqual([["control ed/cmd:arm", true, "k"]]);
    const findings = run(lie.app, [sound], { trace: true });
    // OK: the trace catches the undeclared write, and sees the row fire
    expect(lines(findings, "conformance.writes")).toEqual([
      "violated commands: input 0 (click ed/cmd:arm): arm changed r4.flag, which it does not declare",
    ]);
    expect(lines(findings, "conformance.machines")).toEqual([
      "observed machines: a declared row fired in each of 1 recorded input(s)",
    ]);
    // FIXED: the static violation names arm's declared writes, and the trace breaks them, so it
    // is withdrawn
    expect(lines(findings, "command-writes:arm")).toEqual([
      "violated arm: input 0 (click ed/cmd:arm): arm changed r4.flag, which it does not declare",
    ]);
    expect(lines(findings, "machines-sound")).toEqual([
      "unverified k: idle --command:arm--> armed [r4.flag = true]: its condition can never hold, but only given command-writes:arm, which the evidence breaks",
      "unverified k: armed: no sequence of events leads to the state armed, but only given command-writes:arm, which the evidence breaks",
    ]);

    // the proof form: arm needs the flag and clears it, so act refuses at the release
    const proof = appWith({
      machines: [[armed("k", "act")]],
      arm     : armTool({ requires: eq(flag, true), writes: [], run: (doc) => (doc.flag = false) }),
    });
    proof.app.click("ed/cmd:arm");
    proof.app.pointer(proof.surfaces[0], "release", {});
    expect(proof.app.trace.map((e) => [e.command, e.ran])).toEqual([
      ["arm", true],
      ["act", false],
    ]);
    // FIXED: the proof names arm's declared writes, which the trace breaks, so it is withdrawn
    expect(
      run(proof.app, [sound], { trace: true }).find((f) => f.rule === "machines-sound")
    ).toMatchObject({
      status: "unverified",
      given : ["command-writes:arm", "command-writes:act", "exclusive-gesture:k"],
    });
  });

  it("F4 a click mid-gesture starts a second copy of a machine listed on two surfaces", () => {
    const def = machine("k", "idle", [
      row("idle", "press", "drag"),
      row("drag", "release", "idle"),
      row("idle", "command:arm", "armed"),
      row("armed", "release", "idle"),
      row("armed", "key:Escape", "idle", { restores: true }),
      row("drag", "key:Escape", "idle", { restores: true }),
    ]);
    const { app, surfaces } = appWith({ machines: [[def]], surfaces: 2 });
    app.pointer(surfaces[0], "press", {});
    // the runner on v0 is in drag, and the idle runner on v1 takes arm
    app.click("ed/cmd:arm");
    app.pointer(surfaces[0], "release", {});
    app.pointer(surfaces[1], "release", {});
    expect(app.trace.map((e) => [e.step?.from, e.step?.to])).toEqual([
      ["idle", "drag"],
      ["idle", "armed"],
      ["drag", "idle"],
      ["armed", "idle"],
    ]);
    // FIXED: each step names its surface, and the trace follows each copy of k apart
    expect(app.trace.map((e) => e.step?.surface)).toEqual([...surfaces, ...surfaces]);
    const findings = run(app, [], { trace: true });
    expect(lines(findings, "conformance.machines")).toEqual([
      "observed machines: a declared row fired in each of 4 recorded input(s)",
    ]);
    // the click moved the copy on v1 while the copy on v0 was held, which breaks the assumption
    expect(lines(findings, "exclusive-gesture:k")).toEqual([
      "violated k: input 1 (click ed/cmd:arm): control ed/cmd:arm took it, and the last step of k on ed/surface:v0 before it (input 0) ended in drag; k on ed/surface:v1 went from idle to armed",
      "violated k: input 2 (pointer release ed/surface:v0): machine k took it, and the last step of k on ed/surface:v1 before it (input 1) ended in armed; k on ed/surface:v0 went from drag to idle",
    ]);

    // a cancel is compared with the state before its own copy left the start, not another's
    const box: { doc?: Doc } = {};
    const marked = appWith({
      flag    : false,
      surfaces: 2,
      machines: [
        [
          machine(
            "k",
            "idle",
            [
              row("idle", "press", "drag", { does: "set" }),
              row("drag", "key:Escape", "idle", { does: "unset", restores: true }),
              row("idle", "command:arm", "armed"),
              row("armed", "key:Escape", "idle", { restores: true }),
            ],
            undefined,
            { set: [flag], unset: [flag] }
          ),
          { set: () => void (box.doc!.flag = true), unset: () => void (box.doc!.flag = false) },
        ],
      ],
    });
    box.doc = marked.doc;
    marked.app.pointer(marked.surfaces[0], "press", {});
    marked.app.click("ed/cmd:arm");
    marked.app.pressKey("Escape");
    expect(marked.app.trace.map((e) => [e.step?.surface, e.step?.to])).toEqual([
      ["ed/surface:v0", "drag"],
      ["ed/surface:v1", "armed"],
      ["ed/surface:v0", "idle"],
    ]);
    expect(lines(run(marked.app, [], { trace: true }), "conformance.machines")).toEqual([
      "observed machines: a declared row fired in each of 3 recorded input(s)",
    ]);

    // a step that names no surface cannot say which copy of k took it
    const bare = app.trace.map((e) =>
      e.step === undefined
        ? e
        : {
            ...e,
            step: {
              machine: e.step.machine,
              from   : e.step.from,
              on     : e.step.on,
              row    : e.step.row,
              to     : e.step.to,
            },
          }
    );
    const unnamed = check(app.model, { name: "test", rules: [] }, { trace: bare });
    expect(lines(unnamed, "conformance.machines")).toEqual([
      "unverified machines: input 0 (pointer press ed/surface:v0): k has more than one copy and the step does not say which took it, so where its copies were is not known and no later step of k was checked",
    ]);
    expect(lines(unnamed, "exclusive-gesture:k")).toEqual([
      "unverified k: input 0 (pointer press ed/surface:v0): k has more than one copy and the step does not say which took it, so where its copies were is not known and no later input was tested",
    ]);
  });

  it("F5 a start row on an event no host sends, such as `command:` with no id, is analysed as firing", () => {
    for (const on of ["command:", "Command:arm", "bogus"]) {
      const { app } = appWith({
        machines: [
          [
            machine("k", "idle", [
              row("idle", on, "armed"),
              row("armed", "release", "idle", { command: "act2" }),
              row("armed", "key:Escape", "idle", { restores: true }),
            ]),
          ],
        ],
      });
      const findings = run(app, [sound, route("act2", ["gesture"])]);
      // FIXED: an event no host sends never occurs, so the row never fires and no gesture route
      // runs through it. The state behind it is reported through the row
      expect(lines(findings, "machines-sound")).toEqual([
        `violated k: idle --${on}--> armed: ${on} is not an event a host sends, so the row never fires`,
      ]);
      expect(lines(findings, "route.act2")).toEqual([
        "violated act2: needs a route by gesture; has menu, and 1 route(s) that never work with desktop input",
      ]);
    }
    // a command the model does not hold is in the same class: the row never fires
    const { app } = appWith({
      machines: [[armed("k", "act2")]],
      arm     : () => tool<Doc>({ id: "arm2", name: "Arm2", writes: [], run: () => {} }),
    });
    const findings = run(app, [sound, route("act2", ["gesture"])]);
    expect(lines(findings, "well-formed")).toEqual([
      "violated model: machine k: idle --command:arm--> armed: arm is not a command of the model",
    ]);
    expect(lines(findings, "machines-sound")[0]).toBe(
      "violated k: idle --command:arm--> armed: arm is not a command of the model"
    );
    expect(lines(findings, "route.act2")).toEqual([
      "violated act2: needs a route by gesture; has menu, and 1 route(s) that never work with desktop input",
    ]);
  });

  it("OK: a dead binding as the only route never starts the machine", () => {
    const { app } = appWith({
      button  : false,
      machines: [[armed("k")]],
      maps    : (arm, other) => [keymap("k1", [["A", other]]), keymap("k2", [["A", arm]])],
    });
    expect(lines(run(app, [sound]), "machines-sound")).toEqual([
      "violated k: idle --command:arm--> armed: its condition can never hold",
      "violated k: armed: no sequence of events leads to the state armed",
    ]);
    app.pressKey("A");
    expect(steps(app.trace)).toEqual([["keymap k1", true, undefined]]);
  });

  it("OK: under touch a button route is live", () => {
    const { app } = appWith({ machines: [[armed("k")]] });
    // only the key restores, and touch has no keys
    expect(lines(run(app, [sound], { profile: TOUCH }), "machines-sound")).toEqual([
      "violated k: armed: the machine holds the input in armed with no touch event that restores what it changed",
    ]);
  });

  it("OK: the host gives the command to the next machine when the first one's guard fails after it", () => {
    const { app } = appWith({
      machines: [[armed("m1", undefined, eq(flag, false))], [armed("m2")]],
    });
    expect(lines(run(app, [sound]), "machines-sound")).toContain(
      "unverified m2: idle --command:arm--> armed: could not decide whether the row can fire: m1 also start on arm and may take it first"
    );
    app.click("ed/cmd:arm");
    expect(steps(app.trace)).toEqual([["control ed/cmd:arm", true, "m2"]]);
  });

  it("OK: the machine's condition is read before the command, the guard after it", () => {
    const before = appWith({
      machines: [[machine("m", "idle", armed("m").transitions, eq(flag, true))]],
      arm     : armTool({ writes: [flag], run: (doc) => (doc.flag = false) }),
    });
    before.app.click("ed/cmd:arm");
    expect(steps(before.app.trace)).toEqual([["control ed/cmd:arm", true, "m"]]);
    const after = appWith({
      flag    : false,
      machines: [[armed("m", undefined, eq(flag, true))]],
      arm     : armTool({ writes: [flag], run: (doc) => (doc.flag = true) }),
    });
    after.app.click("ed/cmd:arm");
    expect(steps(after.app.trace)).toEqual([["control ed/cmd:arm", true, "m"]]);
    // the analysis cannot place a guard the command writes, and says so
    expect(lines(run(after.app, [sound]), "machines-sound")[0]).toMatch(/^unverified m:/);
  });

  it("OK: a refused command starts nothing, and the starting input is not an interposed one", () => {
    const refused = appWith({
      flag    : false,
      machines: [[armed("k")]],
      arm     : armTool({ requires: eq(flag, true), writes: [] }),
    });
    refused.app.click("ed/cmd:arm");
    expect(steps(refused.app.trace)).toEqual([["control ed/cmd:arm", false, undefined]]);

    const keyed = appWith({
      button  : false,
      machines: [[armed("k", "act")]],
      maps    : (arm) => [keymap("km", [["A", arm]])],
    });
    keyed.app.pressKey("A");
    keyed.app.pointer(keyed.surfaces[0], "release", {});
    expect(lines(run(keyed.app, [], { trace: true }), "exclusive-gesture:k")).toEqual([
      "observed k: 1 recorded gesture(s), and no input taken by anything else came during them",
    ]);
  });
});

describe("review 4: shadowed rows", () => {
  it("cosmetic: a chain of three names a machine that never takes the press", () => {
    const drag = (id: string) =>
      machine(id, "idle", [
        row("idle", "press", "drag"),
        row("drag", "release", "idle", { restores: true }),
      ]);
    const { app } = appWith({ machines: [[drag("a")], [drag("b")], [drag("c")]] });
    // OK: b and c are shadowed. FIXED: c names only a, since b never takes the press itself
    expect(lines(run(app, [sound]), "machines-sound").slice(1)).toEqual([
      "violated b: idle --press--> drag: the row never fires, because a always takes the press first",
      "violated c: idle --press--> drag: the row never fires, because a always takes the press first",
    ]);
  });
});
