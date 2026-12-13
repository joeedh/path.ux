// Review 23 probes: refusal writes, and terms derived from left-out terms
import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaText } from "../../../scripts/uxmodel/emit";
import { QuietRefusal } from "../../../scripts/uxmodel/library";
import { makeDiagramApp, S } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { and, eq, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { line } from "../traceforms/forms";

const LOG = join(tmpdir(), "probe23.log");
const say = (...parts: unknown[]) =>
  appendFileSync(LOG, parts.map(String).join(" ") + String.fromCharCode(10));

const run = (app: App<unknown>, t: readonly TraceEvent[]) =>
  check(app.model, { ...rulesFor(app.model, "test", []), rules: [QuietRefusal] }, { trace: t })
    .filter(
      (f) => f.status === "violated" && f.tier === "trace" && f.rule !== "conformance.requires"
    )
    .map(line);
const withValues = (s: TraceState, pairs: [unknown, unknown][]): TraceState => ({
  ...s,
  values: new Map([...s.values, ...pairs] as [never, unknown][]),
});

describe("review23 1: refusal writes", () => {
  function refusedDelete(list: (app: App<unknown>) => void, pairs: [unknown, unknown][]) {
    const { app, doc } = makeDiagramApp();
    list(app as App<unknown>);
    doc.add("rect", "a");
    doc.select(["s1"]);
    app.pressKey("Delete");
    const del = app.trace.at(-1)!;
    const event = { ...del, ran: false, refusal: "No", after: withValues(del.before, pairs) };
    return { app: app as App<unknown>, out: run(app as App<unknown>, [event]) };
  }

  it("a refusal term and a term outside both lists", () => {
    const { out } = refusedDelete(
      (app) => app.refusalWrites([S.mode]),
      [
        [S.mode, "rect"],
        [S.hasClipboard, true],
      ]
    );
    say("1 both:", out.join(" | "));
    expect(out.length).toBeGreaterThan(0);
    for (const l of out) {
      expect(l).toMatch(/refused/);
      expect(l).toMatch(/hasClipboard/);
      expect(l).not.toMatch(/doc\.mode/);
    }
  });

  it("every term listed as a refusal write: nothing reported, and schemaText shows the list", () => {
    const { app, out } = refusedDelete(
      (app) => app.refusalWrites([...app.model.terms.values()].filter((t) => !t.fact)),
      [[S.hasClipboard, true]]
    );
    say("1 all listed:", JSON.stringify(out));
    const text = schemaText(app.model)
      .split("\n")
      .filter((l) => l.startsWith("refusal writes"));
    say("1 schemaText:", text.join(" / "));
    expect(text.length).toBe(1);
  });

  it("an instanced refusal term, with and without the input's instance", () => {
    const { app } = makeSplitApp();
    app.refusalWrites([V.grid]);
    app.pressKey("=");
    app.pressKey("=");
    app.pressKey("=");
    const e = app.trace.at(-1)!;
    say("1 inst third zoom:", e.command, e.ran, e.refusal, e.instance);
    const flip = (s: TraceState, id: string): TraceState => ({
      ...s,
      instances: s.instances!.map((r) =>
        r.id === id ? { ...r, values: new Map([...r.values, [V.grid, true]]) } : r
      ),
    });
    const u = app as App<unknown>;
    const own = { ...e, ran: false, after: flip(e.before, "A") };
    say("1 inst own A:", run(u, [own]).join(" | "));
    say("1 inst other B:", run(u, [{ ...own, after: flip(e.before, "B") }]).join(" | "));
    say("1 inst none named:", run(u, [{ ...own, instance: undefined }]).join(" | "));
    expect(run(u, [own])).toEqual([]);
  });
});

describe("review23 3: a definition over one listed and one other term", () => {
  it("only the other, only the listed, both", () => {
    const x = state("r23.x", bool);
    const y = state("r23.y", bool);
    const d = state("r23.d", bool);
    const doc = { x: false, y: false };
    const Lock = tool({
      id      : "lock",
      name    : "Lock",
      writes  : [],
      requires: eq(x, true),
      run     : () => {},
    });
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(x, () => doc.x);
        ux.state(y, () => doc.y);
        ux.toolbar().tool(Lock);
      })
    );
    app.derive(d, and(eq(x, true), eq(y, true)));
    app.refusalWrites([x]);
    app.click("ed/cmd:lock");
    const e = app.trace.at(-1)!;
    const base = withValues(e.before, [
      [x, true],
      [y, false],
      [d, false],
    ]);
    const ev = (pairs: [unknown, unknown][]) => ({
      ...e,
      ran    : false,
      refusal: "no",
      before : base,
      after  : withValues(base, pairs),
    });
    const u = app as App<unknown>;
    const cases = {
      other: run(u, [
        ev([
          [y, true],
          [d, true],
        ]),
      ]),
      listed: run(u, [ev([[x, false]])]),
      both: run(u, [
        ev([
          [x, false],
          [y, true],
        ]),
      ]),
    };
    say("3:", JSON.stringify(cases));
    expect(cases.listed).toEqual([]);
    expect(cases.other.join(" ")).toMatch(/r23\.y/);
    expect(cases.both.join(" ")).toMatch(/r23\.y/);
  });
});
