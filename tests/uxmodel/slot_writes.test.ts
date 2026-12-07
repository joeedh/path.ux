import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { schemaProblems } from "../../scripts/uxmodel/json_check";
import { slotRestored } from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { tool, type App } from "../../scripts/uxmodel/mockhost/host";
import { eq, not, state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { evalTraceRule, eventPatternText, type TraceRule } from "../../scripts/uxmodel/trace_rules";
import { enumOf, num } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, statusOf } from "./probe";
import { code } from "./traceforms/forms";

// An event pattern's `writes`, and the mark of `slotRestored` that a write outside the mode clears

const mode = state("sw.mode", enumOf("SWMode", "paint", "shape"));
const brush = state("sw.brush", num);
const other = state("sw.other", num);

interface Doc {
  mode: string;
  brush: number;
  other: number;
}

/**
 * Paint keeps a brush the other mode never shows, as the paint app does. A forgetful app resets it
 * on entering paint. Entering a mode declares the brush among its writes.
 */
function brushApp(forgets = false) {
  const doc: Doc = { mode: "paint", brush: 1, other: 0 };
  const enter = (to: string) =>
    tool({
      id    : `sw.enter-${to}`,
      name  : to,
      writes: [mode, brush],
      run: (ctx: Doc) => {
        ctx.mode = to;
        if (forgets && to === "paint") {
          ctx.brush = 1;
        }
      },
    });
  const add = tool({
    id    : "sw.add-brush",
    name  : "Add",
    writes: [brush],
    run   : (ctx: Doc) => void ctx.brush++,
  });
  const bump = tool({
    id    : "sw.bump",
    name  : "Bump",
    writes: [other],
    run   : (ctx: Doc) => void ctx.other++,
  });
  const refused = tool({
    id    : "sw.refused-brush",
    name  : "Refused",
    writes: [brush],
    canRun: () => ({ reason: "No." }),
    run   : (ctx: Doc) => void ctx.brush++,
  });
  // one handler declares the brush, one another term, and one declares nothing
  const Gesture = machine(
    "sw.gesture",
    "idle",
    [
      row("idle", "press", "idle", { does: "setBrush" }),
      row("idle", "release", "idle", { does: "bump" }),
      row("idle", "move", "idle", { does: "mystery" }),
    ],
    undefined,
    { setBrush: [brush], bump: [other] }
  );
  const ids = { brush: "", view: "" };
  const app = appOf(
    doc,
    new Probe<Doc>("a", [], (ux) => {
      ux.state(mode, () => doc.mode)
        .state(brush, () => doc.brush)
        .state(other, () => doc.other);
      ux.toolbar().tool(enter("paint")).tool(enter("shape")).tool(add).tool(bump).tool(refused);
      ids.view = ux.surface("view", {
        facts   : () => new Map(),
        machines: [
          [
            Gesture,
            {
              setBrush: () => void (doc.brush = 5),
              bump    : () => void doc.other++,
              mystery : () => {},
            },
          ],
        ],
      });
      ids.brush = ux.bound("brush", brush, (value) => void (doc.brush = value as number));
    })
  );
  return { app, ids };
}

/** A rule that keeps `sw.mode` at the inputs that declare they write the brush. */
const onBrushWrites: TraceRule = {
  kind : "trace",
  id   : "sw.on-brush-writes",
  why  : "test",
  at   : { writes: [brush] },
  keeps: { terms: [mode] },
};

const matching = (app: App<Doc>, trace: readonly TraceEvent[] = app.trace) => {
  const { checked, unmatched } = evalTraceRule(app.model, onBrushWrites, trace);
  return { checked, unmatched };
};

/** The last input of a trace, as if a taker the trace does not name had taken it. */
function untold(trace: readonly TraceEvent[]): TraceEvent[] {
  const last = trace[trace.length - 1];
  return [
    ...trace.slice(0, -1),
    { ...last, takenBy: "unknown no record", command: undefined, ran: true },
  ];
}

