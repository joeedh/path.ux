// Pressure-test probes (agent c), kept as regression tests of the corrected output
import { describe, expect, it } from "vitest";
import { check, rulesFor, type RuleSet } from "../../../../scripts/uxmodel/check";
import { Mode, Pointer } from "../../../../scripts/uxmodel/library";
import { machine, row } from "../../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../../scripts/uxmodel/mockhost/host";
import { Model, type Implementation, type Rule } from "../../../../scripts/uxmodel/model";
import { houseRules } from "../../../../scripts/uxmodel/mockapps/house_rules";
import {
  and,
  contains,
  eq,
  fact,
  isEmpty,
  state,
  within,
  type Term,
} from "../../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../../scripts/uxmodel/trace";
import { evalTraceRule } from "../../../../scripts/uxmodel/trace_rules";
import { toTouch } from "../../../../scripts/uxmodel/transform";
import { enumOf, kind, orderedSet, ref, setOf, str } from "../../../../scripts/uxmodel/types";
import { appOf, listed, Probe } from "../../probe";

const st = (entries: [Term, unknown][]): TraceState => ({
  values : new Map(entries),
  enabled: new Map(),
});
const ev = (input: string, before: TraceState, after: TraceState, extra = {}): TraceEvent => ({
  input,
  takenBy : "test",
  ran     : true,
  notified: [],
  before,
  after,
  ...extra,
});

describe("claim 1: tool memory keyed by workspace and mode", () => {
  const ws = state("p.workspace", str);
  const mode = state("p.mode", enumOf("PMode", "object", "edit"));
  const toolSlot = state("p.tool", str);
  const impl: Implementation = {
    protocol: Mode,
    scope   : "view",
    args    : { types: { mode: mode.type, slot: toolSlot.type } },
    state   : { mode, slot: toolSlot },
    actions : {},
  };
  const editRule = Mode.rules!(impl).find((r) => r.id.includes(".edit@"))!;

  it("reports a correct Blender-style app as violated", () => {
    // workspace A remembers box in edit mode; workspace B remembers knife
    const s = (w: string, m: string, t: string) =>
      st([
        [ws, w],
        [mode, m],
        [toolSlot, t],
      ]);
    const trace = [
      ev("enter edit in A", s("A", "object", "tweak"), s("A", "edit", "box")),
      ev("leave edit in A", s("A", "edit", "box"), s("A", "object", "tweak")),
      ev("switch to B", s("A", "object", "tweak"), s("B", "object", "tweak")),
      ev("enter edit in B", s("B", "object", "tweak"), s("B", "edit", "knife")),
    ];
    const result = evalTraceRule(new Model(), editRule as Extract<Rule, { kind: "trace" }>, trace);
    expect(result.hits.map((h) => `${h.index}: ${h.changed.join(",")} since ${h.since}`)).toEqual([
      "3: p.tool since 1",
    ]);
  });
});

describe("claim 1: Combine.add cannot be told from replace", () => {
  const Item = kind("PItem");
  const sel = state("p.sel", orderedSet(ref(Item)));
  const boxed = fact("p.boxed", setOf(ref(Item)));
  // the strongest closed statement of "add": everything boxed ends up selected
  const addRule: Rule = {
    kind   : "trace",
    id     : "combine.add",
    why    : "probe",
    at     : {},
    ensures: within(boxed, sel),
  };
  it("passes an add that drops the old selection", () => {
    const replaceBug = ev("box add", st([[sel, new Set(["a"])]]), st([[sel, new Set(["b"])]]), {
      facts: new Map([[boxed, new Set(["b"])]]),
    });
    const result = evalTraceRule(new Model(), addRule as Extract<Rule, { kind: "trace" }>, [
      replaceBug,
    ]);
    expect(result.hits).toEqual([]);
    expect(result.checked).toBe(1);
  });
});

describe("claim 2: participants as a set beside a selection of sub-elements", () => {
  const Obj = kind("PObject");
  const Vert = kind("PVertex", Obj);
  const items = state("p.items", orderedSet(ref(Vert)));
  const participants = state("p.participants", setOf(ref(Obj)));
  const rule: Rule = {
    kind : "invariant",
    id   : "items-in-participants",
    why  : "probe",
    holds: within(items, participants),
  };
  it("cannot state 'parent in participants', and the nearest form misjudges a correct state", () => {
    const doc = { items: new Set(["cube/v1"]), participants: new Set(["cube"]) };
    const app = appOf(
      doc,
      new Probe<typeof doc>("v", [], (ux) => {
        ux.state(items, () => doc.items);
        ux.state(participants, () => doc.participants);
      })
    );
    const findings = check(
      app.model,
      { name: "t", rules: [rule] },
      { snapshot: app.snapshot() }
    ).filter((f) => f.rule === rule.id);
    expect(findings.map((f) => `${f.tier} ${f.status}`)).toMatchInlineSnapshot(`
      [
        "snapshot violated",
      ]
    `);
  });
});

