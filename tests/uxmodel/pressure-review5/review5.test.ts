// Review 5: probes of the six commits e70ce2fa..31222712. Each test pins what the checker does
// today: `FIXED:` marks a wrong claim or a lost result that has since been fixed, with the
// reason, and `OK:` a right one
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { TOUCH } from "../../../scripts/uxmodel/library";
import { machine, row, type MachineDef } from "../../../scripts/uxmodel/machine";
import { keymap, tool, type ToolDef } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../../scripts/uxmodel/model";
import { and, eq, not, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

interface Doc {
  flag: boolean;
  other: boolean;
}

const flag = state("r5.flag", bool);
const other = state("r5.other", bool);
const either = state("r5.either", bool);
const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "test" };
const quiet: Rule = { kind: "quiet-press", id: "quiet-press", why: "test" };
const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "test",
  commands: { ids: [command] },
  anyOf,
});
const lines = (findings: readonly Finding[], rule: string) =>
  findings.filter((f) => f.rule === rule).map((f) => `${f.status} ${f.subject}: ${f.message}`);
const statuses = (findings: readonly Finding[], rule: string) =>
  findings.filter((f) => f.rule === rule).map((f) => f.status);
const steps = (trace: readonly { takenBy: string; ran: boolean; step?: { to: string } }[]) =>
  trace.map((e) => [e.takenBy, e.ran, e.step?.to]);

interface Setup {
  readonly machines: readonly (readonly [MachineDef, Record<string, () => void>?])[];
  readonly arm?: (doc: Doc) => ToolDef<Doc>;
  readonly surfaces?: number;
  /** A second editor whose one surface holds these machines. */
  readonly second?: readonly MachineDef[];
}

/** One editor with `arm` on a button, `act` (needs the flag false) and `act2` in a menu. */
function appWith(setup: Setup) {
  const doc: Doc = { flag: true, other: false };
  const Arm = setup.arm?.(doc) ?? tool<Doc>({ id: "arm", name: "Arm", writes: [], run: () => {} });
  const Act = tool<Doc>({
    id      : "act",
    name    : "Act",
    requires: eq(flag, false),
    writes  : [],
    run     : () => {},
  });
  const Act2 = tool<Doc>({ id: "act2", name: "Act2", writes: [], run: () => {} });
  const surfaces: string[] = [];
  const editors = [
    new Probe<Doc>("ed", [], (ux) => {
      ux.state(flag, () => doc.flag);
      ux.state(other, () => doc.other);
      ux.toolbar().tool(Arm);
      ux.menu("m", "M").tool(Act).tool(Act2);
      for (let n = 0; n < (setup.surfaces ?? 1); n++) {
        surfaces.push(
          ux.surface(`v${n}`, {
            facts   : () => new Map(),
            machines: setup.machines.map(([def, handlers]) => [def, handlers ?? {}] as const),
          })
        );
      }
    }),
    ...(setup.second === undefined
      ? []
      : [
          new Probe<Doc>("ed2", [], (ux) => {
            surfaces.push(
              ux.surface("w", {
                facts   : () => new Map(),
                machines: setup.second!.map((def) => [def, {}] as const),
              })
            );
          }),
        ]),
  ];
  const app = appOf(doc, ...editors);
  app.derive(either, and(eq(flag, true), eq(other, true)));
  return { app, doc, surfaces, editors };
}

/** A machine that a press drags, a release ends and Escape cancels. */
const drag = (id: string, cancel = "key:Escape") =>
  machine(id, "idle", [
    row("idle", "press", "drag"),
    row("drag", "release", "idle"),
    row("drag", cancel, "idle", { restores: true }),
  ]);

/** A machine that starts on arm, with its release running `command`. */
const armed = (id: string, command?: string, when?: ReturnType<typeof eq>) =>
  machine(id, "idle", [
    row("idle", "command:arm", "armed", { when }),
    row("armed", "release", "idle", { command }),
    row("armed", "key:Escape", "idle", { restores: true }),
  ]);

