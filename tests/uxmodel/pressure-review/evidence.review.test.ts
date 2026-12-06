// Review probes for trace rules, trace conformance, snapshots, withdrawal, ids and waivers.
// `// FIXED:` marks an output that was wrong and is now asserted correct, `// OK:` one that was
// right all along
import { describe, expect, it } from "vitest";
import { check, type Finding, type RuleSet } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { commandKey, Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import {
  always,
  eq,
  isEmpty,
  nonEmpty,
  not,
  state,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import { canonical, type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { toTouch } from "../../../scripts/uxmodel/transform";
import {
  bool,
  kind,
  num,
  orderedSet,
  ref,
  setOf,
  str,
  variant,
} from "../../../scripts/uxmodel/types";

const st = (entries: [Term, unknown][] = []): TraceState => ({
  values : new Map(entries),
  enabled: new Map(),
});
const ev = (
  before: TraceState,
  after: TraceState,
  extra: Partial<TraceEvent> = {}
): TraceEvent => ({
  input  : "click ed/cmd:act",
  takenBy: "button",
  ran    : true,
  before,
  after,
  notified: [],
  ...extra,
});
const snap = (entries: [Term, unknown][], extra: Partial<Snapshot> = {}): Snapshot => ({
  values    : new Map(entries),
  commands  : new Map(),
  nodes     : new Map(),
  openScopes: [],
  ...extra,
});
const statuses = (findings: readonly Finding[], id: string) =>
  findings.filter((f) => f.rule === id).map((f) => f.status);
const one = (findings: readonly Finding[], id: string) => findings.find((f) => f.rule === id);
const set = (rules: Rule[], extra: Partial<RuleSet> = {}): RuleSet => ({
  name: "review",
  rules,
  ...extra,
});

describe("review: trace conformance over missing terms", () => {
  it("T1 a term recorded only after an input reads as a change nothing took", () => {
    const tool = state("t1.tool", str);
    const model = new Model();
    model.bind(tool, () => "brush", true);
    const trace = [ev(st(), st([[tool, "brush"]]), { takenBy: "nothing", ran: false })];
    const findings = check(model, set([]), { trace });
    // FIXED: the before-state holds no value for the tool, so the input is not compared
    expect(one(findings, "conformance.declared-change")).toMatchObject({
      status : "unverified",
      message: "input 0 (click ed/cmd:act): t1.tool was recorded on one side only and not compared",
    });
    expect(statuses(findings, "conformance.watched")).toEqual(["unverified"]);
  });

  it("T2 a term missing from one input's after-state reads as drift before the next", () => {
    const x = state("t2.x", bool);
    const model = new Model();
    model.addTerm(x);
    const trace = [ev(st([[x, true]]), st()), ev(st([[x, true]]), st([[x, true]]))];
    // FIXED: nothing shows x changed between the inputs, so the drift check says unverified
    expect(one(check(model, set([]), { trace }), "conformance.declared-change")).toMatchObject({
      status : "unverified",
      message:
        "before input 1 (click ed/cmd:act): t2.x was recorded on one side only and not compared",
    });
  });

  it("T3 a definition broken in the before-state of a later input is observed, and its proof stands", () => {
    const x = state("t3.x", bool);
    const derived = state("t3.derived", bool);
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
    const enabled: Rule = {
      kind   : "enabled",
      id     : "enabled",
      why    : "review",
      command: "act",
      when   : eq(x, true),
      expect : true,
    };
    const good = st([
      [x, false],
      [derived, false],
    ]);
    const broken = st([
      [x, true],
      [derived, false],
    ]);
    const trace = [ev(good, good), ev(broken, good)];
    const findings = check(model, set([enabled]), { trace });
    // the drift itself is reported
    expect(statuses(findings, "conformance.declared-change")).toEqual(["violated"]);
    // FIXED: a before-state that differs from the previous after-state is tested too
    expect(one(findings, "definition:t3.derived")).toMatchObject({
      status : "violated",
      message:
        "before input 1 (click ed/cmd:act): (t3.derived = true and t3.x = true) or (t3.derived = false and not t3.x = true) does not hold",
    });
    expect(one(findings, "enabled")).toMatchObject({
      status: "unverified",
      given : ["definition:t3.derived"],
    });
  });

  it("T4 a key resolved over a before-state missing the keymap's term", () => {
    const flag = state("t4.flag", bool);
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addTerm(flag);
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [] });
    model.addKeymap({ id: "k", when: eq(flag, true), bindings: [{ chord: "X", command: "act" }] });
    model.setChain({ scope: "ed", keymaps: ["k"] });
    const trace = [
      ev(st(), st(), { input: "key X", scope: "ed", takenBy: "keymap k", command: "act" }),
    ];
    // FIXED: the flag was not recorded, so the model's answer is unknown, not "nothing"
    expect(one(check(model, set([]), { trace }), "conformance.keys")).toMatchObject({
      status : "unverified",
      message:
        "input 0 (key X): a keymap condition reads t4.flag, which was not recorded, so the model's answer is unknown",
    });
  });

  it("T5 a machine step checked over a before-state missing its guard's term", () => {
    const armed = state("t5.armed", bool);
    const model = new Model();
    model.addTerm(armed);
    model.addMachine(
      machine("m", "idle", [row("idle", "press", "idle", { when: eq(armed, true) })])
    );
    const step = { machine: "m", from: "idle", on: "press", row: 0, to: "idle" };
    const trace = [
      ev(st(), st(), { input: "pointer press ed/surface:v", takenBy: "machine m", step }),
    ];
    // FIXED: same as T4, for conformance.machines
    expect(one(check(model, set([]), { trace }), "conformance.machines")).toMatchObject({
      status : "unverified",
      message:
        "input 0 (pointer press ed/surface:v): a guard of m reads t5.armed, which was not recorded, so the step was not checked",
    });
  });
});

describe("review: trace rules", () => {
  const doc = state("tr.doc", num);
  const dialog = state("tr.dialog", bool);
  const flag = state("tr.flag", bool);

  it("R1 an until pattern over a missing term leaves a stale mark, and a false violation", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "modal",
      why  : "review",
      at   : { command: "type" },
      keeps: { terms: [doc] },
      since: {
        event: { command: "open" },
        state: "after",
        until: { after: eq(dialog, false) },
      },
    };
    const trace = [
      ev(
        st([
          [doc, 1],
          [dialog, false],
        ]),
        st([
          [doc, 1],
          [dialog, true],
        ]),
        { command: "open" }
      ),
      // the dialog closed; this after-state did not record it
      ev(
        st([
          [doc, 1],
          [dialog, true],
        ]),
        st([[doc, 1]]),
        { command: "close" }
      ),
      ev(st([[doc, 1]]), st([[doc, 2]]), { command: "type" }),
    ];
    // FIXED: whether the mark was cleared is unknown, so input 2 is not compared
    expect(one(check(new Model(), set([rule]), { trace }), "modal")).toMatchObject({
      status : "unverified",
      message:
        "no recorded input was compared, so the trace does not test it; 1 matching input(s) had nothing to be compared with",
    });

    // a since pattern that cannot be read makes the mark unknown in the same way
    const retaken: Rule = {
      kind : "trace",
      id   : "retaken",
      why  : "review",
      at   : { command: "type" },
      keeps: { terms: [doc] },
      since: { event: { after: eq(dialog, true) }, state: "after" },
    };
    const trace2 = [
      ev(
        st([[doc, 1]]),
        st([
          [doc, 1],
          [dialog, true],
        ])
      ),
      ev(st([[doc, 1]]), st([[doc, 5]])),
      ev(st([[doc, 5]]), st([[doc, 5]]), { command: "type" }),
    ];
    expect(statuses(check(new Model(), set([retaken]), { trace: trace2 }), "retaken")).toEqual([
      "unverified",
    ]);
  });

  it("R2 an `at` pattern over a missing term drops the input without saying so", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "guarded",
      why  : "review",
      at   : { before: eq(flag, true) },
      keeps: { terms: [doc] },
    };
    const trace = [
      ev(st([[doc, 1]]), st([[doc, 2]])),
      ev(
        st([
          [flag, true],
          [doc, 2],
        ]),
        st([
          [flag, true],
          [doc, 2],
        ])
      ),
    ];
    // FIXED: input 0 may match and changed doc, and the report says it was not compared
    expect(one(check(new Model(), set([rule]), { trace }), "guarded")).toMatchObject({
      status : "observed",
      message:
        "held at each of 1 matching input(s); 1 input(s) were not compared, because the pattern they had to match reads a term the trace did not record",
    });
  });

  it("R3 one compared input among uncompared ones says how many were not compared", () => {
    const rule: Rule = {
      kind : "trace",
      id   : "marked",
      why  : "review",
      at   : { command: "type" },
      keeps: { terms: [doc] },
      since: { event: { command: "open" }, state: "after" },
    };
    const same = st([[doc, 1]]);
    const trace = [
      ev(same, same, { command: "type" }),
      ev(same, same, { command: "type" }),
      ev(same, same, { command: "open" }),
      ev(same, same, { command: "type" }),
    ];
    // OK
    expect(one(check(new Model(), set([rule]), { trace }), "marked")).toMatchObject({
      status : "observed",
      message:
        "held at each of 1 matching input(s); 2 matching input(s) had nothing to be compared with",
    });
  });

  it("R4 keeps all, except writes and derived state", () => {
    const a = state("tr4.a", num);
    const b = state("tr4.b", num);
    const d = state("tr4.d", bool);
    const model = new Model();
    model.bind(a, () => 0);
    model.bind(b, () => 0);
    model.bind(d, () => false);
    model.definitions.push({ term: d, is: eq(a, 1) });
    model.addCommand({ id: "seta", name: "Set a", opaque: false, reads: [], writes: [a] });
    const rule: Rule = {
      kind : "trace",
      id   : "writes",
      why  : "review",
      each : "command",
      at   : {},
      keeps: { all: true, exceptWrites: true, exceptDerived: true },
    };
    const before = st([
      [a, 0],
      [b, 0],
      [d, false],
    ]);
    const ok = check(model, set([rule]), {
      trace: [
        ev(
          before,
          st([
            [a, 1],
            [b, 0],
            [d, true],
          ]),
          { command: "seta" }
        ),
      ],
    });
    const bad = check(model, set([rule]), {
      trace: [
        ev(
          before,
          st([
            [a, 1],
            [b, 5],
            [d, true],
          ]),
          { command: "seta" }
        ),
      ],
    });
    // OK
    expect(statuses(ok, "writes")).toEqual(["observed"]);
    expect(one(bad, "writes")?.message).toBe("seta: tr4.b changed");
  });

  it("R5 quiet-press is observed from presses on one machine while another's handler is untested", () => {
    const x = state("tr5.x", num);
    const model = new Model();
    model.addTerm(x);
    model.addMachine(machine("a", "idle", [row("idle", "press", "idle", { does: "ha" })]));
    model.addMachine(machine("b", "idle", [row("idle", "press", "idle", { does: "hb" })]));
    const step = { machine: "a", from: "idle", on: "press", row: 0, to: "idle" };
    const same = st([[x, 1]]);
    const trace = [
      ev(same, same, { input: "pointer press ed/surface:v", takenBy: "machine a", step }),
    ];
    const findings = check(model, set([{ kind: "quiet-press", id: "quiet", why: "review" }]), {
      trace,
    });
    // FIXED: b's handler never ran, so its row stays unverified
    expect(findings.filter((f) => f.rule === "quiet")).toEqual([
      expect.objectContaining({
        status : "unverified",
        subject: "b: idle --press--> idle: hb",
        message:
          "runs the handler hb on the press, and no recorded press that fired this row was compared",
      }),
    ]);
  });

  it("R6 a command with no declared writes is unverified, one declaring none is checked", () => {
    const x = state("tr6.x", num);
    const model = new Model();
    model.bind(x, () => 0);
    model.addCommand({ id: "loose", name: "Loose", opaque: false, reads: [] });
    model.addCommand({ id: "pure", name: "Pure", opaque: false, reads: [], writes: [] });
    const findings = check(model, set([]), {
      trace: [
        ev(st([[x, 0]]), st([[x, 1]]), { command: "loose" }),
        ev(st([[x, 1]]), st([[x, 2]]), { command: "pure" }),
      ],
    });
    // OK
    expect(
      findings.filter((f) => f.rule === "conformance.writes").map((f) => `${f.status} ${f.subject}`)
    ).toEqual(["violated commands", "unverified loose"]);
  });
});

