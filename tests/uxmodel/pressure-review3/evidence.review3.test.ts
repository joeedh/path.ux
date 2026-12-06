// Third review: handlers in trace evidence, and one variation on each of the five small fixes.
// `// FAULT:` marks an output that is wrong today and `// OK:` one that is right
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row, type MachineDef } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { always, eq, state } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

const x = state("r3e.x", bool);
const y = state("r3e.y", bool);
const z = state("r3e.z", bool);
const sound: Rule = { kind: "machines-sound", id: "machines-sound", why: "review" };
const show = (findings: readonly Finding[], ...ids: string[]) =>
  findings
    .filter((f) => ids.includes(f.rule))
    .map(
      (f) =>
        `${f.status} ${f.rule} ${f.subject}: ${f.message}${f.given ? ` [${f.given.join(", ")}]` : ""}`
    );

/** One machine whose press runs a handler and a command, on one surface. */
function pressApp(
  writeInCommand: "z" | "x" | "none",
  declared: MachineDef["writes"],
  handlerWrites = true
) {
  const doc = { x: false, y: false, z: false };
  const C = tool({
    id    : "c",
    name  : "C",
    writes: [y],
    run: () => {
      if (writeInCommand !== "none") {
        doc[writeInCommand] = !doc[writeInCommand];
      }
    },
  });
  const def = machine(
    "m",
    "idle",
    [
      row("idle", "press", "drag", { does: "h", command: C.id }),
      row("drag", "release", "idle", { restores: true }),
    ],
    undefined,
    declared
  );
  let surface = "";
  const app = appOf(
    doc,
    new Probe("ed", [], (ux) => {
      ux.state(x, () => doc.x)
        .state(y, () => doc.y)
        .state(z, () => doc.z);
      ux.toolbar().tool(C);
      surface = ux.surface("view", {
        facts   : () => new Map(),
        machines: [[def, { h: () => void (doc.x = handlerWrites ? !doc.x : doc.x) }]],
      });
    })
  );
  app.pointer(surface, "press", {});
  return app;
}

