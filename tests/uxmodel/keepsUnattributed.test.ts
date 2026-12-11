// J76: a `keeps … exceptWrites` rule names each input whose change it cannot attribute
import { describe, expect, it } from "vitest";
import { check } from "../../scripts/uxmodel/check";
import { machine, row } from "../../scripts/uxmodel/machine";
import { S } from "../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp } from "../../scripts/uxmodel/mockapps/diagram_split";
import { tool } from "../../scripts/uxmodel/mockhost/host";
import { type EventPattern, type Model, type Rule } from "../../scripts/uxmodel/model";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { num, setOf, str } from "../../scripts/uxmodel/types";
import { appOf, Probe } from "./probe";

const size = state("t.size", num);
const layers = state("t.layers", num);
const things = state("t.things", setOf(str));

const keeps = (at: EventPattern, each?: "command"): Rule => ({
  kind: "trace",
  id  : "keeps",
  why : "An input changes only what it declares.",
  at,
  keeps: { all: true, exceptWrites: true },
  ...(each === undefined ? {} : { each }),
});

/** The rule's findings, each as `status: subject: message`. */
function ruleFindings(model: Model, rule: Rule, trace: readonly TraceEvent[]): string[] {
  return check(model, { name: "test", rules: [rule] }, { trace })
    .filter((f) => f.rule === rule.id)
    .map((f) => `${f.status}: ${f.subject}: ${f.message}`);
}

/** A command that writes `t.size`, and a machine whose rows run it with handlers of each kind. */
function make() {
  const ctx = { size: 1, layers: 1 };
  const WithWrites = tool({ id: "t.with", name: "With", writes: [size], run: () => {} });
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("ed", [], (ux) => {
      ux.state(size, () => ctx.size).state(layers, () => ctx.layers);
      ux.toolbar().tool(WithWrites);
    })
  );
  const model = app.model;
  model.addFamily({ scope: "ed", pattern: "item:Thing/*", roles: [], members: things });
  model.addMachine(
    machine(
      "t.drag",
      "idle",
      [
        row("idle", "press", "held", { does: "arm" }),
        row("held", "release", "idle", { does: "drop" }),
        row("held", "move", "held"),
        row("idle", "command:t.with", "idle", { command: "t.with", does: "go" }),
        row("idle", "command:t.with", "idle", { command: "t.with" }),
        row("idle", "command:t.with", "idle", { command: "t.with", does: "arm" }),
      ],
      undefined,
      { arm: [size] }
    )
  );
  app.click("ed/cmd:t.with");
  const base = app.trace[0];
  /** An input after the first, with `fields` and the state after it changed by `changes`. */
  const input = (
    name: string,
    fields: Partial<TraceEvent>,
    changes: [Term, unknown][]
  ): TraceEvent => ({
    ...base,
    input  : `click ed/${name}`,
    command: undefined,
    ran    : false,
    ...fields,
    before: base.after,
    after : { ...base.after, values: new Map([...base.after.values, ...changes]) },
  });
  return { model, base, input };
}

const step = (index: number, from: string, on: string, to: string) => ({
  machine: "t.drag",
  from,
  on,
  row: index,
  to,
});

/** An input of t.with whose row runs the handler go, which declares no writes. */
const viaGo: Partial<TraceEvent> = {
  command: "t.with",
  ran    : true,
  takenBy: "machine t.drag",
  step   : step(3, "idle", "command:t.with", "idle"),
};

describe("keeps with exceptWrites: an input it cannot attribute", () => {
  it("is an unverified finding of its own, naming the input, the handler and what changed", () => {
    const { model, base, input } = make();
    const trace = [base, input("x", viaGo, [[layers, 2]])];
    expect(ruleFindings(model, keeps({}), trace)).toEqual([
      "unverified: input 1 (click ed/x): t.layers changed, and the handler go of t.drag declares no writes, so whether the rule leaves the change out is not known",
    ]);
  });

  it("is reported beside a violated input of the same rule", () => {
    const { model, base, input } = make();
    const trace = [
      base,
      input("x", viaGo, [[layers, 2]]),
      input("y", { command: "t.with", ran: true, takenBy: "control ed/cmd:t.with" }, [[layers, 3]]),
    ];
    expect(ruleFindings(model, keeps({}), trace)).toEqual([
      "violated: input 2 (click ed/y): t.layers changed",
      "unverified: input 1 (click ed/x): t.layers changed, and the handler go of t.drag declares no writes, so whether the rule leaves the change out is not known",
    ]);
  });

  it("names the command when the rule is checked for each command", () => {
    const { model, base, input } = make();
    const trace = [base, input("x", viaGo, [[layers, 2]])];
    expect(ruleFindings(model, keeps({}, "command"), trace)).toEqual([
      "unverified: input 1 (click ed/x): t.with: t.layers changed, and the handler go of t.drag declares no writes, so whether the rule leaves the change out is not known",
    ]);
  });

  it("says when the trace names no row", () => {
    const { model, base, input } = make();
    const unnamed = { ...viaGo, step: undefined };
    const trace = [base, input("x", unnamed, [[layers, 2]])];
    expect(ruleFindings(model, keeps({}), trace)).toEqual([
      "unverified: input 1 (click ed/x): t.layers changed, and the trace does not name the row of t.drag that ran, so whether the rule leaves the change out is not known",
    ]);
  });

  it("says when the input names no instance and a copy of a declared write changed", () => {
    const { app } = makeSplitApp({ honest: false });
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    const trace = app.trace.map(({ instance: _, ...event }) => event);
    expect(ruleFindings(app.model, keeps({ command: "view.zoom_in" }), trace)).toEqual([
      "unverified: input 1 (click menubar.menu.view/cmd:view.zoom_in): view.zoom@B changed, and the input names no instance, so whether the rule leaves the change out is not known",
    ]);
  });

  it("is still held where nothing changed", () => {
    const { model, base, input } = make();
    const trace = [base, input("x", viaGo, [])];
    expect(ruleFindings(model, keeps({}), trace)).toEqual([
      "observed: trace: held at each of 2 matching input(s)",
    ]);
  });
});