describe("review: canonical", () => {
  it("C1 nested ordered sets keep their order at any depth", () => {
    const Tool = variant("RcTool", { arrange: { groups: setOf(orderedSet(str)) } });
    const term = state("rc.tool", Tool);
    const v = (groups: string[][]) => ({ tag: "arrange", groups: new Set(groups) });
    // OK: a reorder inside an inner ordered set is a change, of the outer set is not
    expect(canonical(term, v([["a", "b"], ["c"]]))).not.toBe(
      canonical(term, v([["b", "a"], ["c"]]))
    );
    expect(canonical(term, v([["a", "b"], ["c"]]))).toBe(canonical(term, v([["c"], ["a", "b"]])));
    const lists = state("rc.lists", setOf(orderedSet(str)));
    expect(canonical(lists, new Set([["x", "y"]]))).not.toBe(
      canonical(lists, new Set([["y", "x"]]))
    );
  });

  it("C2 non-finite numbers all spell as null", () => {
    const zoom = state("rc.zoom", num);
    // FIXED: Infinity, -Infinity and NaN spell distinctly, so a change among them is seen
    expect(canonical(zoom, Number.POSITIVE_INFINITY)).not.toBe(
      canonical(zoom, Number.NEGATIVE_INFINITY)
    );
    expect(canonical(zoom, Number.NaN)).not.toBe(canonical(zoom, Number.POSITIVE_INFINITY));
    expect(canonical(zoom, Number.NaN)).not.toBe(canonical(zoom, null));
    expect(canonical(zoom, Number.NaN)).toBe(canonical(zoom, Number.NaN));
  });
});

