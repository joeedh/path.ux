// An input a check reads and cannot decide, because it had not settled, leaves a doubt
import { describe, expect, it } from "vitest";

import { check, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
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
