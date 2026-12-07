// A trace may say it does not know what took an input: `takenBy: "unknown <reason>"`
import { describe, expect, it } from "vitest";

import { count } from "../../../scripts/uxmodel/check";
import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { makeDiagramApp, S } from "../../../scripts/uxmodel/mockapps/diagram";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { findings, jsonProblems, newlyViolated, roundTrip } from "./forms";

/** The diagram app after a few keys, and one more input built from its last state. */
function recorded(extra: (last: TraceEvent) => TraceEvent) {
  const { app, doc } = makeDiagramApp();
  doc.add("rect", "a");
  doc.select(["s1"]);
  app.pressKey("R");
  app.pressKey("Escape");
  const unknown = app as App<unknown>;
  const trace = [...app.trace, extra(app.trace.at(-1)!)];
  return {
    app: unknown,
    trace,
    plain: findings(unknown, app.trace),
    found: findings(unknown, trace),
  };
}

/** A key the trace records with its taker spelled `takenBy`, which changed nothing. */
const quietKey =
  (chord: string, takenBy: string) =>
  (last: TraceEvent): TraceEvent => ({
    input: `key ${chord}`,
    scope: "canvas",
    takenBy,
    ran     : false,
    before  : last.after,
    after   : last.after,
    notified: [],
  });

describe("an input whose taker the trace does not know", () => {
  it("leaves the key order unverified with the reason, and withdraws nothing", () => {
    const why = "a handler saw the key and did not prevent it";
    const { plain, found } = recorded(quietKey("ctrl+Q", `unknown ${why}`));
    expect(newlyViolated(plain, found)).toEqual([]);
    const keys = found.filter((f) => f.rule === "conformance.keys");
    expect(keys.find((f) => f.status === "unverified")?.message).toContain(why);
    expect(count(found, "proved")).toBe(count(plain, "proved"));
  });

  it("is still held to the command it names", () => {
    // an unknown taker that ran Delete, which set the clipboard flag it does not declare
    const { plain, found } = recorded((last) => ({
      input   : "key Delete",
      scope   : "canvas",
      takenBy : "unknown a library modal had the key",
      command : "diagram.delete",
      ran     : true,
      before  : last.after,
      after   : { ...last.after, values: new Map([...last.after.values, [S.hasClipboard, true]]) },
      notified: [],
    }));
    expect(newlyViolated(plain, found).some((l) => l.startsWith("conformance.writes"))).toBe(true);
  });

  it("names a spelling the language does not have as a problem of the trace", () => {
    const { plain, found } = recorded(quietKey("ctrl+Q", "button"));
    expect(newlyViolated(plain, found)).toEqual([]);
    expect(found.filter((f) => f.rule === "well-formed").map((f) => [f.status, f.tier])).toEqual([
      ["unverified", "trace"],
    ]);
    expect(count(found, "proved")).toBe(count(plain, "proved"));
  });

  it("is read back from JSON, and a malformed spelling is refused with one error", () => {
    const { app, trace } = recorded(quietKey("ctrl+Q", "unknown a menu had it"));
    expect(roundTrip(app.model, trace).at(-1)?.takenBy).toBe("unknown a menu had it");
    const json = traceToJSON(trace);
    const spelled = (takenBy: string) => ({
      ...json,
      events: json.events.map((e, i) => (i === json.events.length - 1 ? { ...e, takenBy } : e)),
    });
    for (const bad of [
      "unknown",
      "unknown ",
      "button",
      "keymap",
      "keymap canvas ",
      "keymap ghost",
    ]) {
      const problems = jsonProblems(app.model, spelled(bad));
      expect(problems, bad).toHaveLength(1);
      expect(problems[0], bad).toMatch(/takenBy/);
    }
  });
});

describe("a taker that names what the model does not have", () => {
  it("is one problem of the trace, and the key is compared with nothing", () => {
    for (const takenBy of ["keymap canvas ", "keymap ghost", "machine ghost", "field ghost/x"]) {
      const { plain, found } = recorded(quietKey("Delete", takenBy));
      expect(newlyViolated(plain, found), takenBy).toEqual([]);
      expect(
        found.filter((f) => f.rule === "well-formed").map((f) => f.status),
        takenBy
      ).toEqual(["unverified"]);
    }
  });
});

