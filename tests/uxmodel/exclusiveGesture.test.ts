// The assumption `exclusive-gesture:<machine>`: while a machine is away from its start state,
// nothing else changes declared state. Proofs that carry facts from one event to a later one name
// it, and a trace tests it
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { machine, row, type MachineDef } from "../../scripts/uxmodel/machine";
import { keymap, tool, type App } from "../../scripts/uxmodel/mockhost/host";
import { type Rule, type Via } from "../../scripts/uxmodel/model";
import { eq, nonEmpty, state, type Pred } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../scripts/uxmodel/types";
import { appOf, Probe, run } from "./probe";

const Shape = kind("XGShape");
const sel = state("xg.sel", setOf(ref(Shape)));
const flag = state("xg.flag", bool);

const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "test" };
const route = (command: string, anyOf: Via[]): Rule => ({
  kind    : "route",
  id      : `route.${command}`,
  why     : "test",
  commands: { ids: [command] },
  anyOf,
});
const of = (findings: readonly Finding[], rule: string) =>
  findings.filter((finding) => finding.rule === rule);
// checks an app against a trace edited by hand
const runTrace = <CTX>(app: App<CTX>, trace: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "test", [sound]), { trace });

/** Builds an app with one surface, the given machines on it, and a few tools. */
function makeApp(machines: MachineDef[], keys = false) {
  const doc = { sel: new Set(["s1"]), flag: true, moved: 0 };
  const Move = tool({
    id      : "move",
    name    : "Move",
    requires: nonEmpty(sel),
    writes  : [],
    run     : () => void doc.moved++,
  });
  const Clear = tool({ id: "clear", name: "Clear", writes: [sel], run: () => doc.sel.clear() });
  const Look = tool({ id: "look", name: "Look", writes: [], run: () => {} });
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", keys ? [keymap("ed.keys", [["Delete", Clear]])] : [], (ux) => {
      ux.state(sel, () => doc.sel);
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(Move).tool(Clear).tool(Look);
      surface = ux.surface("view", {
        facts   : () => new Map(),
        machines: machines.map((def) => [def, {}] as const),
      });
    })
  );
  return { app, doc, surface };
}

// the release relies on nonEmpty(sel), which only the press checked
const carrying = (id = "m", when?: Pred) =>
  machine(
    id,
    "idle",
    [
      row("idle", "press", "drag", { when: nonEmpty(sel) }),
      row("drag", "release", "idle", { command: "move" }),
      row("drag", "key:Escape", "idle", { restores: true }),
    ],
    when
  );

describe("exclusive gestures: what a static result names", () => {
  it("names the assumption in a proof that carries a fact past the start state", () => {
    const { app } = makeApp([carrying()]);
    const findings = run(app, [sound, route("move", ["gesture"])]);
    expect(of(findings, "machines-sound")).toMatchObject([
      { status: "proved", subject: "m", given: ["command-writes:move", "exclusive-gesture:m"] },
    ]);
    // the only row that runs move leaves drag, so the route rests on the gesture too
    expect(of(findings, "route.move")).toMatchObject([
      { status: "proved", given: ["command-writes:move", "exclusive-gesture:m"] },
    ]);
  });

  it("does not name it for a row out of the start state", () => {
    const def = machine("m", "idle", [
      row("idle", "press", "held", { command: "move" }),
      row("held", "release", "idle", { restores: true }),
    ]);
    const { app } = makeApp([def]);
    const findings = run(app, [sound, route("move", ["gesture"])]);
    // the row can fire while move refuses: a run with nothing in between shows it
    expect(of(findings, "machines-sound")).toEqual([
      {
        rule   : "machines-sound",
        status : "violated",
        tier   : "static",
        subject: "m: idle --press--> held",
        message: "the row can fire while move refuses: xg.sel = {}",
        given  : ["command-writes:move"],
      },
    ]);
    expect(of(findings, "route.move")).toEqual([
      {
        rule   : "route.move",
        status : "proved",
        tier   : "static",
        subject: "move",
        message: "reachable by button, gesture",
        given  : ["command-writes:move"],
      },
    ]);
  });
});

