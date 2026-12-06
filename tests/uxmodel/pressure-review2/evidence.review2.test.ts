// Second review: trace conformance, trace rules, snapshots, unique keys and waivers. `// FAULT:`
// marks an output that is wrong today, `// FIXED:` one that was wrong and is now asserted correct,
// and `// OK:` one that was right all along
import { describe, expect, it } from "vitest";
import { check, type Finding } from "../../../scripts/uxmodel/check";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { always, eq, or, state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../../scripts/uxmodel/trace";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";

const st = (entries: [Term, unknown][] = [], enabled: [string, boolean][] = []): TraceState => ({
  values : new Map(entries),
  enabled: new Map(enabled),
});
const ev = (
  before: TraceState,
  after: TraceState,
  extra: Partial<TraceEvent> = {}
): TraceEvent => ({
  input  : "key X",
  takenBy: "keymap k",
  ran    : true,
  before,
  after,
  notified: [],
  ...extra,
});
const one = (findings: readonly Finding[], id: string) => findings.find((f) => f.rule === id);
const uniqueKeys: Rule = { kind: "unique-keys", id: "uk", why: "review" };

describe("review 2: conformance that compares nothing", () => {
  it("E1 declared-change counts an input it compared nothing at", () => {
    const x = state("e1.x", bool);
    const model = new Model();
    model.bind(x, () => true, false);
    // the only input; a keymap took it, and x was recorded after it only
    const findings = check(model, { name: "r", rules: [] }, { trace: [ev(st(), st([[x, true]]))] });
    // FIXED: with no previous input there is no drift to test, and an input a keymap took is not
    // tested for change, so nothing was compared
    expect(one(findings, "conformance.declared-change")).toMatchObject({
      status : "unverified",
      message:
        "no recorded input was compared: an input a keymap, a command or a machine took is not tested for change, and the first input has no earlier state to compare with",
    });
  });

  it("E2 opaque-reads reads a missing answer as a changed one", () => {
    const x = state("e2.x", bool);
    const model = new Model();
    model.bind(x, () => true, false);
    model.addCommand({ id: "paste", name: "Paste", opaque: true, reads: [x] });
    const oneSided = [ev(st([[x, true]], [["paste", true]]), st([[x, true]]))];
    // FIXED: the after-state records no answer for paste, so nothing was compared
    expect(
      one(check(model, { name: "r", rules: [] }, { trace: oneSided }), "conformance.opaque-reads")
    ).toMatchObject({
      status : "unverified",
      message:
        "input 0 (key X): the answer of paste was recorded on one side only and not compared",
    });
    const neither = [ev(st([[x, true]]), st([[x, true]]))];
    // FIXED: neither state records paste's answer, so the input tests nothing and nothing is said
    expect(
      one(check(model, { name: "r", rules: [] }, { trace: neither }), "conformance.opaque-reads")
    ).toBeUndefined();
  });

  it("E3 or() with one side true and the other unrecorded", () => {
    const x = state("e3.x", bool);
    const y = state("e3.y", bool);
    const model = new Model();
    model.bind(x, () => true, false);
    const rule: Rule = {
      kind   : "trace",
      id     : "t",
      why    : "review",
      at     : {},
      ensures: or(eq(x, true), eq(y, true)),
    };
    const trace = [ev(st([[x, true]]), st([[x, true]]))];
    // OK: evalRecorded answers unknown whenever any term is missing, for or, and and not alike,
    // so no unknown becomes observed or violated. A lost result: x alone makes the or true
    expect(one(check(model, { name: "r", rules: [rule] }, { trace }), "t")).toMatchObject({
      status: "unverified",
    });
  });
});

describe("review 2: node ids", () => {
  it("E4 a family pattern with two wildcards is cut at the second", () => {
    const K = kind("E4K");
    const members = state("e4.members", setOf(ref(K)));
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addFamily({ scope: "ed", pattern: "cell:*/*", roles: [], members });
    model.addNode({ scope: "ed", key: "cell:a/a", roles: [] });
    model.addNode({ scope: "ed", key: "cell:a/", roles: [] });
    const findings = check(model, { name: "r", rules: [uniqueKeys] });
    // FIXED: a pattern with two wildcards is refused as malformed, and no family is made of it.
    // Review 8: the refused family's members may still collide, so nothing is proved
    const problem =
      "the key pattern cell:*/* in the scope ed has 2 wildcards, and a family pattern has exactly one";
    expect(findings.map((f) => `${f.status} ${f.rule}: ${f.message}`)).toEqual([
      `violated well-formed: ${problem}`,
      `unverified uk: 2 node keys are unique within their scopes, but ${problem}`,
    ]);
  });

  it("E5 an opaque enabled rule takes a node two families can name as its own", () => {
    const K = kind("E5K");
    const all = state("e5.all", setOf(ref(K)));
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addCommand({ id: "a", name: "A", opaque: true, reads: [] });
    model.addCommand({ id: "b", name: "B", opaque: true, reads: [] });
    model.addFamily({ scope: "ed", pattern: "item:*", roles: [], members: all, command: "a" });
    model.addFamily({ scope: "ed", pattern: "item:K/*", roles: [], members: all, command: "b" });
    const snapshot: Snapshot = {
      values    : new Map([[all, new Set(["x"])]]),
      commands: new Map([
        ["a", { enabled: true }],
        ["b", { enabled: false }],
      ]),
      nodes     : new Map([["ed/item:K/x", { present: true, enabled: false }]]),
      openScopes: ["ed"],
    };
    const enabled: Rule = {
      kind   : "enabled",
      id     : "en",
      why    : "review",
      command: "a",
      when   : always,
      expect : true,
    };
    const findings = check(model, { name: "r", rules: [enabled, uniqueKeys] }, { snapshot });
    // OK: unique-keys says the two families may clash
    expect(one(findings, "uk")?.status).toBe("unverified");
    // FIXED: the node is b's member x as readily as a's member K/x, so its flag is nobody's for
    // certain, and a's own answer is enabled
    expect(one(findings, "en")).toMatchObject({
      status : "unverified",
      message:
        "the node ed/item:K/x fits the family ed/item:* and the family ed/item:K/*, so whether it offers a cannot be said",
    });
  });
});

describe("review 2: waivers", () => {
  it("E6 a waiver judged for no profile", () => {
    const model = new Model();
    model.addScope(scope("ed", "Ed"));
    model.addCommand({
      id      : "a",
      name    : "A",
      opaque  : false,
      reads   : [],
      requires: eq(state("e6.x", bool), true),
    });
    model.waivers.push({ rule: "en", subject: "a", why: "because", profiles: [] });
    const enabled: Rule = {
      kind   : "enabled",
      id     : "en",
      why    : "review",
      command: "a",
      when   : always,
      expect : true,
    };
    // OK: the violation is not waived. FIXED (cosmetic): the note says the waiver was judged for
    // no profile
    expect(one(check(model, { name: "r", rules: [enabled] }), "en")).toMatchObject({
      status : "violated",
      message:
        "not enabled when e6.x = false; a waiver judged for no profile names it, and needs a judgement for desktop input",
    });
  });
});
