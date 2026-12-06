// An input that did not settle because a tool it started has not ended: its outcome is not read
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { toolStillRunning } from "../../../scripts/uxmodel/trace_forms";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { jsonProblems, newlyViolated, roundTrip } from "./forms";

const flag = state("run.flag", bool);

/** An app whose key A runs arm, which starts the machine k. */
function armed() {
  const doc = { flag: false };
  const Arm = tool({ id: "arm", name: "Arm", writes: [], run: () => {} });
  const def = machine("k", "idle", [
    row("idle", "command:arm", "armed"),
    row("armed", "key:Escape", "idle", { restores: true }),
  ]);
  const app = appOf(
    doc,
    new Probe("ed", [keymap("km", [["A", Arm]])], (ux) => {
      ux.state(flag, () => doc.flag);
      ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  app.pressKey("A");
  return app as App<unknown>;
}

const run = (app: App<unknown>, trace: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "test", []), { trace });

/** The first input recorded as still running the tool `waiting`. */
const running = (event: TraceEvent, waiting = "arm", extra: Partial<TraceEvent> = {}) => ({
  ...event,
  ran      : false,
  settled  : false,
  waitingOn: [{ kind: "tool" as const, command: waiting }],
  ...extra,
});

describe("an input whose tool is still running", () => {
  it("is not read as a tool that did not run", () => {
    const app = armed();
    expect(app.trace[0]).toMatchObject({ command: "arm", ran: true, step: { on: "command:arm" } });
    const plain = run(app, app.trace);
    const found = run(app, [running(app.trace[0])]);
    expect(newlyViolated(plain, found)).toEqual([]);
    expect(
      found.find((f) => f.rule === "conformance.machines" && f.status === "unverified")?.message
    ).toMatch(/arm, which was still running/);
  });

  it("is read as refused where it says so, and where it waits on another tool", () => {
    const app = armed();
    const plain = run(app, app.trace);
    for (const event of [
      running(app.trace[0], "arm", { refusal: "not now" }),
      running(app.trace[0], "other.tool"),
    ]) {
      expect(newlyViolated(plain, run(app, [event]))).toEqual([
        "conformance.machines violated machines: input 0 (key A): k took command:arm, and arm did not run at the input",
      ]);
    }
  });

  it("is read back from JSON, and a refusal beside its own running tool is one error", () => {
    const app = armed();
    const trace = [running(app.trace[0])];
    expect(roundTrip(app.model, trace)[0]).toMatchObject({ ran: false, settled: false });
    const json = traceToJSON(trace);
    const refused = { ...json, events: [{ ...json.events[0], refusal: "not now" }] };
    const problems = jsonProblems(app.model, refused);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/refusal/);
  });
});

describe("an input that names no command, beside another input's running tool", () => {
  it("is read as recorded", () => {
    const app = armed();
    const event = { ...running(app.trace[0]), command: undefined };
    expect(toolStillRunning(event)).toBeUndefined();
  });
});
