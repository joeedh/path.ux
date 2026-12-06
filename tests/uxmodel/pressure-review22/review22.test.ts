// Review 22 probes: refused commands and their writes, a missed machine step, keeps except
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { machine, row, type MachineStep } from "../../../scripts/uxmodel/machine";
import { makeDiagramApp, S } from "../../../scripts/uxmodel/mockapps/diagram";
import { tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool, enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { code, findings, line } from "../traceforms/forms";

const bad = (fs: ReturnType<typeof findings>) =>
  fs.filter((f) => f.status === "violated").map(line);

describe("review22 1: a refused Delete that set the clipboard flag", () => {
  function deleted(extra: Partial<TraceEvent>, refusalWrites: Term[] = []) {
    const { app, doc } = makeDiagramApp();
    app.refusalWrites(refusalWrites);
    doc.add("rect", "a");
    doc.select(["s1"]);
    app.pressKey("Delete");
    const del = app.trace.at(-1)!;
    const after: TraceState = {
      ...del.after,
      values: new Map([...del.after.values, [S.hasClipboard, true]]),
    };
    const event = { ...del, after, ...extra };
    const u = app as App<unknown>;
    return bad(findings(u, [...app.trace.slice(0, -1), event])).filter((l) =>
      l.includes("hasClipboard")
    );
  }

  it("is held to the command's writes with the house rules, ran or refused", () => {
    expect(deleted({})).toEqual([
      "conformance.writes violated commands: input 0 (key Delete): diagram.delete changed doc.hasClipboard, which it does not declare",
      "command-writes:diagram.delete violated diagram.delete: input 0 (key Delete): diagram.delete changed doc.hasClipboard, which it does not declare",
    ]);
    const why = `diagram.delete refused it ("Nothing selected"), and doc.hasClipboard changed, which neither diagram.delete's writes nor the model's refusal writes declare`;
    expect(deleted({ ran: false, refusal: "Nothing selected" })).toEqual([
      `conformance.writes violated commands: input 0 (key Delete): ${why}`,
      `command-writes:diagram.delete violated diagram.delete: input 0 (key Delete): ${why}`,
    ]);
    expect(deleted({ ran: false })).toHaveLength(2);
  });

  it("gives nothing where the model lists the term as a refusal's write", () => {
    expect(deleted({ ran: false, refusal: "Nothing selected" }, [S.hasClipboard])).toEqual([]);
    // the list answers for a refused input only
    expect(deleted({}, [S.hasClipboard])).toHaveLength(2);
  });
});

const pos = state("r22.pos", enumOf("R22Pos", "idle", "a", "b"));
function threeStates() {
  const doc = { pos: "idle" };
  const Go = tool({ id: "go", name: "Go", writes: [pos], run: () => {} });
  const def = machine("m3", "idle", [
    row("idle", "press", "a"),
    row("a", "move", "b"),
    row("b", "release", "idle", { command: "go" }),
  ]);
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [], (ux) => {
      ux.state(pos, () => doc.pos);
      ux.toolbar().tool(Go);
      surface = ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
    })
  );
  app.pointer(surface, "press", {});
  const base = app.trace[0];
  const ev = (on: string, from: string, at: number, to: string): TraceEvent => ({
    ...base,
    input  : `pointer ${on} ${surface}`,
    takenBy: "machine m3",
    command: at === 2 ? "go" : undefined,
    ran    : at === 2,
    step   : { ...(base.step as MachineStep), from, on, row: at, to },
    before : base.before,
    after  : base.before,
  });
  return { app: app as App<unknown>, ev };
}
const violatedMachines = (app: App<unknown>, t: readonly TraceEvent[]) =>
  check(app.model, rulesFor(app.model, "test", []), { trace: t })
    .filter((f) => f.rule === "conformance.machines" || f.rule.startsWith("exclusive"))
    .filter((f) => f.status === "violated")
    .map(line);

describe("review22 2: a missed step, then an honest gesture", () => {
  it("reports the one break, where it is, in what the trace shows", () => {
    const { app, ev } = threeStates();
    const t = [
      ev("press", "idle", 0, "a"),
      ev("release", "b", 2, "idle"),
      ev("press", "idle", 0, "a"),
      ev("move", "a", 1, "b"),
      ev("release", "b", 2, "idle"),
      ev("press", "idle", 0, "a"),
    ];
    expect(violatedMachines(app, t)).toEqual([
      "conformance.machines violated machines: input 1 (pointer release ed/surface:view): this step of m3 starts in b, and the step before it for that copy (input 0) ended in a",
    ]);
  });

  it("names the declared start where the trace begins mid-gesture", () => {
    const { app, ev } = threeStates();
    const t = [ev("move", "a", 1, "b"), ev("release", "b", 2, "idle"), ev("press", "idle", 0, "a")];
    expect(violatedMachines(app, t)).toEqual([
      "conformance.machines violated machines: input 0 (pointer move ed/surface:view): this step of m3 starts in a, and m3 starts in idle, with no step of that copy before it in the trace",
    ]);
  });
});

const last = state("r22.last", enumOf("R22Last", "none", "locked"), { none: "none" });
const hasRefusal = state("r22.hasRefusal", bool);
const calm = state("r22.calm", bool);
describe("review22 3: except a term another is derived from", () => {
  it("leaves out the derived term with the excepted one", () => {
    const doc = { last: "none" };
    const Lock = tool({
      id      : "lock",
      name    : "Lock",
      writes  : [],
      requires: eq(last, "locked"),
      run     : () => {},
    });
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(last, () => doc.last);
        ux.state(calm, () => false);
        ux.toolbar().tool(Lock);
      })
    );
    app.derive(hasRefusal, not(eq(last, "none")));
    app.click("ed/cmd:lock");
    const e = app.trace.at(-1)!;
    const after: TraceState = {
      ...e.after,
      values: new Map([...e.after.values, [last, "locked"], [hasRefusal, true]]),
    };
    const event: TraceEvent = { ...e, ran: false, refusal: "locked", after };
    const rule: Rule = {
      kind : "trace",
      id   : "r22.quiet-but-last",
      why  : "test",
      at   : { ran: false },
      keeps: { all: true, except: [last] },
    };
    const u = app as App<unknown>;
    const run = (r: Rule) =>
      check(u.model, { ...rulesFor(u.model, "test", []), rules: [r] }, { trace: [event] })
        .filter((f) => f.rule === r.id)
        .map((f) => `${f.status}: ${f.message}`);
    expect(run(rule)).toEqual(["observed: held at each of 1 matching input(s)"]);

    // the rule's except survives the schema form
    u.model.guarantees.push(rule);
    const json = JSON.parse(JSON.stringify(schemaToJSON(u.model))) as SchemaJSON;
    const read = schemaFromJSON(json, code);
    const g = read.model.guarantees.find((r) => r.id === rule.id);
    expect(g?.kind === "trace" && "all" in g.keeps! && g.keeps.except).toEqual([
      read.model.terms.get("r22.last"),
    ]);
    u.model.guarantees.pop();

    // a term object from another model with the same path is a model problem
    const other = state("r22.last", enumOf("R22Last", "none", "locked"), { none: "none" });
    const problems = check(
      u.model,
      {
        ...rulesFor(u.model, "test", []),
        rules: [{ ...rule, keeps: { all: true, except: [other] } }],
      },
      { trace: [event] }
    )
      .filter((f) => f.rule === "well-formed" && f.status === "violated")
      .map((f) => f.message);
    // two objects at one path withdraw every result, the left-out term among them
    expect(problems.join(" ")).toContain("two different terms share the path r22.last");
  });
});
