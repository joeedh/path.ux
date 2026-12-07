// A machine step recorded apart from any input, as `other gesture <machine> <row>`
import { describe, expect, it } from "vitest";

import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { machine, row, type MachineStep } from "../../../scripts/uxmodel/machine";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { findings, jsonProblems, line } from "./forms";

const painting = state("late.painting", bool);

/** An app whose machine starts a stroke on a press, and the records a host writes for it. */
function strokeApp() {
  const doc = { painting: false };
  const Stroke = tool<typeof doc>({
    id    : "stroke",
    name  : "Stroke",
    writes: [painting],
    run   : (ctx) => void (ctx.painting = true),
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
  // one honest press gives the recorded states the probes build on
  app.pointer(surface, "press", {});
  const idle = app.trace[0].before;
  const stroking = { ...idle, values: new Map([...idle.values, [painting, true]]) };
  const input = (on: string, extra: Partial<TraceEvent> = {}): TraceEvent => ({
    input   : `pointer ${on} ${surface}`,
    scope   : "ed",
    takenBy : "unknown the stroke had not started",
    ran     : false,
    before  : idle,
    after   : idle,
    notified: [],
    ...extra,
  });
  const step = (from: string, on: string, rowAt: number, to: string): MachineStep => ({
    machine: "m",
    from,
    on,
    row: rowAt,
    to,
    surface,
  });
  const gesture = (at: MachineStep, extra: Partial<TraceEvent> = {}): TraceEvent => ({
    ...input("", extra),
    input  : `other gesture m ${at.row}`,
    takenBy: "machine m",
    step   : at,
    facts  : new Map(),
    ...extra,
  });
  const started = gesture(step("idle", "press", 0, "stroking"), {
    command: Stroke.id,
    ran    : true,
    after  : stroking,
  });
  return { app: app as App<unknown>, surface, idle, stroking, input, step, gesture, started };
}

const lines = (found: ReturnType<typeof findings>, rule: string) =>
  found.filter((f) => f.rule === rule).map(line);

describe("a machine step on an other record", () => {
  it("carries a step that names the record's machine and row", () => {
    const { app, step, gesture } = strokeApp();
    const bad = [
      { ...gesture(step("stroking", "move", 1, "stroking")), input: "other gesture m 0" },
      { ...gesture(step("idle", "press", 0, "stroking")), step: undefined },
    ];
    expect(lines(findings(app, bad), "well-formed")).toEqual([
      `well-formed unverified input 0 (other gesture m 0): the trace spells the input "other gesture m 0", and its step is row 1 of m, so what reads the input or its taker was not checked at this input`,
      `well-formed unverified input 1 (other gesture m 0): the trace spells the input "other gesture m 0", and the record carries no step, so what reads the input or its taker was not checked at this input`,
    ]);
    const json = traceToJSON(bad, { inline: true });
    expect(jsonProblems(app.model, json)).toHaveLength(2);
  });

  it("is held to the table: the row exists and leaves the state the machine was in", () => {
    const { app, step, gesture } = strokeApp();
    expect(
      lines(
        findings(app, [gesture(step("stroking", "move", 1, "stroking"))]),
        "conformance.machines"
      )
    ).toEqual([
      "conformance.machines violated machines: input 0 (other gesture m 1): this step of m starts in stroking, and m starts in idle, with no step of that copy before it in the trace",
    ]);
    expect(
      lines(findings(app, [gesture(step("idle", "press", 7, "stroking"))]), "conformance.machines")
    ).toEqual([
      "conformance.machines violated machines: input 0 (other gesture m 7): m fired row 7 but the first matching row is 0",
    ]);
  });

  it("moves the machine where the step is in the trace, not where the input that caused it is", () => {
    const { app, stroking, input, step, started } = strokeApp();
    const move = (from: string) =>
      input("move", {
        takenBy: "machine m",
        ran    : true,
        before : stroking,
        after  : stroking,
        step   : step(from, "move", 1, "stroking"),
        facts  : new Map(),
      });
    expect(lines(findings(app, [started, move("stroking")]), "conformance.machines")).toEqual([
      "conformance.machines observed machines: a declared row fired in each of 2 recorded input(s)",
    ]);
    const before = [{ ...move("stroking"), before: stroking }, started];
    expect(lines(findings(app, before), "conformance.machines")[0]).toBe(
      "conformance.machines violated machines: input 0 (pointer move ed/surface:view): this step of m starts in stroking, and m starts in idle, with no step of that copy before it in the trace"
    );
  });

  it("after the release that would end it: nothing reports the late gesture", () => {
    const { app, input, started } = strokeApp();
    const late = [
      input("press", { settled: false, waitingOn: [{ kind: "answer", command: "stroke" }] }),
      input("move"),
      input("release"),
      started,
    ];
    expect(
      findings(app, late)
        .filter((f) => f.tier === "trace")
        .map(line)
    ).toEqual([
      "conformance.takers unverified trace: 3 of 4 input(s) do not say what took them, the first input 0 (pointer press ed/surface:view), so what reads the taker was not checked there",
      "conformance.declared-change unverified state: before input 1 (pointer move ed/surface:view): not compared, because the input before it, input 0 (pointer press ed/surface:view), had not settled when the state after it was recorded: it was waiting on an answer from stroke that was still pending",
      "conformance.machines observed machines: a declared row fired in each of 1 recorded input(s)",
      "exclusive-gesture:m observed m: 1 recorded gesture(s), and no input taken by anything else came during them",
    ]);
  });
});
