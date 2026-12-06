import { describe, expect, it } from "vitest";
import { check, type Evidence } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { always, eq, isEmpty, not, state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import {
  bool,
  optional,
  orderedSet,
  str,
  validateValue,
  variant,
} from "../../../scripts/uxmodel/types";

const traceState = (entries: [Term, unknown][] = []): TraceState => ({
  values : new Map(entries),
  enabled: new Map(),
});
const event = (
  before: TraceState,
  after = before,
  extra: Partial<TraceEvent> = {}
): TraceEvent => ({
  input  : "click button",
  takenBy: "button",
  ran    : true,
  before,
  after,
  notified: [],
  ...extra,
});
const snapshot = (entries: [Term, unknown][]): Snapshot => ({
  values    : new Map(entries),
  commands  : new Map(),
  nodes     : new Map(),
  openScopes: [],
});
function run(model: Model, rules: Rule[], evidence: Evidence = {}) {
  return check(model, { name: "pressure", rules }, evidence);
}
function traceRule(
  extra: Partial<Extract<Rule, { kind: "trace" }>>
): Extract<Rule, { kind: "trace" }> {
  return { kind: "trace", id: "contract", why: "pressure", at: {}, ...extra };
}

describe("pressure: evidence boundaries and proof withdrawal", () => {
  it("E1 an ensures over a value that was never recorded tests nothing", () => {
    const term = state("selection", optional(str));
    const model = new Model();
    model.addTerm(term);
    const actual = run(model, [traceRule({ ensures: isEmpty(term) })], {
      trace: [event(traceState())],
    });
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("unverified");
  });

  it("E2 a term recorded only after the input is not compared", () => {
    const term = state("tool", str);
    const model = new Model();
    model.addTerm(term);
    const actual = run(model, [traceRule({ keeps: { terms: [term] } })], {
      trace: [event(traceState(), traceState([[term, "brush"]]))],
    });
    // before is absent, which is no evidence of an unset string
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("unverified");
  });

  it("E3 keeps-all over an empty trace state tests nothing", () => {
    const model = new Model();
    model.addTerm(state("document", str));
    const actual = run(model, [traceRule({ keeps: { all: true } })], {
      trace: [event(traceState())],
    });
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("unverified");
  });

  it("E4 an input with no mark is not compared, ensures included", () => {
    const x = state("x", bool);
    const rule = traceRule({
      at     : { command: "finish" },
      keeps  : { terms: [x] },
      ensures: eq(x, true),
      since  : { event: { command: "start" }, state: "before" },
    });
    const actual = run(new Model(), [rule], {
      trace: [event(traceState([[x, false]]), undefined, { command: "finish" })],
    });
    // no start input, so no mark exists
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("unverified");
  });

  it("E5 quiet-press over a trace with no press falls back to the static half", () => {
    const actual = run(new Model(), [{ kind: "quiet-press", id: "quiet", why: "pressure" }], {
      trace: [],
    });
    // no machine has a press row, so the static half proves it and the trace adds nothing
    expect(actual[0].status).toBe("proved");
    expect(actual[0].message).toBe("no press row runs a command or a handler");

    // a press row with a handler is left to a recorded press, and the trace holds none
    const model = new Model();
    model.addMachine(machine("pick", "idle", [row("idle", "press", "idle", { does: "arm" })]));
    const withHandler = run(model, [{ kind: "quiet-press", id: "quiet", why: "pressure" }], {
      trace: [],
    });
    expect(withHandler.map((f) => f.status)).toEqual(["unverified"]);
  });

  it("E6 a snapshot that breaks a definition withdraws the proof that rests on it", () => {
    const x = state("x", bool);
    const derived = state("derived", bool);
    const model = new Model();
    model.addTerm(x);
    model.addTerm(derived);
    model.definitions.push({ term: derived, is: eq(x, true) });
    model.addCommand({
      id      : "act",
      name    : "Act",
      opaque  : false,
      reads   : [],
      requires: eq(derived, true),
    });
    const rules: Rule[] = [
      {
        kind   : "enabled",
        id     : "enabled",
        why    : "pressure",
        command: "act",
        when   : eq(x, true),
        expect : true,
      },
    ];
    const actual = run(model, rules, {
      snapshot: snapshot([
        [x, true],
        [derived, false],
      ]),
    });
    expect(actual.find((f) => f.rule === "enabled")).toMatchObject({
      status: "unverified",
      given : ["definition:derived"],
    });
    expect(actual.find((f) => f.rule === "definition:derived")?.status).toBe("violated");
  });

  it("E7 an invariant broken before the first input is violated", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [], requires: eq(x, true) });
    const rules: Rule[] = [
      { kind: "invariant", id: "assumption", why: "pressure", holds: eq(x, true) },
      {
        kind   : "enabled",
        id     : "enabled",
        why    : "pressure",
        command: "act",
        when   : always,
        expect : true,
      },
    ];
    const actual = run(model, rules, {
      trace: [event(traceState([[x, false]]), traceState([[x, true]]))],
    });
    expect(actual.find((f) => f.rule === "enabled")?.status).toBe("unverified");
    expect(actual.find((f) => f.rule === "assumption")?.status).toBe("violated");
  });

  it("E8 quiet-press keeps its assumption although its subject is machines", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [] });
    model.addMachine(
      machine("pick", "idle", [
        row("idle", "press", "idle", { when: eq(x, false), command: "act" }),
      ])
    );
    const actual = run(
      model,
      [
        { kind: "invariant", id: "assumption", why: "pressure", holds: eq(x, true) },
        { kind: "quiet-press", id: "quiet", why: "pressure" },
      ],
      { snapshot: snapshot([[x, false]]) }
    );
    expect(actual.find((f) => f.rule === "assumption")?.status).toBe("violated");
    expect(actual.find((f) => f.rule === "quiet")).toMatchObject({
      status: "unverified",
      given : ["assumption"],
    });
  });

  it("E9 machines-sound keeps its assumptions when the machine id contains a colon", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [], requires: eq(x, true) });
    model.addMachine(
      machine("canvas:pick", "idle", [row("idle", "press", "idle", { command: "act" })])
    );
    const actual = run(
      model,
      [
        { kind: "invariant", id: "assumption", why: "pressure", holds: eq(x, true) },
        { kind: "machines-sound", id: "sound", why: "pressure" },
      ],
      { snapshot: snapshot([[x, false]]) }
    );
    expect(actual.find((f) => f.rule === "assumption")?.status).toBe("violated");
    expect(actual.find((f) => f.rule === "sound")).toMatchObject({
      status: "unverified",
      given : ["assumption"],
    });
  });

  it("E10 a disabled control breaks the enabled rule though its command is enabled", () => {
    const model = new Model();
    model.addScope(scope("editor", "Editor"));
    model.addCommand({ id: "act", name: "Act", opaque: true, reads: [] });
    model.addNode({ scope: "editor", key: "cmd:act", roles: [], command: "act" });
    const snap: Snapshot = {
      ...snapshot([]),
      commands  : new Map([["act", { enabled: true }]]),
      nodes: new Map([
        ["editor/cmd:act", { enabled: false, present: true, refusal: "parent disabled" }],
      ]),
      openScopes: ["editor"],
    };
    const actual = run(
      model,
      [
        {
          kind   : "enabled",
          id     : "enabled",
          why    : "pressure",
          command: "act",
          when   : always,
          expect : true,
        },
      ],
      { snapshot: snap }
    );
    expect(actual[0]).toMatchObject({
      status : "violated",
      message: "the node editor/cmd:act is not enabled: parent disabled",
    });
  });

  it("E11 a reorder of ordered state nested inside a variant is a change", () => {
    const v = state("mode", variant("Mode", { Edit: { selection: orderedSet(str) } }));
    const a = { tag: "Edit", selection: ["a", "b"] };
    const b = { tag: "Edit", selection: ["b", "a"] };
    expect(validateValue(v.type, a)).toBeUndefined();
    expect(validateValue(v.type, b)).toBeUndefined();
    const model = new Model();
    model.addTerm(v);
    const actual = run(model, [traceRule({ keeps: { terms: [v] } })], {
      trace: [
        event(traceState([[v, a]]), traceState([[v, b]]), { takenBy: "nothing", ran: false }),
      ],
    });
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("violated");
    expect(actual.find((f) => f.rule === "conformance.declared-change")?.status).toBe("violated");
  });

  it("E12 missing marks and the keeps/ensures combination remain unverified when ensures passes", () => {
    const x = state("x", bool);
    const rule = traceRule({
      keeps  : { terms: [x] },
      ensures: eq(x, true),
      since  : { event: { command: "start" }, state: "after" },
    });
    const actual = run(new Model(), [rule], { trace: [event(traceState([[x, true]]))] });
    expect(actual.find((f) => f.rule === "contract")?.status).toBe("unverified");
  });

  it("E13 ordinary invariant failure withdraws an enabled proof and contradictions are reported", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [], requires: eq(x, true) });
    const invariant: Rule = { kind: "invariant", id: "yes", why: "pressure", holds: eq(x, true) };
    const enabled: Rule = {
      kind   : "enabled",
      id     : "enabled",
      why    : "pressure",
      command: "act",
      when   : always,
      expect : true,
    };
    expect(
      run(model, [invariant, enabled], { snapshot: snapshot([[x, false]]) }).find(
        (f) => f.rule === "enabled"
      )?.status
    ).toBe("unverified");
    const contradictory: Rule = {
      kind : "invariant",
      id   : "no",
      why  : "pressure",
      holds: not(eq(x, true)),
    };
    const actual = run(model, [invariant, contradictory, enabled]);
    expect(actual.filter((f) => f.status === "violated").map((f) => f.rule)).toEqual(["yes", "no"]);
  });

  it("E14 a custom rule is given the snapshot and the trace", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    const rule: Rule = {
      kind : "custom",
      id   : "custom",
      why  : "pressure",
      text : "x is true in the snapshot, and the trace holds an input",
      check: (_, evidence) => [
        {
          ok     : evidence.snapshot?.values.get(x) === true,
          subject: "snapshot",
          message: "read x",
          tier   : "snapshot",
        },
        {
          ok     : (evidence.trace?.length ?? 0) > 0,
          subject: "trace",
          message: "counted inputs",
          tier   : "trace",
        },
      ],
    };
    const actual = run(model, [rule], {
      snapshot: snapshot([[x, true]]),
      trace   : [event(traceState([[x, true]]))],
    });
    expect(actual.filter((f) => f.rule === "custom").map((f) => `${f.tier} ${f.status}`)).toEqual([
      "snapshot observed",
      "trace observed",
    ]);
  });
});