describe("an event pattern's writes", () => {
  it("matches an input whose command declares it writes one of the terms", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.add-brush");
    expect(matching(app)).toEqual({ checked: 1, unmatched: 0 });
  });

  it("matches an input a bound control took, by what the control writes", () => {
    const { app, ids } = brushApp();
    app.edit(ids.brush, 7);
    expect(app.trace[0].command).toBeUndefined();
    expect(matching(app)).toEqual({ checked: 1, unmatched: 0 });
  });

  it("does not match an input whose declared writes leave the terms out", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.bump");
    expect(matching(app)).toEqual({ checked: 0, unmatched: 0 });
  });

  it("matches unknowably an input an unknown taker took with no command", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.bump");
    expect(matching(app, untold(app.trace))).toEqual({ checked: 0, unmatched: 1 });
  });

  it("matches a command that refused the input, since it may write the term", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.refused-brush");
    expect(app.trace[0]).toMatchObject({ command: "sw.refused-brush", ran: false });
    expect(matching(app)).toEqual({ checked: 1, unmatched: 0 });
  });

  it("matches a machine row whose handler declares one of the terms", () => {
    const { app, ids } = brushApp();
    app.pointer(ids.view, "press", {});
    expect(app.trace[0].command).toBeUndefined();
    expect(matching(app)).toEqual({ checked: 1, unmatched: 0 });
  });

  it("does not match a machine row whose handler declares only other terms", () => {
    const { app, ids } = brushApp();
    app.pointer(ids.view, "release", {});
    expect(matching(app)).toEqual({ checked: 0, unmatched: 0 });
  });

  it("matches unknowably a machine row whose handler declares nothing", () => {
    const { app, ids } = brushApp();
    app.pointer(ids.view, "move", {});
    expect(matching(app)).toEqual({ checked: 0, unmatched: 1 });
  });

  it("is printed, and is carried by the JSON form", () => {
    expect(eventPatternText(onBrushWrites.at)).toBe("an input that declares it writes sw.brush");
    const { app } = brushApp();
    app.model.guarantees.push(onBrushWrites);
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    expect(schemaProblems(json as never)).toEqual([]);
    const read = schemaFromJSON(json, code).model;
    const back = read.guarantees.at(-1);
    expect(back?.kind === "trace" && back.at).toEqual({ writes: [read.terms.get("sw.brush")] });
    const guarantees = json.guarantees as unknown as { at: { writes?: string[] } }[];
    guarantees.at(-1)!.at.writes = ["sw.nowhere"];
    expect(schemaProblems(json as never).join(" ")).toMatch(/at\.writes\[0\]/);
  });

  it("names its terms among the rule's, so a second object at a term's path is caught", () => {
    const { app } = brushApp();
    const twin = state("sw.brush", num);
    const rule: TraceRule = { ...onBrushWrites, at: { writes: [twin] } };
    const violated = listed(check(app.model, rulesFor(app.model, "test", [rule]), {}), "violated");
    expect(violated.join(" ")).toContain("sw.brush");
  });
});

describe("slotRestored: a declared write outside the mode clears the mark of an owned slot", () => {
  const rule = slotRestored("sw.brush-kept", mode, "paint", brush, true);
  const run = (app: App<Doc>, trace: readonly TraceEvent[] = app.trace) =>
    check(app.model, rulesFor(app.model, "test", [rule]), { trace });

  it("clears the mark at a write of the slot in the other mode", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.enter-shape");
    app.click("a/cmd:sw.add-brush");
    app.click("a/cmd:sw.enter-paint");
    const findings = run(app);
    expect(statusOf(findings, "sw.brush-kept")).toEqual(["unverified"]);
    expect(listed(findings, "unverified")[0]).toMatch(/no recorded input was compared/);
  });

  it("clears it at a bound control's write as well", () => {
    const { app, ids } = brushApp();
    app.click("a/cmd:sw.enter-shape");
    app.edit(ids.brush, 9);
    app.click("a/cmd:sw.enter-paint");
    expect(statusOf(run(app), "sw.brush-kept")).toEqual(["unverified"]);
  });

  it("keeps the mark across the leaving and entering inputs, which write the slot too", () => {
    const { app } = brushApp();
    app.click("a/cmd:sw.add-brush");
    app.click("a/cmd:sw.enter-shape");
    app.click("a/cmd:sw.bump");
    app.click("a/cmd:sw.enter-paint");
    expect(listed(run(app), "observed")).toContain(
      "sw.brush-kept: held at each of 1 matching input(s)"
    );
  });

  it("still reports a mode switch that loses the slot", () => {
    const { app } = brushApp(true);
    app.click("a/cmd:sw.add-brush");
    app.click("a/cmd:sw.enter-shape");
    app.click("a/cmd:sw.enter-paint");
    expect(listed(run(app), "violated")).toEqual([
      "sw.brush-kept: sw.brush changed since before input 1 (click a/cmd:sw.enter-shape)",
    ]);
  });

  it("leaves the mark unknown at an input whose writes are not known: never cleared, never kept", () => {
    const { app } = brushApp(true);
    app.click("a/cmd:sw.add-brush");
    app.click("a/cmd:sw.enter-shape");
    app.click("a/cmd:sw.bump");
    const trace = untold(app.trace);
    app.click("a/cmd:sw.enter-paint");
    const findings = run(app, [...trace, app.trace[app.trace.length - 1]]);
    expect(listed(findings, "violated")).toEqual([]);
    expect(statusOf(findings, "sw.brush-kept")).toEqual(["unverified"]);
  });

  it("without own has no end, and reports a slot written in another mode", () => {
    const shared = slotRestored("sw.brush-kept", mode, "paint", brush);
    expect(shared.since?.until).toBeUndefined();
    const { app } = brushApp();
    app.click("a/cmd:sw.enter-shape");
    app.click("a/cmd:sw.add-brush");
    app.click("a/cmd:sw.enter-paint");
    const findings = check(app.model, rulesFor(app.model, "test", [shared]), { trace: app.trace });
    expect(listed(findings, "violated")).toEqual([
      "sw.brush-kept: sw.brush changed since before input 0 (click a/cmd:sw.enter-shape)",
    ]);
  });

  it("is spelled with the end of the mark", () => {
    expect(rule.since?.until).toEqual({
      writes: [brush],
      before: not(eq(mode, "paint")),
      after : not(eq(mode, "paint")),
    });
  });
});