describe("a key a keymap took, as the trace says", () => {
  it("runs that keymap's binding, or the trace shows a dead binding", () => {
    const { plain, found } = recorded(quietKey("Delete", "keymap canvas"));
    expect(newlyViolated(plain, found).filter((l) => l.startsWith("conformance.keys"))).toEqual([
      "conformance.keys violated key dispatch: input 2 (key Delete): keymap canvas took it, whose binding runs diagram.delete, and the trace names no command",
    ]);
  });

  it("is still unverified when the trace does not know the taker, and says what was expected", () => {
    const { plain, found } = recorded(quietKey("Delete", "unknown a library menu may have had it"));
    expect(newlyViolated(plain, found)).toEqual([]);
    expect(found.find((f) => f.rule === "conformance.keys")?.message).toContain(
      "the model says keymap canvas takes it, which runs diagram.delete, and no command ran; the trace does not say what took it: a library menu may have had it"
    );
    expect(found.find((f) => f.rule === "conformance.takers")?.message).toBe(
      "1 of 3 input(s) do not say what took them, the first input 2 (key Delete), so what reads the taker was not checked there"
    );
  });
});

describe("a key whose chord is a modifier alone", () => {
  it("compares no dispatch, whoever the trace says took it", () => {
    for (const takenBy of ["nothing", "raw window keydown listener", "keymap canvas"]) {
      const { plain, found } = recorded(quietKey("ctrl+Control", takenBy));
      expect(newlyViolated(plain, found), takenBy).toEqual([]);
      expect(
        found.find((f) => f.rule === "conformance.keys" && f.status === "unverified")?.message,
        takenBy
      ).toMatch(/a modifier alone/);
    }
  });

  it("is still a key: a change across it that nothing declared took is a fault", () => {
    const { plain, found } = recorded((last) => ({
      ...quietKey("shift+Shift", "nothing")(last),
      after: { ...last.after, values: new Map([...last.after.values, [S.hasClipboard, true]]) },
    }));
    expect(newlyViolated(plain, found).some((l) => l.includes("declared-change"))).toBe(true);
  });
});

describe("an unknown taker named in a sentence", () => {
  it("reads as a taker the trace does not name, and is a doubt during another's gesture", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect", "a");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 5 });
    app.pressKey("Delete");
    app.pointer(canvas.view, "release", {});
    const why = "which canvas took it is not known";
    const trace = app.trace.map((e, i) =>
      i === 2
        ? {
            ...e,
            takenBy: `unknown ${why}`,
            after  : { ...e.after, values: new Map([...e.after.values, [S.hasClipboard, true]]) },
          }
        : e
    );
    const found = findings(app as App<unknown>, trace);
    expect(
      found.some((f) => f.message.includes(`${why} did`) || f.message.includes(`${why} took`))
    ).toBe(false);
    const gesture = found.filter((f) => f.rule === "exclusive-gesture:canvas.pick");
    expect(gesture.map((f) => [f.status, f.message])).toEqual([
      [
        "unverified",
        `input 2 (key Delete): a taker the trace does not name (${why}) took it, and the last step of canvas.pick before it (input 1) ended in dragging; doc.hasClipboard changed; whether canvas.pick itself took it is not known`,
      ],
      // the edit changes the state after input 2 only, so the next input's record goes back
      [
        "unverified",
        "input 3 (pointer release canvas/surface:view): doc.hasClipboard changed after input 2 (key Delete) and before this input, and the last step of canvas.pick before it (input 1) ended in dragging; the trace does not say what made the change",
      ],
    ]);
  });

  it("is decided as before where no row of the gesture runs the command it ran", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect", "a");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 5 });
    app.pressKey("Delete");
    const trace = app.trace.map((e, i) =>
      i === 2 ? { ...e, takenBy: "unknown a listener", command: "diagram.delete", ran: true } : e
    );
    const gesture = findings(app as App<unknown>, trace).filter(
      (f) => f.rule === "exclusive-gesture:canvas.pick"
    );
    expect(gesture.map((f) => f.status)).toEqual(["violated"]);
  });
});
