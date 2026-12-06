// Review 21 probes: an unknown taker mid-gesture, and an input of another instance
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { nonEmpty, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { findings, line } from "../traceforms/forms";

const Shape = kind("R21Shape");
const sel = state("r21.sel", setOf(ref(Shape)));
const flag = state("r21.flag", bool);

/** m: a press starts a drag, whose release runs nudge (writes flag). */
function app1() {
  const doc = { sel: new Set(["s1"]), flag: false };
  const Nudge = tool({
    id    : "nudge",
    name  : "Nudge",
    writes: [flag],
    run   : () => void (doc.flag = !doc.flag),
  });
  const Clear = tool({ id: "clear", name: "Clear", writes: [sel], run: () => doc.sel.clear() });
  const def = machine("m", "idle", [
    row("idle", "press", "drag", { when: nonEmpty(sel) }),
    row("drag", "release", "idle", { command: "nudge" }),
    row("drag", "key:Escape", "idle", { restores: true }),
  ]);
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [], (ux) => {
      ux.state(sel, () => doc.sel);
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(Nudge).tool(Clear);
      surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  app.pointer(surface, "press", {});
  return { app: app as App<unknown>, press: app.trace[0] };
}
const xg = (app: App<unknown>, t: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "test", []), { trace: t })
    .filter((f) => f.rule.startsWith("exclusive-gesture"))
    .map(line);
const set = (s: TraceState, pairs: [unknown, unknown][]): TraceState => ({
  ...s,
  values: new Map([...s.values, ...pairs] as [never, unknown][]),
});

describe("review21: unknown taker mid-gesture", () => {
  it("the row's own command, unsettled, with a change it does not write", () => {
    const { app, press } = app1();
    const s = press.after;
    const e: TraceEvent = {
      input    : "other timer tick",
      takenBy  : "unknown a listener",
      command  : "nudge",
      ran      : true,
      before   : s,
      after: set(s, [
        [flag, true],
        [sel, new Set()],
      ]),
      notified : [],
      settled  : false,
      waitingOn: [{ kind: "timer", command: "nudge" } as never],
    };
    const out = xg(app, [press, e]);
    // the sel change across an unsettled input is not the input's, so m may have taken it
    const only = xg(app, [press, { ...e, after: set(s, [[flag, true]]) }]);
    expect(out).toEqual(only);
    expect(out).toEqual([
      "exclusive-gesture:m unverified m: input 1 (other timer tick): a taker the trace does not name (a listener) took it, and the last step of m before it (input 0) ended in drag; it ran nudge, which writes r21.flag; whether m itself took it is not known",
    ]);
  });

  it("a row command that declares no writes counts as writing anything", () => {
    const { app, press } = app1();
    const nudge = app.model.commands.get("nudge")!;
    app.model.commands.set("nudge", { ...nudge, writes: undefined });
    const s = press.after;
    const run = (command: string) =>
      xg(app, [
        press,
        {
          input  : "other timer tick",
          takenBy: "unknown a listener",
          command,
          ran     : true,
          before  : s,
          after   : set(s, [[sel, new Set()]]),
          notified: [],
        },
      ]);
    expect(run("nudge").join(" ")).toMatch(/ unverified /);
    expect(run("clear").join(" ")).toMatch(/ violated /);
  });
});

describe("review21: an input of instance B while A's gesture is open", () => {
  function opened() {
    const made = makeSplitApp();
    made.doc.add("rect", "a");
    made.app.pointer(made.canvas.view, "press", { shape: "s1" });
    const app = made.app as App<unknown>;
    return { app, pressA: app.trace.at(-1)! };
  }
  const inB = (pressA: TraceEvent, extra: Partial<TraceEvent>): TraceEvent => ({
    input   : "key G",
    scope   : "canvas",
    instance: "B",
    takenBy : "keymap canvas.view",
    command : "view.grid",
    ran     : true,
    before  : pressA.after,
    after   : pressA.after,
    notified: [],
    ...extra,
  });
  const zoomed = (s: TraceState, id: string): TraceState => ({
    ...s,
    instances: s.instances!.map((r) =>
      r.id === id ? { ...r, values: new Map([...r.values, [V.zoom, "4"]]) } : r
    ),
  });

  it("B runs a command that declares no writes", () => {
    const { app, pressA } = opened();
    const grid = app.model.commands.get("view.grid")!;
    app.model.commands.set("view.grid", { ...grid, writes: undefined });
    const out = findings(app, [pressA, inB(pressA, {})])
      .filter((f) => f.rule.startsWith("exclusive"))
      .map(line);
    expect(out.join(" ")).toMatch(/ violated /);
  });

  it("B's input changes A's zoom", () => {
    const { app, pressA } = opened();
    const out = findings(app, [pressA, inB(pressA, { after: zoomed(pressA.after, "A") })])
      .filter((f) => f.rule.startsWith("exclusive"))
      .map(line);
    expect(out.join(" ")).toMatch(/ violated /);
  });

  it("B's input changes only B's zoom", () => {
    const { app, pressA } = opened();
    const out = findings(app, [pressA, inB(pressA, { after: zoomed(pressA.after, "B") })])
      .filter((f) => f.rule.startsWith("exclusive"))
      .map(line);
    expect(out.join(" ")).toMatch(/ observed /);
  });
});

describe("review21: an unsettled input of instance B", () => {
  it("a shared change across it is a doubt, not attributed to it", () => {
    const made = makeSplitApp();
    made.doc.add("rect", "a");
    made.app.pointer(made.canvas.view, "press", { shape: "s1" });
    const app = made.app as App<unknown>;
    const pressA = app.trace.at(-1)!;
    const shared = [...pressA.after.values.keys()].find(
      (t) => t.instanceOf === undefined && !t.fact
    )!;
    const e: TraceEvent = {
      input    : "other timer tick",
      scope    : "canvas",
      instance : "B",
      takenBy  : "unknown a listener",
      ran      : false,
      before   : pressA.after,
      after    : set(pressA.after, [[shared, "changed"]]),
      notified : [],
      settled  : false,
      waitingOn: [{ kind: "timer" } as never],
    };
    const out = findings(app, [pressA, e])
      .filter((f) => f.rule.startsWith("exclusive"))
      .map(line);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/ unverified .* so the change is not attributed to the input$/);
  });
});