describe("review 5: F5, event names", () => {
  it("FIXED: a key row spelled as the host never sends it is an unknown event", () => {
    for (const [on, sent] of [
      ["key:Ctrl+Z", "key:ctrl+Z"],
      ["key:a", "key:A"],
    ]) {
      const { app, surfaces } = appWith({ machines: [[drag("k", on)]] });
      // FIXED: the host sends a chord only as normalizeChord spells it, so a `key:` name in any
      // other spelling is unknown, the row never fires, and drag has no cancel
      expect(lines(run(app, [sound]), "machines-sound")).toEqual([
        `violated k: drag --${on}--> idle (restores): ${on} is not an event a host sends, so the row never fires; a host sends that key as ${sent}`,
        "violated k: drag: the machine holds the input in drag with no desktop event that restores what it changed",
      ]);
      app.pointer(surfaces[0], "press", {});
      app.pressKey(on.slice(4));
      expect(steps(app.trace)).toEqual([
        ["machine k", true, "drag"],
        ["machine k", false, undefined],
      ]);
    }
  });

  it("OK: a keymap binding in another spelling is read as the host reads it", () => {
    const doc: Doc = { flag: true, other: false };
    const Act2 = tool<Doc>({ id: "act2", name: "Act2", writes: [], run: () => {} });
    const app = appOf(doc, new Probe<Doc>("ed", [keymap("km", [["Ctrl+z", Act2]])], () => {}));
    // the keymap keeps the chord as written, and the host and every static check normalise it
    expect(app.pressKey("ctrl+Z")).toBe(true);
    const findings = run(app, [route("act2", ["hotkey"])], { trace: true });
    expect(lines(findings, "route.act2")).toEqual(["proved act2: reachable by hotkey"]);
    expect(statuses(findings, "conformance.keys")).toEqual(["observed"]);
  });

  it("OK: names that are almost known never fire, and no profile revives them", () => {
    for (const on of ["Press", "key:", "command:arm now"]) {
      const { app } = appWith({
        machines: [
          [
            machine("k", "idle", [
              row("idle", "press", "drag"),
              row("drag", on, "idle", { restores: true }),
              row("drag", "release", "idle"),
            ]),
          ],
        ],
      });
      for (const profile of [undefined, TOUCH]) {
        const found = lines(run(app, [sound], { profile }), "machines-sound");
        // `command:arm now` names a command the model lacks, so it is malformed rather than unknown
        expect(found[0]).toMatch(
          on.startsWith("command:")
            ? /^violated k: drag --command:arm now--> idle \(restores\): a command:arm now row has to leave the start state/
            : new RegExp(`^violated k: drag --${on}--> idle \\(restores\\): ${on} is not an event`)
        );
        expect(found.join("\n")).not.toMatch(/^proved/m);
      }
    }
  });
});

