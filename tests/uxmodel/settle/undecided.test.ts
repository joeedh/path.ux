// An input a check reads and cannot decide, because it had not settled, leaves a doubt
import { describe, expect, it } from "vitest";

import { check, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { nonEmpty, state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const mark = state("ud.mark", bool);
const lit = state("ud.lit", bool);
const size = state("ud.size", bool);

/** An app whose machine's handler h declares that it writes the mark. */
function handlerApp() {
  const doc = { mark: false };
  const def = machine(
    "m",
    "idle",
    [row("idle", "press", "dragging", { does: "h" }), row("dragging", "release", "idle")],
    undefined,
    { h: [mark] }
  );
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [keymap("km", [])], (ux) => {
      ux.state(mark, () => doc.mark);
      surface = ux.surface("view", {
        facts   : () => new Map(),
        machines: [[def, { h: () => void (doc.mark = true) }]],
      });
    })
  );
  app.pointer(surface, "press", {});
  return app;
}

/** The input recorded as waiting on a timer when the state after it was taken. */
const unsettled = (event: TraceEvent): TraceEvent => ({
  ...event,
  settled  : false,
  waitingOn: [{ kind: "timer", name: "t" }],
});

const of = (found: readonly Finding[], rule: string) =>
  found.filter((f) => f.rule === rule).map((f) => `${f.status}: ${f.message}`);

describe("a check that reads an input it cannot decide says so", () => {
  it("leaves a doubt for a handler whose input had not settled", () => {
    const app = handlerApp();
    const rules = { name: "t", rules: [] };
    expect(of(check(app.model, rules, { trace: app.trace }), "handler-writes:m.h")).toEqual([
      "observed: the handler changed only what it declares in each of 1 recorded input(s)",
    ]);
    expect(
      of(check(app.model, rules, { trace: [unsettled(app.trace[0])] }), "handler-writes:m.h")
    ).toEqual([
      "unverified: input 0 (pointer press ed/surface:view): not compared, because input 0 (pointer press ed/surface:view) had not settled when the state after it was recorded: it was waiting on the timer t",
    ]);
  });
});

/** An app with a watched term a tool flips, a bound control, and a command whose check is code. */
function stateApp() {
  const doc = { lit: false, size: false };
  const Flip = tool({
    id    : "ud.flip",
    name  : "Flip",
    writes: [lit],
    run   : () => void (doc.lit = !doc.lit),
  });
  const Gate = tool({ id: "ud.gate", name: "Gate", writes: [], canRun: () => true, run: () => {} });
  const ids = { size: "" };
  const app = appOf(
    doc,
    new Probe("ed", [keymap("km", [["F", Flip]])], (ux) => {
      ux.state(lit, () => doc.lit, { watched: true }).state(size, () => doc.size);
      ux.toolbar().tool(Gate);
      ids.size = ux.bound("size", size, (value) => void (doc.size = value as boolean));
    })
  );
  return { app, ids };
}

const WAIT = "had not settled when the state after it was recorded: it was waiting on the timer t";

describe("each check that reads an unsettled input says it did not decide it", () => {
  it("the watched check, for a told change", () => {
    const { app } = stateApp();
    app.pressKey("F");
    const told = { ...unsettled(app.trace[0]), notified: ["ud.lit"] };
    const found = check(app.model, { name: "t", rules: [] }, { trace: [told] });
    expect(of(found, "conformance.watched")).toEqual([
      `unverified: input 0 (key F): ud.lit changed and its watchers were told, but input 0 (key F) ${WAIT}, so this is not counted`,
    ]);
  });

  it("the declared-change check, for a bound control", () => {
    const { app, ids } = stateApp();
    app.edit(ids.size, true);
    const found = check(app.model, { name: "t", rules: [] }, { trace: [unsettled(app.trace[0])] });
    expect(of(found, "conformance.declared-change")).toContain(
      `unverified: input 0 (edit ed/prop:size): not compared, because input 0 (edit ed/prop:size) ${WAIT}`
    );
  });

  it("the declared-change check, for an input nothing took", () => {
    const { app } = stateApp();
    app.pressKey("Q");
    expect(app.trace[0].takenBy).toBe("nothing");
    const found = check(app.model, { name: "t", rules: [] }, { trace: [unsettled(app.trace[0])] });
    expect(of(found, "conformance.declared-change")).toContain(
      `unverified: input 0 (key Q): not compared, because input 0 (key Q) ${WAIT}`
    );
  });

  it("the declared-change check, for the state between two inputs", () => {
    const { app } = stateApp();
    app.pressKey("Q");
    app.pressKey("Q");
    const trace = [unsettled(app.trace[0]), app.trace[1]];
    const found = check(app.model, { name: "t", rules: [] }, { trace });
    expect(of(found, "conformance.declared-change")).toContain(
      `unverified: before input 1 (key Q): not compared, because the input before it, input 0 (key Q), ${WAIT}`
    );
  });

  it("the opaque-reads check, for answers that did not flip", () => {
    const { app } = stateApp();
    app.pressKey("Q");
    const found = check(app.model, { name: "t", rules: [] }, { trace: [unsettled(app.trace[0])] });
    expect(of(found, "conformance.opaque-reads")).toEqual([
      `unverified: input 0 (key Q): not compared, because input 0 (key Q) ${WAIT}`,
    ]);
  });
});