describe("review: snapshots", () => {
  const Shape = kind("RsShape");
  const sel = state("rs.sel", setOf(ref(Shape)));
  const x = state("rs.x", bool);

  it("S1 an invariant over a term the snapshot does not hold", () => {
    const model = new Model();
    model.addTerm(sel);
    const nonempty: Rule = {
      kind : "invariant",
      id   : "nonempty",
      why  : "review",
      holds: nonEmpty(sel),
    };
    const empty: Rule = { kind: "invariant", id: "empty", why: "review", holds: isEmpty(sel) };
    // FIXED: neither was tested, since an invariant is read with evalRecorded
    expect(one(check(model, set([nonempty]), { snapshot: snap([]) }), "nonempty")).toMatchObject({
      status : "unverified",
      message: "reads rs.sel, which the snapshot does not record",
    });
    expect(statuses(check(model, set([empty]), { snapshot: snap([]) }), "empty")).toEqual([
      "unverified",
    ]);
  });

  it("S2 an opaque enabled rule with no recorded answer, and with `when` over a missing term", () => {
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", opaque: true, reads: [x] });
    const rule = (expect: boolean, when = always): Rule => ({
      kind   : "enabled",
      id     : "enabled",
      why    : "review",
      command: "act",
      when,
      expect,
    });
    // FIXED: the snapshot records nothing about act, which is no evidence either way
    expect(
      one(check(model, set([rule(false)]), { snapshot: snap([[x, true]]) }), "enabled")
    ).toMatchObject({
      status : "unverified",
      message: "the snapshot records no answer for act",
    });
    // FIXED: x was not recorded, so whether the rule speaks about this snapshot is unknown
    const enabledNow = snap([], { commands: new Map([["act", { enabled: true }]]) });
    expect(
      statuses(
        check(model, set([rule(false, not(eq(x, true)))]), { snapshot: enabledNow }),
        "enabled"
      )
    ).toEqual(["unverified"]);
  });

  it("S3 node flags: a family member, a node not drawn, a command no node offers", () => {
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addCommand({ id: "act", name: "Act", opaque: true, reads: [] });
    model.addCommand({ id: "lone", name: "Lone", opaque: true, reads: [] });
    model.addNode({ scope: "ed", key: commandKey("act"), roles: [], command: "act" });
    model.addFamily({
      scope  : "ed",
      pattern: "item:RsShape/*",
      roles  : ["item"],
      members: sel,
      command: "act",
    });
    const rule = (command: string): Rule => ({
      kind: "enabled",
      id  : `enabled.${command}`,
      why : "review",
      command,
      when  : always,
      expect: true,
    });
    const evidence = snap([], {
      commands: new Map([
        ["act", { enabled: true }],
        ["lone", { enabled: true }],
      ]),
      nodes: new Map([
        ["ed/cmd:act", { present: false, enabled: false }],
        ["ed/item:RsShape/s1", { present: true, enabled: false, refusal: "locked" }],
      ]),
      openScopes: ["ed"],
    });
    const findings = check(model, set([rule("act"), rule("lone")]), { snapshot: evidence });
    // FIXED: a drawn family row that runs act is disabled, and members are read.
    // OK: the undrawn node is skipped
    expect(one(findings, "enabled.act")).toMatchObject({
      status : "violated",
      message: "the node ed/item:RsShape/s1 is not enabled: locked",
    });
    // OK
    expect(statuses(findings, "enabled.lone")).toEqual(["observed"]);
  });
});