describe("keeps with exceptWrites: an input that names no instance", () => {
  /** The zoom-in of the split app, with no instance named and `doc.hasClipboard` flipped too. */
  function strayZoom() {
    const { app } = makeSplitApp({ honest: false });
    app.click("menubar/open:menubar.menu.view");
    app.click("menubar.menu.view/cmd:view.zoom_in");
    const trace = app.trace.map(({ instance: _, ...event }) => event);
    const last = trace[1];
    const flipped = !last.before.values.get(S.hasClipboard);
    trace[1] = {
      ...last,
      after: { ...last.after, values: new Map([...last.after.values, [S.hasClipboard, flipped]]) },
    };
    return { model: app.model, trace };
  }

  it("still reports a change outside every declared write as violated", () => {
    const { model, trace } = strayZoom();
    expect(ruleFindings(model, keeps({ command: "view.zoom_in" }), trace)).toEqual([
      "violated: input 1 (click menubar.menu.view/cmd:view.zoom_in): doc.hasClipboard changed",
      "unverified: input 1 (click menubar.menu.view/cmd:view.zoom_in): view.zoom@B changed, and the input names no instance, so whether the rule leaves the change out is not known",
    ]);
  });

  it("decides nothing where the row's handler declares no writes", () => {
    const { model, trace } = strayZoom();
    model.addMachine(
      machine("t.zoomer", "idle", [
        row("idle", "command:view.zoom_in", "idle", { command: "view.zoom_in", does: "zoom" }),
      ])
    );
    const step = {
      machine: "t.zoomer",
      from   : "idle",
      on     : "command:view.zoom_in",
      row    : 0,
      to     : "idle",
    };
    trace[1] = { ...trace[1], takenBy: "machine t.zoomer", step };
    expect(ruleFindings(model, keeps({ command: "view.zoom_in" }), trace)).toEqual([
      "unverified: input 1 (click menubar.menu.view/cmd:view.zoom_in): doc.hasClipboard, view.zoom@B changed, and the input names no instance, and the handler zoom of t.zoomer declares no writes, so whether the rule leaves the change out is not known",
    ]);
  });
});

describe("keeps with exceptWrites: the wording of an undecided input", () => {
  it("lists unsettled and unattributed inputs in the order of the trace", () => {
    const { model, base, input } = make();
    const open = { settled: false, waitingOn: [] };
    const trace = [base, input("x", viaGo, [[layers, 2]]), input("y", open, [[layers, 2]])];
    expect(ruleFindings(model, keeps({}), trace).map((line) => line.split(": ")[1])).toEqual([
      "input 1 (click ed/x)",
      "input 2 (click ed/y)",
    ]);
  });

  it("names the mark a change is compared with", () => {
    const { model, base, input } = make();
    const rule: Rule = {
      kind : "trace",
      id   : "keeps",
      why  : "An input changes only what it declares.",
      at   : {},
      keeps: { all: true, exceptWrites: true },
      since: { event: { command: "t.with" }, state: "after" },
    };
    const trace = [base, input("x", viaGo, [[layers, 2]])];
    expect(ruleFindings(model, rule, trace)).toEqual([
      "unverified: input 1 (click ed/x): t.layers changed since after input 0 (click ed/cmd:t.with), and the handler go of t.drag declares no writes, so whether the rule leaves the change out is not known",
    ]);
  });

  it("states a change at a refused input beside the refusal", () => {
    const { model, base, input } = make();
    const trace = [base, input("x", { ...viaGo, ran: false, refusal: "busy" }, [[layers, 2]])];
    expect(ruleFindings(model, keeps({}), trace)).toEqual([
      'unverified: input 1 (click ed/x): t.with refused it ("busy"), and t.layers changed, and the handler go of t.drag declares no writes, so whether the rule leaves the change out is not known',
    ]);
  });
});
