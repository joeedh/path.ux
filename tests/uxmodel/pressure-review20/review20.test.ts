// Review 20 probes: unknown takers in a gesture, owners per instance, and other gesture records
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { machine, row, type MachineStep } from "../../../scripts/uxmodel/machine";
import { makeSplitApp } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { nonEmpty, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { findings, jsonProblems, line, newlyViolated } from "../traceforms/forms";

const trace = (found: ReturnType<typeof findings>) =>
  found.filter((f) => f.tier === "trace").map(line);

// ---- A: an unknown taker mid-gesture -------------------------------------------------------
const Shape = kind("R20Shape");
const sel = state("r20.sel", setOf(ref(Shape)));
const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "test" };

function gestureApp() {
  const doc = { sel: new Set(["s1"]), moved: 0 };
  const Move = tool({
    id      : "move",
    name    : "Move",
    requires: nonEmpty(sel),
    writes  : [],
    run     : () => void doc.moved++,
  });
  const Clear = tool({ id: "clear", name: "Clear", writes: [sel], run: () => doc.sel.clear() });
  const def = machine("m", "idle", [
    row("idle", "press", "drag", { when: nonEmpty(sel) }),
    row("drag", "release", "idle", { command: "move" }),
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
  app.pointer(surface, "press", {});
  app.click("ed/cmd:clear");
  app.pointer(surface, "release", {});
  return app as App<unknown>;
}
const runA = (app: App<unknown>, t: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "test", [sound]), { trace: t });

describe("review20 A: an unknown taker during a gesture", () => {
  it("a click that ran clear, a command no row of m runs, respelled unknown", () => {
    const app = gestureApp();
    const honest = runA(app, app.trace);
    const hidden = app.trace.map((e, i) =>
      i === 1 ? { ...e, takenBy: "unknown a listener the recorder missed" } : e
    );
    const dishonest = runA(app, hidden);
    const xg = (fs: ReturnType<typeof runA>) =>
      fs.filter((f) => f.rule.startsWith("exclusive-gesture")).map(line);
    expect(xg(honest).some((l) => l.includes(" violated "))).toBe(true);
    // clear ran, which no row of m runs, so the unknown taker cannot have been m
    expect(xg(dishonest)).toEqual([
      "exclusive-gesture:m violated m: input 1 (click ed/cmd:clear): a taker the trace does not name (a listener the recorder missed) took it, and the last step of m before it (input 0) ended in drag; it ran clear, which writes r20.sel, and r20.sel changed",
    ]);
  });
});

// ---- B: owners and two open gestures --------------------------------------------------------
const owned = (s: TraceState, owners: Record<string, string>): TraceState => ({
  ...s,
  instances: s.instances!.map((r) => ({ ...r, owner: owners[r.id] })),
});

describe("review20 B: gestures open in both instances", () => {
  it("a second pointer presses the selected shape in B while A's pick is held", () => {
    const made = makeSplitApp();
    made.doc.add("rect", "a");
    made.app.pointer(made.canvas.view, "press", { shape: "s1" });
    const app = made.app as App<unknown>;
    const pressA = app.trace.at(-1)!;
    expect(pressA.instance).toBe("A");
    // B's press on the same shape: the selection is already s1, so nothing changes
    const pressB: TraceEvent = {
      ...pressA,
      instance: "B",
      step    : { ...pressA.step!, from: "idle", to: "pressed" },
      before  : owned(pressA.after, { A: "canvas.pick" }),
      after   : owned(pressA.after, { A: "canvas.pick", B: "canvas.pick" }),
    };
    const t = [pressA, pressB];
    const found = findings(app, t);
    // two pointers on two canvases are honest: B's press steps only B's copy. A's press runs
    // pick, which declares no writes
    expect(trace(found).filter((l) => !l.includes(" observed "))).toEqual([
      "conformance.declared-change unverified state: input 0 (pointer press canvas/surface:view): doc.selection, doc.active changed, and the handler pick of canvas.pick declares no writes",
    ]);
    expect(jsonProblems(app.model, JSON.parse(JSON.stringify(traceToJSON(t))))).toEqual([]);
  });
});

// ---- C: other gesture records ---------------------------------------------------------------
const painting = state("r20.painting", bool);
function strokeApp() {
  const doc = { painting: false };
  const Stroke = tool<typeof doc>({
    id    : "stroke",
    name  : "Stroke",
    writes: [painting],
    run   : (c) => void (c.painting = true),
  });
  const def = machine("m", "idle", [
    row("idle", "press", "stroking", { command: Stroke.id }),
    row("stroking", "move", "stroking"),
    row("stroking", "release", "idle"),
  ]);
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [keymap("km", [["S", Stroke]])], (ux) => {
      ux.state(painting, () => doc.painting);
      surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  app.pointer(surface, "press", {});
  const honest = [...app.trace];
  const idle = honest[0].before;
  const stroking = { ...idle, values: new Map([...idle.values, [painting, true]]) };
  const input = (on: string, extra: Partial<TraceEvent> = {}): TraceEvent => ({
    input   : `pointer ${on} ${surface}`,
    scope   : "ed",
    takenBy : "nothing",
    ran     : false,
    before  : idle,
    after   : idle,
    notified: [],
    ...extra,
  });
  const step = (from: string, on: string, at: number, to: string): MachineStep => ({
    machine: "m",
    from,
    on,
    row: at,
    to,
    surface,
  });
  const gesture = (at: MachineStep, extra: Partial<TraceEvent> = {}): TraceEvent => ({
    ...input(""),
    input  : `other gesture m ${at.row}`,
    takenBy: "machine m",
    step   : at,
    facts  : new Map(),
    ...extra,
  });
  const started = gesture(step("idle", "press", 0, "stroking"), {
    command: "stroke",
    ran    : true,
    after  : stroking,
  });
  return { app: app as App<unknown>, honest, idle, stroking, input, step, gesture, started };
}

describe("review20 C: other gesture records", () => {
  it("dodge: a press recorded as taken by nothing, its row moved to a later record", () => {
    const { app, honest, input, started } = strokeApp();
    expect(honest[0].takenBy).toBe("machine m");
    const alone = findings(app, [input("press")]);
    const moved = findings(app, [input("press"), started]);
    // nothing checks who took a pointer input the trace gives to nothing with no step
    expect(trace(alone).filter((l) => !l.includes(" observed "))).toEqual([]);
    expect(newlyViolated(alone, moved)).toEqual([]);
  });

  it("a record for a release row, and two records for one row", () => {
    const { app, stroking, gesture, step, started, input } = strokeApp();
    const release = gesture(step("stroking", "release", 2, "idle"), {
      before: stroking,
      after : stroking,
    });
    const r1 = findings(app, [started, release]);
    expect(trace(r1).filter((l) => !l.includes(" observed "))).toEqual([]);
    const r2 = findings(app, [started, { ...started, before: stroking }]);
    expect(trace(r2).filter((l) => l.includes(" violated "))).toEqual([
      "conformance.machines violated machines: input 1 (other gesture m 0): this step of m starts in idle, and the step before it for that copy (input 0) ended in stroking",
    ]);
    // honest late start, as the coordinator describes it
    const late = [
      input("press", {
        takenBy  : "unknown op not started",
        settled  : false,
        waitingOn: [{ kind: "answer", command: "stroke" }],
      }),
      input("move", { takenBy: "unknown op not started" }),
      input("release", { takenBy: "unknown op not started" }),
      started,
    ];
    const r3 = findings(app, late);
    const base = findings(app, []);
    const lost =
      base.filter((f) => f.status === "proved").length -
      r3.filter((f) => f.status === "proved").length;
    expect(newlyViolated(base, r3)).toEqual([]);
    expect(lost).toBe(0);
  });
});

// ---- neighbours of the round 19 fixes --------------------------------------------------------
describe("review20: neighbours", () => {
  it("other spellings of a key, and takers with stray text", () => {
    const { app, honest } = strokeApp();
    const e = honest[0];
    const json = (input: string, takenBy = e.takenBy) =>
      jsonProblems(app.model, JSON.parse(JSON.stringify(traceToJSON([{ ...e, input, takenBy }]))));
    // a key respelled, with keypress or with a tab in place of a space, is refused
    for (const input of [
      "other keypress S",
      "other KeyDown S",
      "other keydown\tS x",
      "other\tkeyup S",
      "other keyup  S",
    ]) {
      expect(json(input), input).toHaveLength(1);
    }
    for (const input of ["other dblclick x", "other contextmenu x"]) {
      expect(json(input), input).toEqual([]);
    }
    for (const takenBy of [
      "machine ghost",
      "unknown  two spaces",
      "raw  x",
      "field ghost",
      "control ed/cmd:nothere",
    ]) {
      expect(json(e.input, takenBy), takenBy).toHaveLength(1);
    }
  });
});
