// Records a snapshot leaves stale, a family's one answer, and member ids by spelling in anchors
import { describe, expect, it } from "vitest";
import { resolveAnchor } from "../../../scripts/uxmodel/anchors";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  Model,
  scope,
  type NodeState,
  type Rule,
  type Snapshot,
} from "../../../scripts/uxmodel/model";
import { always, contains, state, type Term } from "../../../scripts/uxmodel/predicate";
import { kind, orderedSet, ref, setOf } from "../../../scripts/uxmodel/types";

const layers = state("sm.layers", orderedSet(ref(kind("SmLayer"))));

function build(): Model {
  const m = new Model();
  m.addTerm(layers);
  m.addScope(scope("ed", "ed"));
  m.addScope(scope("menu", "menu", "popup", "ed"));
  m.addCommand({ id: "save", name: "Save", opaque: true, reads: [] });
  m.addCommand({ id: "pick", name: "Pick", opaque: true, reads: [] });
  m.addNode({ scope: "ed", key: "open:menu", roles: ["opener"], opens: "menu" });
  m.addNode({ scope: "menu", key: "cmd:save", roles: ["menu-row"], command: "save" });
  m.addFamily({ scope: "ed", pattern: "item:*", roles: ["row"], members: layers, command: "pick" });
  return m;
}

const shot = (
  nodes: [string, NodeState][],
  commands: Snapshot["commands"],
  openScopes = ["ed"]
): Snapshot => ({
  values: new Map<Term, unknown>([[layers, [1, 2]]]),
  commands,
  nodes: new Map(nodes),
  openScopes,
});
const run = (m: Model, rules: Rule[], s: Snapshot, id: string) =>
  check(m, rulesFor(m, "t", rules), { snapshot: s })
    .filter((f: Finding) => f.rule === id)
    .map((f) => `${f.status} ${f.subject}: ${f.message}`);

describe("controls-follow-commands", () => {
  const follow: Rule[] = [{ kind: "controls-follow-commands", id: "cf", why: "" }];

  it("does not compare a family member with the family's one answer", () => {
    const s = shot(
      [
        ["ed/item:1", { present: true, enabled: false }],
        ["ed/item:2", { present: true, enabled: true }],
      ],
      new Map([["pick", { enabled: true }]])
    );
    expect(run(build(), follow, s, "cf").filter((l) => l.includes("ed/item:"))).toEqual([
      "unverified ed/item:1: never compared with pick: the snapshot records the answer of pick for the family, not for this member",
      "unverified ed/item:2: never compared with pick: the snapshot records the answer of pick for the family, not for this member",
    ]);
  });

  it("does not compare a control in a scope the snapshot does not name as open", () => {
    const s = shot(
      [["menu/cmd:save", { present: true, enabled: true }]],
      new Map([["save", { enabled: false }]])
    );
    expect(run(build(), follow, s, "cf").find((l) => l.includes("menu/cmd:save"))).toBe(
      "unverified menu/cmd:save: never compared with save: the snapshot lists it in a scope it does not name as open"
    );
    const open = shot([...s.nodes], s.commands, ["ed", "menu"]);
    expect(run(build(), follow, open, "cf").find((l) => l.includes("menu/cmd:save"))).toMatch(
      /^violated /
    );
  });
});

describe("the enabled rule", () => {
  const enabled: Rule[] = [
    { kind: "enabled", id: "en", why: "", command: "save", when: always, expect: true },
  ];

  it("reads no flag from a scope the snapshot does not name as open", () => {
    const nodes: [string, NodeState][] = [["menu/cmd:save", { present: true, enabled: false }]];
    const commands = new Map([["save", { enabled: true }]]);
    expect(run(build(), enabled, shot(nodes, commands), "en")[0]).toMatch(/^observed /);
    expect(run(build(), enabled, shot(nodes, commands, ["ed", "menu"]), "en")[0]).toMatch(
      /^violated /
    );
  });
});

describe("resolveAnchor", () => {
  it("says a pending command's control is pending, not ready or disabled", () => {
    const s = shot([], new Map([["save", { enabled: false, pending: true }]]), ["ed", "menu"]);
    expect(resolveAnchor(build(), s, "menu/cmd:save")).toEqual({
      outcome: "pending",
      node   : "menu/cmd:save",
    });
  });

  it("finds a member by its spelling in a set recorded as a list", () => {
    const s = shot([], new Map([["pick", { enabled: true }]]));
    expect(resolveAnchor(build(), s, "ed/item:1").outcome).toBe("ready");
    expect(resolveAnchor(build(), s, "ed/item:3").outcome).toBe("no-such-member");
  });
});

describe("a ref member spelled as a number, statically", () => {
  it("is held whichever of 1 and '1' the rule names", () => {
    const members = state("sm.refs", setOf(ref(kind("SmRef"))));
    const m = new Model();
    m.addScope(scope("l", "l"));
    m.addTerm(members);
    m.addCommand({ id: "pick", name: "Pick", opaque: false, reads: [] });
    m.addFamily({ scope: "l", pattern: "item:*", roles: ["row"], members, command: "pick" });
    m.addRoute({ command: "pick", via: "button", scope: "l", node: "l/item:1" });
    const route = (value: string | number): Rule[] => [
      {
        kind    : "route",
        id      : "rt",
        why     : "",
        commands: { ids: ["pick"] },
        anyOf   : ["button"],
        when    : contains(members, value),
      },
    ];
    expect(check(m, rulesFor(m, "t", route(1))).find((f) => f.rule === "rt")?.status).toBe(
      "proved"
    );
    expect(check(m, rulesFor(m, "t", route("1"))).find((f) => f.rule === "rt")?.status).toBe(
      "proved"
    );
  });
});
