import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { Model, scope, type KeyBinding, type Rule } from "../../scripts/uxmodel/model";
import { eq, state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { bool } from "../../scripts/uxmodel/types";

// F7: a binding that takes its key and runs nothing. Every static rule reads it exactly as a
// binding that runs code of its own; only the trace check knows that it ran nothing

const RULES: Rule[] = [
  { kind: "no-dead-bindings", id: "dead", why: "A key must be usable." },
  { kind: "no-borrowed-keys", id: "borrowed", why: "A key acts where it is pressed." },
  {
    kind    : "route",
    id      : "keyed",
    why     : "Each command has a key.",
    commands: { all: true },
    anyOf   : ["hotkey"],
  },
  {
    kind    : "route",
    id      : "visible",
    why     : "Each command can be found by looking.",
    commands: { all: true },
    anyOf   : ["menu", "button"],
  },
];

const flag = state("probe.flag", bool);

/**
 * Editors a and b. X runs probe.run from a; Z runs probe.other from b, which a borrows; Q is a's
 * own handler key. The screen keymap binds Y while the flag holds, then each of `extra`.
 */
function make(extra: readonly KeyBinding[]) {
  const model = new Model();
  model.addScope(scope("a", "A"));
  model.addScope(scope("b", "B"));
  model.addTerm(flag);
  model.addCommand({ id: "probe.run", name: "Run", opaque: false, reads: [] });
  model.addCommand({ id: "probe.other", name: "Other", opaque: false, reads: [] });
  model.addKeymap({ id: "a", bindings: [{ chord: "X", command: "probe.run" }] });
  model.addKeymap({ id: "b", bindings: [{ chord: "Z", command: "probe.other" }] });
  model.addKeymap({ id: "a.own", bindings: [{ chord: "Q" }] });
  model.addKeymap({
    id      : "screen",
    bindings: [{ chord: "Y", command: "probe.run", when: eq(flag, true) }, ...extra],
  });
  model.setChain({ scope: "a", keymaps: ["a"], handler: "a.own" });
  model.setChain({ scope: "b", keymaps: ["b"] });
  model.keyFallbacks = { screenKeymap: "screen", otherEditors: true };
  model.addRoute({ command: "probe.run", via: "hotkey", scope: "a", chord: "X", keymap: "a" });
  model.addRoute({ command: "probe.other", via: "hotkey", scope: "b", chord: "Z", keymap: "b" });
  return model;
}

/** Each result's rule, subject and status, which an inert binding and a callback share. */
const verdicts = (findings: readonly Finding[]) =>
  findings.map((f) => `${f.status} | ${f.rule} | ${f.subject}`).sort();

const inert = (chord: string): KeyBinding => ({ chord, inert: true });
const callback = (chord: string): KeyBinding => ({ chord });

describe("an inert binding", () => {
  it("reads as running nothing, and survives the JSON form", () => {
    const model = make([inert("X")]);
    expect(schemaText(model)).toContain("  X -> nothing");
    const back = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), {
      protocols: [],
      terms    : [],
    }).model;
    expect(back.keymaps.get("screen")?.bindings[1]).toEqual({ chord: "X", inert: true });
  });

  it("gives every key rule the results a callback binding in its place gives", () => {
    for (const chords of [["X"], ["Z"], ["Q"], ["Y"], ["X", "Z", "Q", "W"]]) {
      const run = (b: (chord: string) => KeyBinding) =>
        verdicts(check(make(chords.map(b)), { name: "probe", rules: RULES }));
      expect(run(inert), chords.join()).toEqual(run(callback));
    }
  });

  it("borrowed: an inert Z hides b's Z from a as a callback Z does (p6)", () => {
    const borrowed = (extra: KeyBinding[]) =>
      check(make(extra), { name: "probe", rules: RULES })
        .filter((f) => f.rule === "borrowed" && f.subject.startsWith("a"))
        .map((f) => f.status);
    expect(borrowed([inert("Z")])).toEqual(["proved"]);
    expect(borrowed([callback("Z")])).toEqual(["proved"]);
    expect(borrowed([])).toEqual(["violated"]);
  });

  it("first in the diagram canvas's chain, makes Select All disagree as a callback does (p2)", () => {
    const run = (guard: KeyBinding) => {
      const { app } = makeDiagramApp();
      const model = app.model;
      model.addKeymap({ id: "canvas.guard", bindings: [guard] });
      const chain = model.chains.get("canvas")!;
      model.chains.set("canvas", { ...chain, keymaps: ["canvas.guard", ...chain.keymaps] });
      return check(model, rulesFor(model, "desktop", houseRules)).filter((f) =>
        /select-all-key|dead-bindings/.test(f.rule)
      );
    };
    const withInert = run(inert("ctrl+A"));
    expect(verdicts(withInert)).toEqual(verdicts(run(callback("ctrl+A"))));
    expect(withInert.find((f) => f.rule === "house.select-all-key")?.status).toBe("violated");
    expect(
      withInert.some((f) => f.rule === "house.no-dead-bindings" && f.subject === "canvas: ctrl+A")
    ).toBe(true);
  });

  it("naming a command as well is a problem of the model (p2)", () => {
    const model = make([{ chord: "W", command: "probe.run", inert: true }]);
    expect(model.problems).toEqual([
      "the binding W in keymap screen is inert and names the command probe.run",
    ]);
  });

  describe("in a trace (p4)", () => {
    const side = (value?: boolean) => ({
      values : new Map(value === undefined ? [] : [[flag, value]]),
      enabled: new Map<string, boolean>(),
    });
    const event = (input: string, value?: boolean, command?: string): TraceEvent => ({
      input,
      scope  : "a",
      takenBy: "keymap screen",
      ran    : command !== undefined,
      ...(command === undefined ? {} : { command }),
      before  : side(value),
      after   : side(value),
      notified: [],
    });
    const keys = (trace: TraceEvent[]) =>
      check(make([inert("W"), inert("Y")]), { name: "probe", rules: [] }, { trace }).filter(
        (f) => f.rule === "conformance.keys"
      );

    it("a key only inert bindings took, with nothing run, is checked and agrees", () => {
      expect(keys([event("key W", false), event("key W", false)]).map((f) => f.status)).toEqual([
        "observed",
      ]);
    });

    it("the inert binding behind a conditional one takes the key when the condition fails", () => {
      expect(keys([event("key Y", false)]).map((f) => f.status)).toEqual(["observed"]);
      expect(keys([event("key Y", true, "probe.run")]).map((f) => f.status)).toEqual(["observed"]);
    });

    it("a command run from a key an inert binding took is a fault", () => {
      expect(keys([event("key Y", false, "probe.run")]).map((f) => f.message)).toEqual([
        "input 0 (key Y): keymap screen took it with an inert binding, which runs nothing, and the trace names probe.run",
      ]);
    });
  });
});
