// A trace may record something the language has no input for: `input: "other <event> <detail>"`
import { describe, expect, it } from "vitest";

import { traceToJSON } from "../../../scripts/uxmodel/json_trace";
import { QuietRefusal } from "../../../scripts/uxmodel/library";
import { makeDiagramApp, S } from "../../../scripts/uxmodel/mockapps/diagram";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { findings, jsonProblems, newlyViolated, roundTrip } from "./forms";

const noClipboard: Rule = {
  kind : "invariant",
  id   : "no-clipboard",
  why  : "probe",
  holds: eq(S.hasClipboard, false),
};
const RULES = [QuietRefusal, noClipboard];

/** The diagram app after two keys, and one more input built from its last state. */
function recorded(extra: (last: TraceState) => TraceEvent) {
  const { app, doc } = makeDiagramApp();
  doc.add("rect", "a");
  doc.select(["s1"]);
  app.pressKey("R");
  app.pressKey("Escape");
  const unknown = app as App<unknown>;
  const trace = [...app.trace, extra(app.trace.at(-1)!.after)];
  return {
    app: unknown,
    trace,
    plain: findings(unknown, app.trace, RULES),
    found: findings(unknown, trace, RULES),
  };
}

const withClipboard = (state: TraceState): TraceState => ({
  ...state,
  values: new Map([...state.values, [S.hasClipboard, true]]),
});

/** An input spelled `input`, taken by nothing, that sets the clipboard flag. */
const setsClipboard =
  (input: string, extra: Partial<TraceEvent> = {}) =>
  (last: TraceState): TraceEvent => ({
    input,
    takenBy : "nothing",
    ran     : false,
    before  : last,
    after   : withClipboard(last),
    notified: [],
    ...extra,
  });

describe("an input the language has no word for", () => {
  it("holds no change it makes against what the model could not declare", () => {
    const { plain, found } = recorded(setsClipboard("other keyup Space"));
    // the invariant still reads its after-state, so that one violation is expected
    expect(newlyViolated(plain, found)).toEqual([
      "no-clipboard violated doc.hasClipboard = false: after input 2 (other keyup Space): doc.hasClipboard = false does not hold",
    ]);
    const unverified = found.filter((f) => f.status === "unverified").map((f) => f.message);
    expect(
      unverified.some((m) => m.includes("other keyup Space") && m.includes("hasClipboard"))
    ).toBe(true);
    expect(found.find((f) => f.rule === QuietRefusal.id)?.status).toBe("unverified");
  });

  it("is held to the command it names, and to the answers it records", () => {
    const { plain, found } = recorded((last) => ({
      ...setsClipboard("other timer autosave")(last),
      takenBy: "unknown a timer ran it",
      command: "diagram.delete",
      ran    : true,
      after  : { ...withClipboard(last), enabled: new Map([["diagram.copy", false]]) },
    }));
    const bad = newlyViolated(plain, found);
    expect(bad.some((l) => l.startsWith("conformance.writes violated"))).toBe(true);
    expect(bad.some((l) => l.startsWith("conformance.requires violated diagram.copy"))).toBe(true);
    expect(bad.some((l) => l.startsWith("no-clipboard violated"))).toBe(true);
  });

  it("does not hide a violation of a declared command by calling a key other", () => {
    const delete_ = (input: string) => (last: TraceState) => ({
      ...setsClipboard(input)(last),
      takenBy: input.startsWith("key")
        ? "keymap canvas"
        : "unknown a listener the model does not describe",
      scope  : "canvas",
      command: "diagram.delete",
      ran    : true,
    });
    const key = recorded(delete_("key Delete"));
    const other = recorded(delete_("other keydown Delete"));
    const writes = (out: string[]) =>
      out.filter((l) => l.startsWith("conformance.writes violated"));
    expect(writes(newlyViolated(other.plain, other.found))).toHaveLength(
      writes(newlyViolated(key.plain, key.found)).length
    );
    expect(writes(newlyViolated(other.plain, other.found)).length).toBeGreaterThan(0);
  });

  it("is read back from JSON, and a malformed spelling is refused with one error", () => {
    const { app, trace } = recorded(setsClipboard("other keyup Space"));
    expect(roundTrip(app.model, trace).at(-1)?.input).toBe("other keyup Space");
    const json = traceToJSON(trace);
    const spelled = (input: string) => ({
      ...json,
      events: json.events.map((e, i) => (i === json.events.length - 1 ? { ...e, input } : e)),
    });
    for (const bad of [
      "other",
      "other ",
      "other keyup",
      "other keyup ",
      "other keydown Delete",
      "other pointerdown canvas",
      "other keypress S",
      "other keydown\tS x",
      "other  keyup Space",
      "other\tkeyup Space",
      "other keyup Space ",
    ]) {
      const problems = jsonProblems(app.model, spelled(bad));
      expect(problems, bad).toHaveLength(1);
      expect(problems[0], bad).toMatch(/\.input/);
    }
  });
});

describe("an other input that names an event the language has an input for", () => {
  it("is a problem of the trace, so a dead key respelled is not a quiet pass", () => {
    const { plain, found } = recorded(setsClipboard("other keydown Delete"));
    expect(found.filter((f) => f.rule === "well-formed").map((f) => [f.status, f.subject])).toEqual(
      [["unverified", "input 2 (other keydown Delete)"]]
    );
    // the invariant still reads its after-state
    expect(newlyViolated(plain, found).map((l) => l.split(" ")[0])).toEqual(["no-clipboard"]);
  });
});