describe("claim 5: transforms that weaken a rule without saying so", () => {
  const Zoom = tool({ id: "p.zoom", name: "Zoom", run: () => {} });
  const target = fact("p.target", enumOf("PTarget", "empty"));

  it("leaves press-covered unverified when touch removes the presses it spoke about", () => {
    const M = machine("p.m", "idle", [
      row("idle", "press", "idle", { when: isEmpty(Pointer.mods) }),
    ]);
    const app = appOf(
      null,
      new Probe<null>("v", [], (ux) => {
        ux.surface<object>("s", {
          facts   : () => new Map<Term, unknown>([[target, "empty"]]),
          machines: [[M, {}]],
        });
      })
    );
    const rule: Rule = {
      kind  : "press-covered",
      id    : "shift-presses-covered",
      why   : "probe",
      within: contains(Pointer.mods, "shift"),
    };
    const desktop: RuleSet = { name: "d", rules: [rule] };
    const moved = toTouch(desktop, { minTarget: 1, maxToolButtons: 99 });
    const status = (rs: RuleSet) =>
      check(app.model, rs)
        .filter((f) => f.rule === rule.id)
        .map((f) => `${f.status}: ${f.message}`);
    expect(status(desktop)).toMatchInlineSnapshot(`
      [
        "violated: no declared row takes or ignores a press with pointer.mods = {shift}",
      ]
    `);
    expect(status(moved.rules)).toMatchInlineSnapshot(`
      [
        "unverified: no press with touch input has pointer.mods contains shift, so the rule says nothing",
      ]
    `);
    expect(moved.log.find((e) => e.rule === rule.id)).toMatchInlineSnapshot(`
      {
        "action": "kept",
        "note": "same rule; the touch profile changes which events and facts exist",
        "rule": "shift-presses-covered",
      }
    `);
  });

  it("does not let a desktop waiver excuse a command that has no route left on touch", () => {
    const M = machine("p.hover", "idle", [
      row("idle", "press", "idle"),
      row("idle", "hover", "idle", { when: eq(target, "empty"), command: Zoom.id }),
    ]);
    const app = appOf(
      null,
      new Probe<null>("v", [keymap("v", [["Z", Zoom]])], (ux) => {
        ux.surface<object>("s", {
          facts   : () => new Map<Term, unknown>([[target, "empty"]]),
          machines: [[M, {}]],
        });
        ux.waive({
          rule   : "house.every-command-is-visible",
          subject: Zoom.id,
          why    : "Zoom is a key and a hover; it needs no button.",
        });
      })
    );
    const moved = toTouch(rulesFor(app.model, "desktop", houseRules), {
      minTarget     : 1,
      maxToolButtons: 99,
    });
    const findings = check(app.model, moved.rules);
    const aboutZoom = findings
      .filter((f) => f.subject.includes("p.zoom") || f.message.includes("p.zoom"))
      .map((f) => `${f.rule} ${f.status}: ${f.message}`);
    expect(aboutZoom).toMatchInlineSnapshot(`
      [
        "house.every-command-is-visible violated: needs a route by menu or button; has none, and 2 route(s) that never work with touch input; a waiver judged for desktop input names it, and needs a new judgement for touch input",
      ]
    `);
    expect(listed(findings, "violated")).toHaveLength(1);
    expect(moved.log.filter((e) => e.action === "judgement" && e.note.includes("waiver")))
      .toMatchInlineSnapshot(`
      [
        {
          "action": "judgement",
          "note": "the waiver for p.zoom was judged for desktop input, and excuses nothing under touch until it is judged again",
          "rule": "house.every-command-is-visible",
        },
      ]
    `);
  });
});

describe("claim 1: a protocol cannot scope a machine obligation to the machine it claims", () => {
  it("a Gesture-like claim on one machine judges every machine", () => {
    const Claimed = machine("p.claimed", "idle", [
      row("idle", "press", "down"),
      row("down", "release", "idle"),
      row("down", "cancel", "idle", { restores: true }),
    ]);
    const Other = machine("p.other", "idle", [row("idle", "press", "idle", { does: "h" })]);
    const Gesture = {
      name   : "Gesture",
      slots  : {},
      actions: {},
      rules  : (): Rule[] => [{ kind: "quiet-press", id: "Gesture.quiet", why: "probe" }],
    };
    const app = appOf(
      null,
      new Probe<null>("v", [], (ux) => {
        ux.surface<object>("a", { facts: () => new Map(), machines: [[Claimed, {}]] });
        ux.surface<object>("b", { facts: () => new Map(), machines: [[Other, { h: () => {} }]] });
        ux.implement(Gesture, { state: {}, actions: {} });
      })
    );
    const findings = check(app.model, rulesFor(app.model, "t", [])).filter(
      (f) => f.rule === "Gesture.quiet"
    );
    expect(findings.map((f) => `${f.status} ${f.subject}`)).toMatchInlineSnapshot(`
      [
        "unverified p.other: idle --press--> idle: h",
      ]
    `);
  });
});

void and;