describe("review: withdrawal", () => {
  it("W1 machine ids that are prefixes of each other", () => {
    const x = state("rw.x", bool);
    const y = state("rw.y", bool);
    const model = new Model();
    model.addTerm(x);
    model.addTerm(y);
    model.addCommand({ id: "c", name: "C", opaque: false, reads: [], requires: eq(x, true) });
    model.addCommand({ id: "d", name: "D", opaque: false, reads: [], requires: eq(y, true) });
    for (const [id, command] of [
      ["a:b", "c"],
      ["a", "d"],
      ["tool2", "c"],
      ["tool", "d"],
    ]) {
      model.addMachine(machine(id, "idle", [row("idle", "release", "idle", { command })]));
    }
    const rules: Rule[] = [
      { kind: "invariant", id: "x", why: "review", holds: eq(x, true) },
      { kind: "invariant", id: "y", why: "review", holds: eq(y, true) },
      { kind: "machines-sound", id: "sound", why: "review" },
    ];
    const findings = check(model, set(rules), {
      snapshot: snap([
        [x, false],
        [y, true],
      ]),
    });
    // OK: only the machines resting on x lose their proofs
    expect(
      findings.filter((f) => f.rule === "sound").map((f) => `${f.subject} ${f.status}`)
    ).toEqual(["a:b unverified", "a proved", "tool2 unverified", "tool proved"]);
  });
});