describe("review 3: handlers in trace evidence", () => {
  it("H1 the handler keeps to its declaration and the command writes outside both", () => {
    const app = pressApp("z", { h: [x] });
    // OK: machines-sound rests on the handler's declaration and says so
    expect(show(run(app, [sound]), "machines-sound")).toEqual([
      "proved machines-sound m: 2 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events [handler-writes:m.h, command-writes:c]",
    ]);
    const findings = run(app, [sound], { trace: true });
    // OK: the trace cannot tell which of the two wrote z, so both are named, and the proof that
    // rests on h is withdrawn. A lost result in fact: h wrote only x
    expect(show(findings, "conformance.writes", "machines-sound")).toEqual([
      "unverified machines-sound m: 2 rows: none is dead, every state is reachable and can return, and every held state can be cancelled with desktop events, but only given handler-writes:m.h, which the evidence breaks [handler-writes:m.h, command-writes:c]",
      "violated conformance.writes commands: input 0 (pointer press ed/surface:view): c or the handler h of m changed r3e.z, which neither declares",
    ]);
  });

  it("H2 the command writes what only the handler declares", () => {
    const app = pressApp("x", { h: [] }, false);
    const findings = run(app, [sound], { trace: true });
    // OK: x changed and h declares nothing, so neither declaration covers it. h is named though
    // it wrote nothing, which the trace cannot tell
    expect(show(findings, "conformance.writes")).toEqual([
      "violated conformance.writes commands: input 0 (pointer press ed/surface:view): c or the handler h of m changed r3e.x, which neither declares",
    ]);
    const masked = run(pressApp("x", { h: [x] }, false), [sound], { trace: true });
    // OK: with h declaring x, a change of x is the handler's as readily as the command's, so the
    // input counts for c as a test that it kept to its writes. A lost result: c wrote x
    expect(show(masked, "conformance.writes", "handler-writes:m.h")).toEqual([
      "observed conformance.writes commands: commands changed only what they declare in each of 1 recorded input(s)",
      "observed handler-writes:m.h the handler h of m: the handler changed only what it declares in each of 1 recorded input(s)",
    ]);
  });

  it("H3 an input whose fired row the trace does not name", () => {
    const app = pressApp("none", { h: [x] });
    const [press] = app.trace;
    const unnamed: TraceEvent = { ...press, step: undefined };
    const trace = [unnamed];
    const findings = check(app.model, { name: "r", rules: [sound] }, { trace });
    // FIXED: with no step the row's handler is not known, so the change is laid on nobody
    expect(show(findings, "conformance.writes", "conformance.machines")).toEqual([
      "unverified conformance.writes commands: input 0 (pointer press ed/surface:view): r3e.x changed, and the trace does not name the row of machine m that ran with c, so the change is not attributed to c",
    ]);
    expect(unnamed.takenBy).toBe("machine m");
  });

  it("H4 one handler name on two machines, declared on one only", () => {
    const doc = { x: false };
    const C = tool({ id: "c", name: "C", writes: [], run: () => {} });
    const a = machine(
      "a",
      "idle",
      [row("idle", "press", "drag", { does: "h" }), row("drag", "release", "idle")],
      undefined,
      { h: [x] }
    );
    const b = machine("b", "idle", [
      row("idle", "press", "drag", { does: "h", command: C.id }),
      row("drag", "release", "idle"),
    ]);
    let second = "";
    const app = appOf(
      doc,
      new Probe("ed", [], (ux) => {
        ux.state(x, () => doc.x);
        ux.toolbar().tool(C);
        const flip = { h: () => void (doc.x = !doc.x) };
        ux.surface("one", { facts: () => new Map(), machines: [[a, flip]] });
        second = ux.surface("two", { facts: () => new Map(), machines: [[b, flip]] });
      })
    );
    app.pointer(second, "press", {});
    const findings = run(app, [], { trace: true });
    // OK: b's row is read against b's declarations, where h declares nothing
    expect(show(findings, "conformance.writes", "handler-writes:a.h")).toEqual([
      "unverified conformance.writes commands: input 0 (pointer press ed/surface:two): r3e.x changed, and the handler h that ran with c declares no writes, so the change is not attributed to c",
    ]);
  });
});

const st = (
  entries: [typeof x, unknown][] = [],
  enabled: [string, boolean][] = []
): TraceState => ({
  values : new Map(entries),
  enabled: new Map(enabled),
});
const ev = (before: TraceState, after: TraceState): TraceEvent => ({
  input  : "key X",
  takenBy: "keymap k",
  ran    : true,
  before,
  after,
  notified: [],
});
const one = (findings: readonly Finding[], id: string) => findings.find((f) => f.rule === id);

