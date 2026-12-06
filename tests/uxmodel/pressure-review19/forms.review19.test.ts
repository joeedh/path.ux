// Review 19 probes: the new trace forms, from the honest and the dishonest side
import { describe, expect, it } from "vitest";

import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { outcomeUnread, toolStillRunning } from "../../../scripts/uxmodel/trace_forms";
import { findings, jsonProblems, newlyViolated } from "../traceforms/forms";

function base() {
  const { app, doc } = makeDiagramApp();
  doc.add("rect", "a");
  doc.select(["s1"]);
  app.pressKey("R");
  app.pressKey("Escape");
  return { app: app as App<unknown>, trace: [...app.trace] };
}

/** A Delete the model says keymap canvas takes, recorded as doing nothing at all. */
function deadDelete(input: string, takenBy: string) {
  const { app, trace } = base();
  const last = trace.at(-1)!.after;
  const dead: TraceEvent = {
    input,
    scope: "canvas",
    takenBy,
    ran     : false,
    before  : last,
    after   : last,
    notified: [],
  };
  const plain = findings(app, trace);
  const found = findings(app, [...trace, dead]);
  return { plain, found, bad: newlyViolated(plain, found), app, all: [...trace, dead] };
}

const keysViolated = (bad: readonly string[]) =>
  bad.some((l) => l.startsWith("conformance.keys violated"));

describe("review19: a dead key, spelled several ways", () => {
  it("honest: taken by nothing is a violation of the keys", () => {
    expect(keysViolated(deadDelete("key Delete", "nothing").bad)).toBe(true);
  });

  it("unknown taker: unverified, and the doubt says what was expected and that nothing ran", () => {
    // decided: unknown is written where something the model does not describe may have taken it
    const { bad, found } = deadDelete("key Delete", "unknown the recorder lost it");
    expect(bad).toEqual([]);
    const keys = found.filter((f) => f.rule === "conformance.keys" && f.status === "unverified");
    expect(keys.map((f) => f.message).join(" ")).toMatch(
      /keymap canvas takes it, which runs diagram\.delete, and no command ran/
    );
    expect(found.find((f) => f.rule === "conformance.takers")?.status).toBe("unverified");
  });

  it("other keydown: a problem of the trace, one error in JSON", () => {
    const { bad, found, all, app } = deadDelete("other keydown Delete", "nothing");
    expect(bad).toEqual([]);
    expect(found.filter((f) => f.rule === "well-formed").map((f) => f.status)).toEqual([
      "unverified",
    ]);
    expect(jsonProblems(app.model, JSON.parse(JSON.stringify(traceToJSON(all))))).toHaveLength(1);
  });

  it("taken by keymap canvas with no command: the trace shows a dead binding", () => {
    expect(keysViolated(deadDelete("key Delete", "keymap canvas").bad)).toBe(true);
  });

  it("taken by raw code where the model says a keymap takes it: a violation of the order", () => {
    expect(keysViolated(deadDelete("key Delete", "raw window listener").bad)).toBe(true);
  });
});

describe("review19: a waived finding the evidence withdraws", () => {
  it("leaves its waiver used, with no stale-waiver violation", () => {
    const r = deadDelete("key Delete", "nothing");
    const stale = r.found.filter(
      (f) => f.status === "violated" && f.message.startsWith("a waiver names this subject")
    );
    expect(stale).toEqual([]);
    expect(
      r.plain.find((f) => f.subject === "diagram.place_shape" && f.status === "waived")
    ).toBeDefined();
  });
});

describe("review19: a taker that names nothing in the model", () => {
  function honestDelete(takenBy: (was: string) => string) {
    const { app } = base();
    app.pressKey("Delete");
    const all = [...app.trace];
    const last = all.at(-1)!;
    const changed = [...all.slice(0, -1), { ...last, takenBy: takenBy(last.takenBy) }];
    const json = JSON.parse(JSON.stringify(traceToJSON(changed)));
    const found = findings(app, changed);
    return {
      problems: jsonProblems(app.model, json),
      bad     : newlyViolated(findings(app, all), found),
      formed  : found.filter((f) => f.rule === "well-formed").map((f) => f.status),
    };
  }

  it("a trailing space in the keymap's name is one problem of the trace", () => {
    const r = honestDelete((was) => `${was} `);
    expect(r.problems).toHaveLength(1);
    expect(r.bad).toEqual([]);
    expect(r.formed).toEqual(["unverified"]);
  });

  it("a keymap the model does not declare is one problem of the trace", () => {
    const r = honestDelete(() => "keymap ghost");
    expect(r.problems).toHaveLength(1);
    expect(r.bad).toEqual([]);
    expect(r.formed).toEqual(["unverified"]);
  });
});

describe("review19: another input's tool in waitingOn, on an input that names no command", () => {
  it("is not read as this input's own running tool", () => {
    const { trace } = base();
    const last = trace.at(-1)!;
    const event: TraceEvent = {
      ...last,
      command  : undefined,
      ran      : false,
      settled  : false,
      waitingOn: [{ kind: "tool", command: "diagram.delete" }],
    };
    expect(toolStillRunning(event)).toBeUndefined();
    expect(outcomeUnread(event)).toBeUndefined();
  });
});