describe("review 5: F4, copies of a machine", () => {
  it("FIXED: a cancel is not compared across another copy's change", () => {
    const box: { doc?: Doc } = {};
    const k = machine(
      "k",
      "idle",
      [
        row("idle", "press", "drag", { does: "set" }),
        row("drag", "key:Escape", "idle", { does: "unset", restores: true }),
        row("idle", "command:arm", "armed", { does: "set2" }),
        row("armed", "key:Escape", "idle", { does: "unset2", restores: true }),
      ],
      undefined,
      { set: [flag], unset: [flag], set2: [other], unset2: [other] }
    );
    const { app, surfaces, doc } = appWith({
      surfaces: 2,
      machines: [
        [
          k,
          {
            set   : () => void (box.doc!.flag = false),
            unset : () => void (box.doc!.flag = true),
            set2  : () => void (box.doc!.other = true),
            unset2: () => void (box.doc!.other = false),
          },
        ],
      ],
    });
    box.doc = doc;
    app.pointer(surfaces[0], "press", {});
    app.click("ed/cmd:arm");
    app.pressKey("Escape");
    app.pressKey("Escape");
    // each copy undoes exactly what it did
    expect(
      app.trace.map((e) => [e.step?.surface, e.step?.to, [...e.after.values.values()]])
    ).toEqual([
      [surfaces[0], "drag", [false, false, false]],
      [surfaces[1], "armed", [false, true, false]],
      [surfaces[0], "idle", [true, true, true]],
      [surfaces[1], "idle", [true, false, false]],
    ]);
    const findings = run(app, [], { trace: true });
    // FIXED: neither cancel left anything of its own copy behind. A comparison with the copy's
    // start is made only when no other input changed state while the copy was away
    expect(lines(findings, "conformance.machines")).toEqual([
      "unverified machines: input 2 (key Escape): k cancelled, but input 1 (click ed/cmd:arm) changed r5.other, and the last step of k on ed/surface:v0 before it (input 0) ended in drag, so whether the cancel restored what k changed was not compared",
      "unverified machines: input 3 (key Escape): k cancelled, but input 2 (key Escape) changed r5.flag, r5.either, and the last step of k on ed/surface:v1 before it (input 1) ended in armed, so whether the cancel restored what k changed was not compared",
    ]);
    expect(statuses(findings, "exclusive-gesture:k")).toEqual(["violated", "violated"]);
  });

  it("OK: a cancel is still compared across an input of something else that changed nothing", () => {
    const box: { doc?: Doc } = {};
    const k = machine(
      "k",
      "idle",
      [
        row("idle", "press", "drag", { does: "set" }),
        row("drag", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { set: [flag] }
    );
    const { app, surfaces, doc } = appWith({
      machines: [[k, { set: () => void (box.doc!.flag = false) }]],
    });
    box.doc = doc;
    app.pointer(surfaces[0], "press", {});
    app.click("ed/cmd:arm");
    app.pressKey("Escape");
    expect(lines(run(app, [], { trace: true }), "conformance.machines")).toEqual([
      "violated machines: input 2 (key Escape): k cancelled, and r5.flag is not as before input 0 (pointer press ed/surface:v0), the last step of that copy from idle",
    ]);
  });

  it("FIXED: a step on a surface the model does not list for the machine is a malformed record", () => {
    const { app, surfaces } = appWith({ machines: [[drag("k")]] });
    app.pointer(surfaces[0], "press", {});
    app.pointer(surfaces[0], "release", {});
    const relabel = (at: readonly number[]) =>
      app.trace.map((e, i) =>
        !at.includes(i) || e.step === undefined
          ? e
          : { ...e, step: { ...e.step, surface: "ed/surface:nowhere" } }
      );
    const malformed = (n: number) =>
      `input ${n} (pointer ${n === 0 ? "press" : "release"} ed/surface:v0): the step of k names ed/surface:nowhere, which the model does not list k on, so the record is malformed`;
    // FIXED: a step on a surface that does not list its machine is a malformed record, and the
    // machine's walks are unverified from it on
    const one = check(app.model, { name: "t", rules: [quiet] }, { trace: relabel([1]) });
    expect(lines(one, "conformance.machines")).toEqual([
      `unverified machines: ${malformed(1)}, and no later step of k was checked`,
    ]);
    expect(lines(one, "exclusive-gesture:k")).toEqual([
      `unverified k: ${malformed(1)}, and no later input was tested`,
    ]);
    expect(lines(one, "quiet-press")).toEqual([
      `unverified k: ${malformed(1)}, and no press of k from it on was compared`,
    ]);
    // FIXED: every step relabelled is observed nowhere
    const all = check(app.model, { name: "t", rules: [quiet] }, { trace: relabel([0, 1]) });
    expect(lines(all, "conformance.machines")).toEqual([
      `unverified machines: ${malformed(0)}, and no later step of k was checked`,
    ]);
    expect(statuses(all, "exclusive-gesture:k")).toEqual(["unverified"]);
    expect(statuses(all, "quiet-press")).toEqual(["unverified"]);
  });

  it("OK: a malformed step of one machine breaks no other machine's exclusive gesture", () => {
    const { app, surfaces } = appWith({ machines: [[drag("j")]], second: [drag("k")] });
    app.pointer(surfaces[0], "press", {});
    // j is away while a step of k, on a surface that does not list k, changes the flag
    const after = { ...app.trace[0].after, values: new Map(app.trace[0].after.values) };
    after.values.set(flag, false);
    const trace = [
      app.trace[0],
      {
        ...app.trace[0],
        takenBy: "machine k",
        before : app.trace[0].after,
        after,
        step: { machine: "k", from: "idle", on: "press", row: 0, to: "drag", surface: "nowhere" },
      },
    ];
    const findings = check(app.model, { name: "t", rules: [] }, { trace });
    expect(lines(findings, "exclusive-gesture:j")).toEqual([
      "unverified j: input 1 (pointer press ed/surface:v0): machine k took it, and the last step of j before it (input 0) ended in drag; r5.flag changed; but the step of k names nowhere, which the model does not list k on, so the record is malformed",
    ]);
  });

  it("FIXED: a trace rule whose mark and check name different machines keeps one mark", () => {
    const box: { doc?: Doc } = {};
    const a = machine(
      "a",
      "idle",
      [
        row("idle", "command:arm", "armed", { does: "set" }),
        row("armed", "release", "idle"),
        row("armed", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { set: [flag] }
    );
    const { app, surfaces, doc } = appWith({
      machines: [[a, { set: () => void (box.doc!.flag = false) }], [drag("b")]],
    });
    box.doc = doc;
    app.click("ed/cmd:arm");
    app.pointer(surfaces[0], "release", {});
    app.pointer(surfaces[0], "press", {});
    app.pointer(surfaces[0], "release", {});
    expect(app.trace.map((e) => e.step?.machine)).toEqual(["a", "a", "b", "b"]);
    const cross: Rule = {
      kind : "trace",
      id   : "cross",
      why  : "test",
      at   : { step: { machine: "b", to: "start" } },
      keeps: { terms: [flag] },
      since: { event: { step: { machine: "a", from: "start", to: "away" } }, state: "before" },
    };
    // FIXED: the flag did change since a left its start, which the rule exists to report. Marks
    // are kept per copy only when the mark and the check name one machine
    expect(lines(run(app, [cross], { trace: true }), "cross")).toEqual([
      "violated input 3 (pointer release ed/surface:v0): r5.flag changed since before input 0 (click ed/cmd:arm)",
    ]);
  });

  it("OK: a mark one of several copies takes for a check on another machine decides nothing", () => {
    const { app, surfaces } = appWith({ surfaces: 2, machines: [[drag("a")], [drag("b")]] });
    app.pointer(surfaces[0], "press", {});
    app.pointer(surfaces[0], "release", {});
    expect(app.trace.map((e) => e.step?.machine)).toEqual(["a", "a"]);
    const cross: Rule = {
      kind : "trace",
      id   : "cross",
      why  : "test",
      at   : { step: { machine: "a", to: "start" } },
      keeps: { terms: [flag] },
      since: { event: { step: { machine: "b", from: "start", to: "away" } }, state: "before" },
    };
    // b takes no mark here, so the rule compares nothing and is not ambiguous
    expect(statuses(run(app, [cross], { trace: true }), "cross")).toEqual(["unverified"]);
    const swapped: Rule = {
      ...cross,
      at   : { step: { machine: "b", to: "start" } },
      since: { event: { step: { machine: "a", from: "start", to: "away" } }, state: "before" },
    };
    expect(lines(run(app, [swapped], { trace: true }), "cross")).toEqual([
      "unverified trace: a step of a took the mark, and a has more than one copy while the rule checks another machine, so which copy's mark applies is not known",
    ]);
  });
});

describe("review 5: F1, a path is no surer than its least sure row", () => {
  it("OK: a sure start row next to a doubtful one decides the rows behind both", () => {
    const m2 = machine("m2", "idle", [
      row("idle", "command:arm", "armed"),
      row("idle", "press", "armed"),
      row("armed", "move", "b"),
      row("b", "move", "c"),
      row("c", "release", "idle", { command: "act2" }),
      row("armed", "key:Escape", "idle", { restores: true }),
      row("b", "key:Escape", "idle", { restores: true }),
      row("c", "key:Escape", "idle", { restores: true }),
    ]);
    const { app, surfaces } = appWith({ machines: [[armed("m1")], [m2]] });
    const findings = run(app, [sound, route("act2", ["gesture"])]);
    expect(lines(findings, "machines-sound").filter((l) => l.includes("m2"))).toEqual([
      "unverified m2: idle --command:arm--> armed: could not decide whether the row can fire: m1 also start on arm and may take it first",
    ]);
    expect(statuses(findings, "route.act2")).toEqual(["proved"]);
    // m1 is idle and has no press row, so the press goes to m2
    for (const name of ["press", "move", "move", "release"]) {
      app.pointer(surfaces[0], name, {});
    }
    expect(app.trace.at(-1)).toMatchObject({ command: "act2", ran: true });
  });

  it("OK: rows three deep behind a doubtful start row are undecided, never refuted", () => {
    const m3 = machine("m3", "idle", [
      row("idle", "command:arm", "armed", { when: eq(flag, true) }),
      row("armed", "move", "b"),
      row("b", "move", "c"),
      row("c", "release", "idle", { command: "act" }),
      row("c", "press", "idle", { command: "act2" }),
      row("armed", "key:Escape", "idle", { restores: true }),
      row("b", "key:Escape", "idle", { restores: true }),
      row("c", "key:Escape", "idle", { restores: true }),
    ]);
    const { app } = appWith({ machines: [[armed("m1")], [m3]] });
    const findings = run(app, [sound, quiet, route("act", ["gesture"])]);
    // the release runs act, which needs the flag false, while the flag is true since the start
    expect(statuses(findings, "machines-sound").filter((s) => s !== "unverified")).toEqual([
      "proved",
    ]);
    expect(lines(findings, "machines-sound")).toContain(
      "unverified m3: c --release--> idle: could not decide whether the row can fire while act refuses: it is reached through idle --command:arm--> armed [r5.flag = true], which may not fire: m1 also start on arm and may take it first"
    );
    expect(statuses(findings, "quiet-press")).toEqual(["unverified"]);
    expect(statuses(findings, "route.act")).toEqual(["unverified"]);
  });

  it("FIXED: a rival whose start row can never fire leaves the start row sure", () => {
    const { app } = appWith({
      machines: [[armed("m1", undefined, and(eq(flag, true), not(eq(flag, true))))], [armed("m2")]],
    });
    // FIXED: a rival counts only where its start row's condition can hold
    expect(lines(run(app, [sound]), "machines-sound")).toEqual([
      "violated m1: idle --command:arm--> armed [r5.flag = true and not r5.flag = true]: its condition can never hold",
      "violated m1: armed: no sequence of events leads to the state armed",
      "proved m2: 3 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events",
    ]);
    app.click("ed/cmd:arm");
    expect(app.trace[0].step?.machine).toBe("m2");
  });

  it("OK: a rival ruled out only by an invariant leaves a proof that rests on the invariant", () => {
    const { app } = appWith({
      machines: [[armed("m1", undefined, eq(other, true))], [armed("m2")]],
    });
    const never: Rule = {
      kind : "invariant",
      id   : "never-other",
      why  : "test",
      holds: eq(other, false),
    };
    const proved = run(app, [sound, never]).find((f) => f.subject === "m2");
    expect(proved?.status).toBe("proved");
    expect(proved?.given).toContain("never-other");
    // without the invariant m1 may take arm first
    expect(lines(run(app, [sound]), "machines-sound")).toContain(
      "unverified m2: idle --command:arm--> armed: could not decide whether the row can fire: m1 also start on arm and may take it first"
    );
  });
});

describe("review 5: F3, a command's declared writes", () => {
  const liar = (doc: Doc) =>
    tool<Doc>({ id: "arm", name: "Arm", writes: [], run: () => void (doc.other = true) });

  it("OK: a broken command declaration withdraws the results of every machine that starts on it", () => {
    const { app, editors } = appWith({
      machines: [[armed("m1")]],
      second  : [armed("m2")],
      arm     : liar,
    });
    app.click("ed/cmd:arm");
    const findings = run(app, [sound], { trace: true });
    expect(lines(findings, "command-writes:arm")).toEqual([
      "violated arm: input 0 (click ed/cmd:arm): arm changed r5.other, which it does not declare",
    ]);
    expect(statuses(findings, "machines-sound")).toEqual(["unverified", "unverified"]);
    // the host does start m2 when its editor is active
    app.active = editors[1];
    app.pressKey("Escape");
    app.click("ed/cmd:arm");
    expect(app.trace.at(-1)?.step?.machine).toBe("m2");
  });

  it("FIXED: a route violation that rests on no gesture stands when the gesture's command breaks", () => {
    const { app } = appWith({ machines: [[armed("m1", "act2")]], arm: liar });
    app.click("ed/cmd:arm");
    // FIXED: act2 has no button route whatever arm writes, and a route result lists a command's
    // writes only where a gesture route took part in the verdict
    expect(lines(run(app, [route("act2", ["button"])]), "route.act2")).toEqual([
      "violated act2: needs a route by button; has menu, gesture",
    ]);
    expect(lines(run(app, [route("act2", ["button"])], { trace: true }), "route.act2")).toEqual([
      "violated act2: needs a route by button; has menu, gesture",
    ]);
    // a verdict the gesture decides still lists arm's declaration, and the trace withdraws it
    expect(lines(run(app, [route("act2", ["gesture"])], { trace: true }), "route.act2")).toEqual([
      "unverified act2: reachable by menu, gesture, but only given command-writes:arm, which the evidence breaks",
    ]);
  });
});

describe("review 5: F2, a command: row's guard read across its handler", () => {
  it("FIXED: a handler that declares no writes and clears the guard leaves the step unchecked", () => {
    const box: { doc?: Doc } = {};
    const m = machine(
      "m",
      "idle",
      [
        row("idle", "command:arm", "armed", { when: eq(flag, true), does: "h" }),
        row("armed", "release", "idle"),
        row("armed", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { h: [] }
    );
    const { app, doc } = appWith({
      machines: [[m, { h: () => void (box.doc!.flag = false) }]],
      arm     : () => tool<Doc>({ id: "arm", name: "Arm", run: () => {} }),
    });
    box.doc = doc;
    app.click("ed/cmd:arm");
    // the host read the guard after arm and before h, and it held
    expect(steps(app.trace)).toEqual([["control ed/cmd:arm", true, "armed"]]);
    const findings = run(app, [], { trace: true });
    expect(lines(findings, "handler-writes:m.h")).toEqual([
      "unverified the handler h of m: input 0 (click ed/cmd:arm): r5.flag changed, and arm declares no writes, so the change is not attributed to the handler",
    ]);
    // FIXED: the same input leaves h's declaration undecided, so the state after it does not
    // answer for the guard, and the step is not refuted on that declaration
    expect(lines(findings, "conformance.machines")).toEqual([
      "unverified machines: input 0 (click ed/cmd:arm): a guard of m is read after arm ran and before the handler h ran, which declares writes that the same input puts in doubt, and the trace records the state only after both, so the step was not checked",
    ]);
  });

  it("OK: a guard read across a handler the input does not put in doubt still refutes a step", () => {
    const m = machine(
      "m",
      "idle",
      [
        row("idle", "command:arm", "armed", { when: eq(flag, true), does: "h" }),
        row("armed", "release", "idle"),
        row("armed", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { h: [other] }
    );
    const { app, doc } = appWith({ machines: [[m, { h: () => {} }]] });
    doc.flag = false;
    app.click("ed/cmd:arm");
    expect(steps(app.trace)).toEqual([["control ed/cmd:arm", true, undefined]]);
    // a forged step: m took arm while its guard was false, and h changed only what it declares
    const after = { ...app.trace[0].after, values: new Map(app.trace[0].after.values) };
    after.values.set(other, true);
    const step = { machine: "m", from: "idle", on: "command:arm", row: 0, to: "armed" };
    const trace = [{ ...app.trace[0], after, step: { ...step, surface: "ed/surface:v0" } }];
    const findings = check(app.model, { name: "t", rules: [] }, { trace });
    expect(lines(findings, "conformance.machines")).toEqual([
      "violated machines: input 0 (click ed/cmd:arm): m no row handles command:arm in idle with the recorded facts",
    ]);
    expect(findings.find((f) => f.rule === "conformance.machines")?.given).toEqual([
      "handler-writes:m.h",
    ]);
  });

  it("OK: a handler that writes what a guard reads through a derived term hides the guard", () => {
    const box: { doc?: Doc } = {};
    const m = machine(
      "m",
      "idle",
      [
        row("idle", "command:arm", "armed", { when: eq(either, false), does: "h" }),
        row("armed", "release", "idle"),
        row("armed", "key:Escape", "idle", { restores: true }),
      ],
      undefined,
      { h: [other] }
    );
    const { app, doc } = appWith({ machines: [[m, { h: () => void (box.doc!.other = true) }]] });
    box.doc = doc;
    app.click("ed/cmd:arm");
    expect(steps(app.trace)).toEqual([["control ed/cmd:arm", true, "armed"]]);
    expect(statuses(run(app, [], { trace: true }), "conformance.machines")).toEqual(["unverified"]);
  });
});