const Shape = kind("UdShape");
const sel = state("ud.sel", setOf(ref(Shape)));

/** A drag that moves the selection, with a click on look in the middle of it. */
function dragApp() {
  const doc = { sel: new Set(["s1"]), moved: 0 };
  const Move = tool({
    id      : "move",
    name    : "Move",
    requires: nonEmpty(sel),
    writes  : [],
    run     : () => void doc.moved++,
  });
  const Look = tool({ id: "look", name: "Look", writes: [], run: () => {} });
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
      ux.toolbar().tool(Move).tool(Look);
      surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  app.pointer(surface, "press", {});
  app.click("ed/cmd:look");
  app.pointer(surface, "release", {});
  return app;
}

describe("exclusive-gesture reads an unsettled input and the state between inputs", () => {
  it("does not count an open input during a gesture, or pass over a change after it", () => {
    const app = dragApp();
    const rules = { name: "t", rules: [] };
    expect(of(check(app.model, rules, { trace: app.trace }), "exclusive-gesture:m")).toEqual([
      "observed: 1 recorded gesture(s), and none of the 1 input(s) taken by anything else during them changed declared state",
    ]);
    // the click on look starts a timer that has not fired when its state is recorded, and clears sel
    const t = [...app.trace];
    t[1] = unsettled(t[1]);
    const clear = (values: ReadonlyMap<Term, unknown>) =>
      new Map<Term, unknown>([...values, [sel, new Set()]]);
    t[2] = {
      ...t[2],
      before: { ...t[2].before, values: clear(t[2].before.values) },
      after : { ...t[2].after, values: clear(t[2].after.values) },
    };
    expect(of(check(app.model, rules, { trace: t }), "exclusive-gesture:m")).toEqual([
      `unverified: input 1 (click ed/cmd:look): control ed/cmd:look took it, and the last step of m before it (input 0) ended in drag; not compared, because input 1 (click ed/cmd:look) ${WAIT}`,
      "unverified: input 2 (pointer release ed/surface:view): ud.sel changed after input 1 (click ed/cmd:look) and before this input, and the last step of m before it (input 0) ended in drag; the trace does not say what made the change",
    ]);
  });
});

/** A machine whose release runs a command that declares its writes, and whose handler h declares its own. */
function sharedApp() {
  const doc = { mark: false, lit: false };
  const Act = tool({ id: "act", name: "Act", writes: [mark], run: () => void (doc.mark = true) });
  const def = machine(
    "m",
    "idle",
    [row("idle", "press", "drag"), row("drag", "release", "idle", { command: "act", does: "h" })],
    undefined,
    { h: [mark] }
  );
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [], (ux) => {
      ux.state(mark, () => doc.mark).state(lit, () => doc.lit);
      ux.toolbar().tool(Act);
      surface = ux.surface("view", {
        facts   : () => new Map(),
        machines: [[def, { h: () => void (doc.lit = true) }]],
      });
    })
  );
  app.pointer(surface, "press", {});
  app.pointer(surface, "release", {});
  return app;
}

describe("a handler sharing its input with a command that declares its writes", () => {
  it("leaves a doubt for a stray change reported against the command", () => {
    const app = sharedApp();
    const found = check(app.model, { name: "t", rules: [] }, { trace: app.trace });
    expect(of(found, "handler-writes:m.h")).toEqual([
      "unverified: input 1 (pointer release ed/surface:view): ud.lit changed, which is reported against act, so the change is not attributed to the handler",
    ]);
    expect(of(found, "conformance.writes")[0]).toMatch(/^violated: input 1 .*ud\.lit/);
  });
});