describe("review 3: the five small fixes", () => {
  it("F1 (4a5e1ba9) an answer recorded after the input only, beside one recorded on both sides", () => {
    const model = new Model();
    model.bind(x, () => true, false);
    model.addCommand({ id: "paste", name: "Paste", opaque: true, reads: [x] });
    model.addCommand({ id: "cut", name: "Cut", opaque: true, reads: [x] });
    const trace = [
      ev(
        st([[x, true]], [["cut", true]]),
        st(
          [[x, true]],
          [
            ["paste", true],
            ["cut", true],
          ]
        )
      ),
    ];
    const findings = check(model, { name: "r", rules: [] }, { trace });
    // OK: paste is doubted; cut was compared, and a doubt leaves no `observed` beside it
    expect(show(findings, "conformance.opaque-reads")).toEqual([
      "unverified conformance.opaque-reads commands: input 0 (key X): the answer of paste was recorded on one side only and not compared",
    ]);
  });

  it("F2 (b634406e) a drift comparison that shares no term with the state before", () => {
    const model = new Model();
    model.bind(x, () => true, false);
    model.bind(y, () => true, false);
    const trace = [ev(st(), st([[x, true]])), ev(st([[y, true]]), st([[y, true]]))];
    // OK: the second input's state before shares no term with the first one's state after
    expect(
      one(check(model, { name: "r", rules: [] }, { trace }), "conformance.declared-change")
    ).toMatchObject({
      status: "unverified",
    });
  });

  it("F3 (d7b11371) a family pattern with no wildcard, and one the host builds with two", () => {
    const K = kind("R3eK");
    const members = state("r3e.members", setOf(ref(K)));
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addFamily({ scope: "ed", pattern: "cell:a", roles: [], members });
    // OK: refused as malformed, and no family reaches the checks
    expect(model.families).toEqual([]);
    expect(show(check(model, { name: "r", rules: [] }), "well-formed")).toEqual([
      "violated well-formed model: the key pattern cell:a in the scope ed has 0 wildcards, and a family pattern has exactly one",
    ]);

    const Star = kind("A*B");
    const Pick = tool({ id: "pick", name: "Pick", writes: [], run: () => {} });
    const app = appOf(
      {},
      new Probe("ed", [], (ux) => {
        ux.items(Star, members, Pick);
      })
    );
    const route: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "r",
      commands: { ids: ["pick"] },
      anyOf   : ["button"],
    };
    // the host's `items` records the family's route before the model refuses the family.
    // Review 8: the route names a node the model lacks, and the problems withdraw its proof
    const problem =
      "the key pattern item:A*B/* in the scope ed has 2 wildcards, and a family pattern has exactly one";
    const lost =
      "the button route to pick names the node ed/item:A*B/*, which the model does not declare";
    expect(show(run(app, [route]), "well-formed", "rt")).toEqual([
      `violated well-formed model: ${problem}`,
      `violated well-formed model: ${lost}`,
      // review 9: the route looks among the families for the presence of the node it names,
      // so the dropped family withdraws it as well
      `unverified rt pick: reachable by button, but ${problem}; ${lost}`,
    ]);
    expect(app.model.families).toEqual([]);
  });

  it("F4 (cfa28074) a node two families name, both for the command, and disabled", () => {
    const K = kind("R3eK2");
    const all = state("r3e.all", setOf(ref(K)));
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addCommand({ id: "a", name: "A", opaque: true, reads: [] });
    model.addFamily({ scope: "ed", pattern: "item:*", roles: [], members: all, command: "a" });
    model.addFamily({ scope: "ed", pattern: "item:K/*", roles: [], members: all, command: "a" });
    const snapshot: Snapshot = {
      values    : new Map([[all, new Set(["x"])]]),
      commands  : new Map([["a", { enabled: true }]]),
      nodes     : new Map([["ed/item:K/x", { present: true, enabled: false }]]),
      openScopes: ["ed"],
    };
    const enabled: Rule = {
      kind   : "enabled",
      id     : "en",
      why    : "r",
      command: "a",
      when   : always,
      expect : true,
    };
    // lost result: either owner offers a, so the disabled node offers a for certain and the rule
    // is violated; it is left unverified
    expect(one(check(model, { name: "r", rules: [enabled] }, { snapshot }), "en")).toMatchObject({
      status : "unverified",
      message:
        "the node ed/item:K/x fits the family ed/item:* and the family ed/item:K/*, so whether it offers a cannot be said",
    });
  });

  it("F5 (c7660d79) a waiver judged for no profile, in a set moved from another profile", () => {
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addCommand({ id: "a", name: "A", opaque: false, reads: [], requires: eq(x, true) });
    model.waivers.push({ rule: "en", subject: "a", why: "because", profiles: [] });
    const enabled: Rule = {
      kind   : "enabled",
      id     : "en",
      why    : "r",
      command: "a",
      when   : always,
      expect : true,
    };
    // OK: the empty list wins over the profile the set moved from, and the note says so
    expect(
      one(check(model, { name: "r", rules: [enabled], movedFrom: "touch" }), "en")
    ).toMatchObject({
      status : "violated",
      message:
        "not enabled when r3e.x = false; a waiver judged for no profile names it, and needs a judgement for desktop input",
    });
  });
});
