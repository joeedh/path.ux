// J76: copies of left-out terms at an input that names no instance are undecided, never certain
import { describe, expect, it } from "vitest";
import { check } from "../../scripts/uxmodel/check";
import { S } from "../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp, V } from "../../scripts/uxmodel/mockapps/diagram_split";
import { projectTrace } from "../../scripts/uxmodel/instances";
import { type Model, type Rule, type TermSelector } from "../../scripts/uxmodel/model";
import { eq, state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../scripts/uxmodel/trace";
import { evalTraceRule, type TraceRule } from "../../scripts/uxmodel/trace_rules";
import { bool } from "../../scripts/uxmodel/types";

const big = state("view.big", bool, { instanceOf: "canvas" });

const rule = (
  keeps: TermSelector,
  at: TraceRule["at"] = { command: "view.zoom_in" }
): TraceRule => ({
  kind: "trace",
  id  : "keeps",
  why : "An input changes only what it declares.",
  at,
  keeps,
});

function findings(model: Model, keeps: Rule, trace: readonly TraceEvent[]): string[] {
  return check(model, { name: "test", rules: [keeps] }, { trace })
    .filter((f) => f.rule === keeps.id)
    .map((f) => `${f.status}: ${f.message}`);
}

/** A state with the values of instance `id` changed. */
function inInstance(s: TraceState, id: string, changes: [Term, unknown][]): TraceState {
  return {
    ...s,
    instances: (s.instances ?? []).map((record) =>
      record.id === id ? { ...record, values: new Map([...record.values, ...changes]) } : record
    ),
  };
}

/**
 * The split app's zoom-in, which zooms instance B, with no instance named. `changes` are applied
 * to instance B's state after it, and `define` adds `view.big`, derived from the zoom.
 */
function zoomIn(
  options: { define?: boolean; changes?: (b: ReadonlyMap<Term, unknown>) => [Term, unknown][] } = {}
) {
  const { app } = makeSplitApp({ honest: false });
  if (options.define === true) {
    app.model.define(big, eq(V.zoom, "4"));
  }
  app.click("menubar/open:menubar.menu.view");
  app.click("menubar.menu.view/cmd:view.zoom_in");
  const trace: TraceEvent[] = app.trace.map(({ instance: _, ...event }) => event);
  const last = trace[1];
  const b = last.before.instances!.find((record) => record.id === "B")!.values;
  trace[1] = { ...last, after: inInstance(last.after, "B", options.changes?.(b) ?? []) };
  return { model: app.model, trace };
}

describe("keeps at an input that names no instance", () => {
  it("leaves undecided a copy of a derived term the rule leaves out (P1)", () => {
    const { model, trace } = zoomIn({ define: true, changes: () => [[big, true]] });
    trace[1] = { ...trace[1], before: inInstance(trace[1].before, "B", [[big, false]]) };
    const keeps = rule({ all: true, exceptWrites: true, exceptDerived: true });
    expect(findings(model, keeps, trace)).toEqual([
      "unverified: view.zoom@B, view.big@B changed, and the input names no instance, so whether the rule leaves the change out is not known",
    ]);
  });

  it("leaves undecided a copy of an `except` term beside a declared write (P2)", () => {
    const { model, trace } = zoomIn({ changes: (b) => [[V.grid, !b.get(V.grid)]] });
    expect(
      findings(model, rule({ all: true, exceptWrites: true, except: [V.grid] }), trace)
    ).toEqual([
      "unverified: view.zoom@B, view.grid@B changed, and the input names no instance, so whether the rule leaves the change out is not known",
    ]);
  });

  it("leaves undecided a copy of an `except` term that alone changed (P3)", () => {
    const { model, trace } = zoomIn({
      changes: (b) => [
        [V.grid, !b.get(V.grid)],
        [V.zoom, b.get(V.zoom)],
      ],
    });
    expect(
      findings(model, rule({ all: true, exceptWrites: true, except: [V.grid] }), trace)
    ).toEqual([
      "unverified: view.grid@B changed, and the input names no instance, so whether the rule leaves the change out is not known",
    ]);
  });

  it("leaves undecided a copy of a refusal write at a refused input (P5)", () => {
    const { model, trace } = zoomIn({ changes: (b) => [[V.grid, !b.get(V.grid)]] });
    model.refusalWrites.push(V.grid);
    trace[1] = { ...trace[1], ran: false, refusal: "no" };
    expect(findings(model, rule({ all: true, exceptWrites: true }, {}), trace)).toEqual([
      'unverified: view.zoom_in refused it ("no"), and view.zoom@B, view.grid@B changed, and the input names no instance, so whether the rule leaves the change out is not known',
    ]);
  });

  it("counts an input with an undecided copy as uncompared, even beside a certain change", () => {
    const { model, trace } = zoomIn();
    const last = trace[1];
    const flipped = !last.before.values.get(S.hasClipboard);
    trace[1] = {
      ...last,
      after: { ...last.after, values: new Map([...last.after.values, [S.hasClipboard, flipped]]) },
    };
    const result = evalTraceRule(
      model,
      rule({ all: true, exceptWrites: true }, {}),
      projectTrace(model, trace)
    );
    expect([
      result.checked,
      result.uncompared,
      result.hits.length,
      result.unattributed.length,
    ]).toEqual([1, 1, 1, 1]);
  });

  it("names an instance that neither state lists", () => {
    const { model, trace } = zoomIn();
    trace[1] = { ...trace[1], instance: "Z" };
    expect(findings(model, rule({ all: true, exceptWrites: true }), trace)).toEqual([
      "unverified: view.zoom@B changed, and the input names the instance Z, which neither of its states lists, so whether the rule leaves the change out is not known",
    ]);
  });
});