describe("exclusive gestures: what a trace says", () => {
  it("observes a click mid-gesture that changes nothing, and the proof stands", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    app.click("ed/cmd:look");
    app.pointer(surface, "release", {});
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "observed",
        tier   : "trace",
        subject: "m",
        message:
          "1 recorded gesture(s), and none of the 1 input(s) taken by anything else during them changed declared state",
      },
    ]);
    expect(of(findings, "machines-sound")).toMatchObject([{ status: "proved" }]);
  });

  it("leaves it unverified when a term is missing from a mid-gesture input", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    app.click("ed/cmd:look");
    app.pointer(surface, "release", {});
    const values = new Map(app.trace[1].after.values);
    values.delete(sel);
    const trace: TraceEvent[] = [
      app.trace[0],
      { ...app.trace[1], after: { ...app.trace[1].after, values } },
      app.trace[2],
    ];
    const findings = runTrace(app, trace);
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "unverified",
        message:
          "input 1 (click ed/cmd:look): control ed/cmd:look took it, and the last step of m before it (input 0) ended in drag; xg.sel was not recorded on both sides, so a change could not be ruled out",
      },
    ]);
    expect(of(findings, "machines-sound")).toMatchObject([{ status: "proved" }]);
  });

  it("observes a gesture with nothing in between", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "observed",
        message: "1 recorded gesture(s), and no input taken by anything else came during them",
      },
    ]);
  });

  it("says nothing for a machine the trace never takes away from its start", () => {
    const { app, doc, surface } = makeApp([carrying()]);
    doc.sel.clear();
    app.pointer(surface, "press", {});
    app.click("ed/cmd:look");
    expect(app.trace.map((event) => event.takenBy)).toEqual(["nothing", "control ed/cmd:look"]);
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:m")).toEqual([]);
  });

  it("observes a gesture with moves in between that no row takes", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    // m has no move row, so it holds each move with no step, and stays in drag
    app.pointer(surface, "move", {});
    app.pointer(surface, "move", {});
    app.pointer(surface, "release", {});
    expect(app.trace[1]).toMatchObject({ takenBy: "machine m", ran: false });
    expect(app.trace[1].step).toBeUndefined();
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "observed",
        message: "1 recorded gesture(s), and no input taken by anything else came during them",
      },
    ]);
    expect(of(findings, "conformance.machines")).toMatchObject([{ status: "observed" }]);
  });

  it("follows a machine past a move it held, to a click that breaks the gesture", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "move", {});
    app.click("ed/cmd:clear");
    app.pointer(surface, "release", {});
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "violated",
        message:
          "input 2 (click ed/cmd:clear): control ed/cmd:clear took it, and the last step of m before it (input 0) ended in drag; it ran clear, which writes xg.sel, and xg.sel changed",
      },
    ]);
  });

  it("stops following a machine at an input that ran something with no row named", () => {
    const { app, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    app.pointer(surface, "move", {});
    app.click("ed/cmd:clear");
    app.pointer(surface, "release", {});
    // a hand-edited trace in which the move ran something, and names no row
    const trace = app.trace.map((event, i) => (i === 1 ? { ...event, ran: true } : event));
    const findings = runTrace(app, trace);
    // the clear that follows is not tested, since where m was is not known
    expect(of(findings, "exclusive-gesture:m")).toEqual([
      {
        rule   : "exclusive-gesture:m",
        status : "unverified",
        tier   : "trace",
        subject: "m",
        message:
          "input 1 (pointer move ed/surface:view): m took it and the trace names no row, so where m was after it is not known and no later input was tested",
      },
    ]);
    expect(of(findings, "machines-sound")).toMatchObject([{ status: "proved" }]);
  });

  it("is a fault of the machines when an input held with no row changed state", () => {
    const { app, doc, surface } = makeApp([carrying()]);
    app.pointer(surface, "press", {});
    doc.flag = false;
    app.pointer(surface, "move", {});
    app.pointer(surface, "release", {});
    // the change is moved into the move's own record, as if the move had made it
    const trace = app.trace.map((event, i) =>
      i === 1 ? { ...event, before: app.trace[0].after } : event
    );
    expect(of(runTrace(app, trace), "conformance.machines")).toMatchObject([
      {
        status : "violated",
        message:
          "input 1 (pointer move ed/surface:view): machine m took the input with no row, and xg.flag changed",
      },
    ]);
  });

  it("is broken by a key a keymap takes mid-gesture, in a hand-edited trace", () => {
    const { app, surface } = makeApp([carrying()], true);
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    app.pressKey("Delete");
    // the host gives every key to the machine during a gesture, so the key is moved in by hand
    const [press, release, key] = app.trace;
    expect(key).toMatchObject({ takenBy: "keymap ed.keys", command: "clear", ran: true });
    const trace = [press, key, release];
    const findings = runTrace(app, trace);
    expect(of(findings, "exclusive-gesture:m")).toMatchObject([
      {
        status : "violated",
        message:
          "input 1 (key Delete): keymap ed.keys took it, and the last step of m before it (input 0) ended in drag; it ran clear, which writes xg.sel, and xg.sel changed",
      },
      // moving the key in leaves the release's recorded state from before the key
      {
        status : "unverified",
        message:
          "input 2 (pointer release ed/surface:view): xg.sel changed after input 1 (key Delete) and before this input, and the last step of m before it (input 0) ended in drag; the trace does not say what made the change",
      },
    ]);
    expect(of(findings, "machines-sound")).toMatchObject([
      {
        status : "unverified",
        message: expect.stringMatching(
          /but only given exclusive-gesture:m, which the evidence breaks$/
        ),
      },
    ]);
  });

  it("withdraws only the proofs of the machine whose gesture was broken", () => {
    const a = carrying("a", eq(flag, true));
    const b = carrying("b", eq(flag, false));
    const { app, doc, surface } = makeApp([a, b]);
    app.pointer(surface, "press", {});
    app.click("ed/cmd:clear");
    app.pointer(surface, "release", {});
    doc.flag = false;
    doc.sel.add("s1");
    app.pointer(surface, "press", {});
    app.pointer(surface, "release", {});
    expect(app.trace.map((event) => event.takenBy)).toEqual([
      "machine a",
      "control ed/cmd:clear",
      "machine a",
      "machine b",
      "machine b",
    ]);
    const findings = run(app, [sound], { trace: true });
    expect(of(findings, "exclusive-gesture:a").map((finding) => finding.status)).toEqual([
      "violated",
    ]);
    expect(of(findings, "exclusive-gesture:b").map((finding) => finding.status)).toEqual([
      "observed",
    ]);
    expect(of(findings, "machines-sound")).toMatchObject([
      { subject: "a", status: "unverified", given: ["command-writes:move", "exclusive-gesture:a"] },
      { subject: "b", status: "proved", given: ["command-writes:move", "exclusive-gesture:b"] },
    ]);
  });
});
