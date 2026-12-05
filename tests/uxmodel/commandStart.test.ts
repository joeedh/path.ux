// A machine starts on a command, by a `command:<id>` row out of its start state, whatever route
// runs the command
import { describe, expect, it } from "vitest";
import { type Finding } from "../../scripts/uxmodel/check";
import { effectsOf, surroundingsOf } from "../../scripts/uxmodel/check_machines";
import { TOUCH } from "../../scripts/uxmodel/library";
import { machine, row, type TransitionDef } from "../../scripts/uxmodel/machine";
import { machineIssues } from "../../scripts/uxmodel/machine_issues";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../scripts/uxmodel/model";
import { eq, state, type Pred, type Term } from "../../scripts/uxmodel/predicate";
import { bool } from "../../scripts/uxmodel/types";
import { appOf, Probe, run } from "./probe";

const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "test" };
const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "test",
  commands: { ids: [command] },
  anyOf,
});
const lines = (findings: readonly Finding[], id: string) =>
  findings.filter((f) => f.rule === id).map((f) => `${f.status} ${f.subject}: ${f.message}`);

const flag = state("cs.flag", bool);

interface Options {
  readonly rows?: readonly TransitionDef[];
  readonly armRequires?: Pred;
  readonly armWrites?: readonly Term[];
  readonly when?: Pred;
  readonly button?: boolean;
  readonly key?: boolean;
}

/** An app whose machine k starts on `arm`, and whose drag runs `act`, which needs the flag. */
function appWith(options: Options = {}) {
  const doc = { flag: false, armed: 0, acted: 0 };
  const Arm = tool({
    id      : "arm",
    name    : "Arm",
    requires: options.armRequires,
    writes  : options.armWrites,
    run     : () => void doc.armed++,
  });
  const Act = tool({
    id      : "act",
    name    : "Act",
    requires: eq(flag, true),
    writes  : [],
    run     : () => void doc.acted++,
  });
  const def = machine(
    "k",
    "idle",
    options.rows ?? [
      row("idle", "command:arm", "armed"),
      row("armed", "release", "idle", { command: Act.id }),
      row("armed", "key:Escape", "idle", { restores: true }),
    ],
    options.when
  );
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", options.key === false ? [] : [keymap("km", [["Escape", Arm]])], (ux) => {
      ux.state(flag, () => doc.flag);
      if (options.button) {
        ux.toolbar().tool(Arm);
      }
      ux.toolbar().tool(Act);
      surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  return { app, doc, def, surface };
}

describe("a machine that starts on a command", () => {
  it("starts when a toolbar click runs the command", () => {
    const { app, doc, surface } = appWith({ button: true, key: false });
    expect(lines(run(app, [route("arm", ["button"])]), "route.arm")).toEqual([
      "proved arm: reachable by button",
    ]);
    app.click("ed/cmd:arm");
    expect(app.trace[0]).toMatchObject({
      takenBy: "control ed/cmd:arm",
      command: "arm",
      ran    : true,
      step   : { machine: "k", on: "command:arm", to: "armed" },
    });
    // the gesture the command started holds the pointer
    doc.flag = true;
    app.pointer(surface, "release", {});
    expect(app.trace[1]).toMatchObject({ takenBy: "machine k", command: "act", ran: true });
    expect(doc.acted).toBe(1);
  });

  it("does not start when the command refuses", () => {
    const { app, doc } = appWith({ button: true, armRequires: eq(flag, true) });
    app.click("ed/cmd:arm");
    app.pressKey("Escape");
    expect(app.trace.map((e) => [e.takenBy, e.ran, e.step])).toEqual([
      ["control ed/cmd:arm", false, undefined],
      ["keymap km", false, undefined],
    ]);
    expect(doc.armed).toBe(0);
  });

  it("is inert under touch when the command has only a key route", () => {
    const { app, def } = appWith();
    const issues = machineIssues(
      def,
      TOUCH,
      [],
      effectsOf(app.model),
      surroundingsOf(app.model, "k")
    );
    expect(issues.map((issue) => `${issue.kind} ${issue.subject}: ${issue.message}`)).toEqual([
      "inert-row idle --command:arm--> armed: arm has no route with touch input other than a gesture, and a gesture starts no machine",
      "inert-row armed --key:Escape--> idle (restores): touch input has no key:Escape event",
    ]);
    expect(lines(run(app, [sound], { profile: TOUCH }), "machines-sound")).toEqual([
      "proved k: 3 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with touch events; 2 row(s) cannot fire with touch input",
    ]);
    // on desktop the key route works, and arm, which declares no writes, may leave anything
    expect(lines(run(app, [sound]), "machines-sound")).toEqual([
      "unverified k: armed --release--> idle: could not decide whether the row can fire while act refuses: the command arm may change what the requirement of act reads",
    ]);
  });

  it("carries the command's requirement into the next state unless the command writes it", () => {
    const kept = appWith({ armRequires: eq(flag, true), armWrites: [] });
    expect(run(kept.app, [sound]).find((f) => f.rule === "machines-sound")).toMatchObject({
      status : "proved",
      subject: "k",
      given  : ["command-writes:arm", "command-writes:act", "exclusive-gesture:k"],
    });
    const written = appWith({ armRequires: eq(flag, true), armWrites: [flag] });
    expect(lines(run(written.app, [sound]), "machines-sound")).toEqual([
      "unverified k: armed --release--> idle: could not decide whether the row can fire while act refuses: the command arm may change what the requirement of act reads",
    ]);
  });

  it("loses the machine's condition when the command declares no writes", () => {
    const declared = appWith({ when: eq(flag, true), armWrites: [] });
    expect(run(declared.app, [sound]).find((f) => f.rule === "machines-sound")).toMatchObject({
      status: "proved",
    });
    const undeclared = appWith({ when: eq(flag, true) });
    expect(lines(run(undeclared.app, [sound]), "machines-sound")).toEqual([
      "unverified k: armed --release--> idle: could not decide whether the row can fire while act refuses: the command arm may change what the requirement of act reads",
    ]);
  });

  it("reports a command: row out of another state, on an unknown command, or with a command", () => {
    const { app } = appWith({
      rows: [
        row("idle", "press", "armed"),
        row("armed", "command:arm", "idle", { restores: true }),
        row("idle", "command:nope", "armed"),
        row("idle", "command:arm", "armed", { command: "act" }),
      ],
    });
    const findings = run(app, [sound]);
    expect(lines(findings, "well-formed")).toEqual([
      "violated model: machine k: armed --command:arm--> idle (restores): a command:arm row has to leave the start state idle, since a command starts a machine and does not reach one that is away from its start",
      "violated model: machine k: idle --command:arm--> armed: run act: a command:arm row cannot run a command of its own, since arm has already run when it fires",
      "violated model: machine k: idle --command:nope--> armed: nope is not a command of the model",
    ]);
    expect(lines(findings, "machines-sound")).toEqual([
      "violated k: armed --command:arm--> idle (restores): a command:arm row has to leave the start state idle, since a command starts a machine and does not reach one that is away from its start",
      "violated k: idle --command:nope--> armed: nope is not a command of the model",
      "violated k: idle --command:arm--> armed: run act: a command:arm row cannot run a command of its own, since arm has already run when it fires",
      "violated k: armed: no sequence of desktop events leads from armed back to idle",
      "violated k: armed: the machine holds the input in armed with no desktop event that restores what it changed",
    ]);
  });
});