describe("review: ids", () => {
  it("I1 a family member that collides with a node, and families in nested scopes", () => {
    const Item = kind("RiItem");
    const items = state("ri.items", setOf(ref(Item)));
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addScope(scope("ed/list", "List", "editor"));
    // a member "1" of the first family has the id ed/item:1, as does the node
    model.addNode({ scope: "ed", key: "item:1", roles: [] });
    model.addFamily({ scope: "ed", pattern: "item:*", roles: ["item"], members: items });
    // members of these two have the id ed/list/<id>
    model.addFamily({ scope: "ed", pattern: "list/*", roles: ["item"], members: items });
    model.addFamily({ scope: "ed/list", pattern: "*", roles: ["item"], members: items });
    const findings = check(model, set([{ kind: "unique-keys", id: "unique", why: "review" }]));
    // FIXED: unique-keys matches node ids against family patterns, and full family patterns
    // against each other
    expect(
      findings.filter((f) => f.rule === "unique").map((f) => `${f.status}: ${f.message}`)
    ).toEqual([
      "violated: the node ed/item:1 has the id that the member 1 of the family ed/item:* has",
      "violated: the families list/* in ed and * in ed/list give their members the same ids",
    ]);
    // a pattern that holds another one's text is undecided, since member ids may hold a slash
    const nested = new Model();
    nested.addScope(scope("ed", "Ed"));
    nested.addFamily({ scope: "ed", pattern: "row:*", roles: [], members: items });
    nested.addFamily({ scope: "ed", pattern: "row:a/*", roles: [], members: items });
    expect(
      statuses(check(nested, set([{ kind: "unique-keys", id: "unique", why: "review" }])), "unique")
    ).toEqual(["unverified"]);
    // two kinds under one root share no element, so their families never clash
    const Leaf = kind("RiLeaf", Item);
    const Twig = kind("RiTwig", Item);
    const apart = new Model();
    apart.addScope(scope("ed", "Ed"));
    apart.addScope(scope("ed/list", "List", "editor"));
    apart.addFamily({
      scope  : "ed",
      pattern: "list/*",
      roles  : [],
      members: state("ri.leaves", setOf(ref(Leaf))),
    });
    apart.addFamily({
      scope  : "ed/list",
      pattern: "*",
      roles  : [],
      members: state("ri.twigs", setOf(ref(Twig))),
    });
    expect(
      statuses(check(apart, set([{ kind: "unique-keys", id: "unique", why: "review" }])), "unique")
    ).toEqual(["proved"]);
    // OK
    expect(commandKey("a%23b")).not.toBe(commandKey("a#b"));
    expect(commandKey("a", "b#c")).not.toBe(commandKey("a#b", "c"));
  });
});

