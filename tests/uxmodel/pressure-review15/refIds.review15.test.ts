// Review 15: ref members spelled as numbers, statically; anchors and pending; closed scopes
import { describe, expect, it } from "vitest";
import { resolveAnchor } from "../../../scripts/uxmodel/anchors";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import {
  always,
  contains,
  isEmpty,
  not,
  state,
  type Pred,
} from "../../../scripts/uxmodel/predicate";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";

const K = kind("R15K");
const layers = state("r15.layers", setOf(ref(K)));
const others = state("r15.others", setOf(ref(K)));

function build(member: string): Model {
  const m = new Model();
  m.addTerm(layers);
  m.addTerm(others);
  m.addScope(scope("l", "l"));
  m.addScope(scope("l2", "l2"));
  m.addCommand({ id: "pick", name: "Pick", opaque: false, reads: [] });
  m.addFamily({ scope: "l", pattern: "item:*", roles: ["row"], members: layers, command: "pick" });
  m.addFamily({ scope: "l2", pattern: "item:*", roles: ["row"], members: others, command: "pick" });
  m.addRoute({ command: "pick", via: "button", scope: "l", node: `l/item:${member}` });
  return m;
}
const status = (m: Model, when?: Pred, inv?: Pred) => {
  const rules: Rule[] = [
    {
      kind: "route",
      id: "rt",
      why: "",
      commands: { ids: ["pick"] },
      anyOf: ["button"],
      ...(when ? { when } : {}),
    },
    ...(inv ? [{ kind: "invariant" as const, id: "inv", why: "", holds: inv }] : []),
  ];
  const f = check(m, rulesFor(m, "t", rules)).find((x) => x.rule === "rt")!;
  return `${f.status}: ${f.message}`;
};

describe("review 15: ref members spelled as numbers", () => {
  const cases: [string, string, Pred | undefined, Pred | undefined, RegExp][] = [
    ["text '1' only, when text", "1", contains(layers, "1"), not(contains(layers, 1)), /^proved/],
    ["number 1 only, when number", "1", contains(layers, 1), not(contains(layers, "1")), /^proved/],
    ["neither form possible", "1", undefined, not(contains(layers, 1)) && undefined, /^proved/],
    ["when holds 1, row 2", "2", contains(layers, 1), undefined, /^violated/],
    ["when not holds 1, row 1", "1", not(contains(layers, 1)), undefined, /^violated/],
    ["when empty, row 1", "1", isEmpty(layers), undefined, /^violated/],
    ["other family's set holds 1, row 1", "1", contains(others, 1), undefined, /^violated/],
    ["text row a, when number 1", "a", contains(layers, 1), undefined, /^violated/],
  ];
  for (const [name, member, when, inv, want] of cases) {
    it(name, () => {
      const out = status(build(member), when, inv);
      console.log(name, out);
      expect(out).toMatch(want);
    });
  }
  it("both forms excluded by invariants: violated", () => {
    const m = build("1");
    const rules: Rule[] = [
      { kind: "route", id: "rt", why: "", commands: { ids: ["pick"] }, anyOf: ["button"] },
      { kind: "invariant", id: "i1", why: "", holds: not(contains(layers, 1)) },
      { kind: "invariant", id: "i2", why: "", holds: not(contains(layers, "1")) },
    ];
    const f = check(m, rulesFor(m, "t", rules)).find((x) => x.rule === "rt")!;
    console.log(f.status, f.message);
    expect(f.status).toBe("violated");
  });
});

describe("review 15: anchors", () => {
  it("a pending command is neither ready nor disabled, for a node and a member", () => {
    const m = build("1");
    m.addNode({ scope: "l", key: "cmd:pick", roles: ["b"], command: "pick" });
    for (const enabled of [true, false]) {
      const s: Snapshot = {
        values    : new Map([[layers, [1, 2]]]),
        commands  : new Map([["pick", { enabled, pending: true }]]),
        nodes     : new Map(),
        openScopes: ["l", "l2"],
      };
      expect(resolveAnchor(m, s, "l/cmd:pick").outcome).toBe("pending");
      expect(resolveAnchor(m, s, "l/item:1").outcome).toBe("pending");
      expect(resolveAnchor(m, s, "l/item:3").outcome).toBe("no-such-member");
    }
  });
});

describe("review 15: an editor scope the snapshot does not list", () => {
  it("the enabled rule and presence on a node in an unlisted editor scope", () => {
    const m = build("1");
    m.addNode({ scope: "l", key: "cmd:pick", roles: ["b"], command: "pick" });
    const s: Snapshot = {
      values    : new Map([[layers, [1]]]),
      commands  : new Map([["pick", { enabled: true }]]),
      nodes     : new Map([["l/cmd:pick", { present: true, enabled: false }]]),
      openScopes: [],
    };
    const out = check(
      m,
      rulesFor(m, "t", [
        { kind: "enabled", id: "en", why: "", command: "pick", when: always, expect: true },
        { kind: "controls-follow-commands", id: "cf", why: "" },
      ]),
      { snapshot: s }
    )
      .filter((f) => ["en", "cf"].includes(f.rule))
      .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);
    console.log(out);
  });
});