describe("review: custom rules and waivers", () => {
  it("V1 a custom rule can report observed from evidence it was not given", () => {
    const rule: Rule = {
      kind : "custom",
      id   : "custom",
      why  : "review",
      text : "reads a trace",
      check: (_, evidence) => [
        {
          ok     : evidence.trace === undefined || evidence.trace.length >= 0,
          subject: "t",
          message: "ok",
          tier   : "trace",
        },
      ],
    };
    // FIXED: no trace was supplied, so nothing was observed
    expect(statuses(check(new Model(), set([rule])), "custom")).toEqual(["unverified"]);
  });

  it("V2 a waiver for a finding the rule could not decide is called stale", () => {
    const model = new Model();
    model.addCommand({ id: "act", name: "Act", opaque: true, reads: [] });
    model.waivers.push({ rule: "enabled", subject: "act", why: "decided in code" });
    const rule: Rule = {
      kind   : "enabled",
      id     : "enabled",
      why    : "review",
      command: "act",
      when   : always,
      expect : true,
    };
    const findings = check(model, set([rule], { waivers: model.waivers }));
    // FIXED: the rule reported nothing either way, so the waiver is kept and noted
    expect(findings.filter((f) => f.rule === "enabled")).toEqual([
      expect.objectContaining({
        status : "unverified",
        message:
          "availability is decided in opaque code, and no snapshot was supplied; a waiver names it, which applies only if the rule finds a violation",
      }),
    ]);
  });

  it("V3 a rule set moved to touch twice names the wrong profile in the waiver note", () => {
    const model = new Model();
    model.addCommand({ id: "act", name: "Act", opaque: false, reads: [] });
    model.waivers.push({ rule: "visible", subject: "act", why: "a key is enough on desktop" });
    const desktop = set(
      [
        {
          kind    : "route",
          id      : "visible",
          why     : "review",
          commands: { ids: ["act"] },
          anyOf   : ["button"],
        },
      ],
      {
        waivers: model.waivers,
      }
    );
    const options = { minTarget: 44, maxToolButtons: 6 };
    const once = toTouch(desktop, options);
    const twice = toTouch(once.rules, options);
    // OK: still not excused
    expect(statuses(check(model, twice.rules), "visible")).toEqual(["violated"]);
    // FIXED: the waiver was judged for desktop, and a second move keeps that
    expect(twice.log.find((e) => e.rule === "visible" && e.action === "judgement")?.note).toBe(
      "the waiver for act was judged for desktop input, and excuses nothing under touch until it is judged again"
    );
    expect(one(check(model, twice.rules), "visible")?.message).toContain(
      "a waiver judged for desktop input"
    );
  });
});
