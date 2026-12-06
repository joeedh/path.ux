// Review 14: controls-follow-commands against honest and awkward snapshots
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { Model, scope, type CommandState, type NodeState, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { state, type Term } from "../../../scripts/uxmodel/predicate";
import { kind, orderedSet, ref } from "../../../scripts/uxmodel/types";

const Layer = kind("R14FLayer");
const layers = state("r14f.layers", orderedSet(ref(Layer)));

function build(ghost = true): Model {
  const m = new Model();
  m.addTerm(layers);
  m.addScope(scope("ed", "ed"));
  m.addScope(scope("menu", "menu", "popup", "ed"));
  m.addScope(scope("other", "other"));
  m.addCommand({ id: "save", name: "Save", opaque: false, reads: [] });
  m.addCommand({ id: "pick", name: "Pick", opaque: false, reads: [] });
  m.addNode({ scope: "ed", key: "cmd:save", roles: ["tool-button"], command: "save" });
  m.addNode({ scope: "ed", key: "cmd:save#2", roles: ["tool-button"], command: "save" });
  m.addNode({ scope: "ed", key: "open:menu", roles: ["opener"], opens: "menu" });
  m.addNode({ scope: "menu", key: "cmd:save", roles: ["menu-row"], command: "save" });
  m.addNode({ scope: "other", key: "cmd:save", roles: ["tool-button"], command: "save" });
  if (ghost) m.addNode({ scope: "ed", key: "cmd:ghost", roles: ["tool-button"], command: "ghost" });
  m.addFamily({ scope: "ed", pattern: "item:Layer/*", roles: ["row"], members: layers, command: "pick" });
  return m;
}

const rules: Rule[] = [{ kind: "controls-follow-commands", id: "cf", why: "" }];
const shot = (
  nodes: [string, NodeState][],
  commands: [string, CommandState][],
  openScopes = ["ed", "other"]
): Snapshot => ({
  values    : new Map<Term, unknown>([[layers, [1, 2]]]),
  commands  : new Map(commands),
  nodes     : new Map(nodes),
  openScopes,
});
const run = (m: Model, s: Snapshot) =>
  check(m, rulesFor(m, "t", rules), { snapshot: s })
    .filter((f: Finding) => f.rule === "cf")
    .map((f) => `${f.status} ${f.subject}: ${f.message}`)
    .sort();
const readBack = (m: Model, s: Snapshot) => {
  const schema = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), { protocols: [], terms: [layers] });
  const json = JSON.parse(JSON.stringify(snapshotToJSON(s))) as SnapshotJSON;
  return { model: schema.model, snapshot: snapshotFromJSON(json, schema) };
};
const refuses: [string, CommandState] = ["save", { enabled: false, refusal: "nothing to save" }];
const runs: [string, CommandState] = ["save", { enabled: true }];

describe("review 14: controls-follow-commands", () => {
  it("a control recorded absent, with a stale enabled flag, is not compared", () => {
    const out = run(build(), shot([["ed/cmd:save", { present: false, enabled: true }]], [refuses]));
    console.log(out);
    expect(out.find((l) => l.includes(" ed/cmd:save:"))).toMatch(/^unverified/);
  });

  it("a menu row recorded in a popup the snapshot does not name as open is not compared", () => {
    // a host that rebuilds a menu on opening leaves the closed menu's flags stale
    const s = shot(
      [
        ["ed/cmd:save", { present: true, enabled: false }],
        ["menu/cmd:save", { present: true, enabled: true }],
      ],
      [refuses]
    );
    const out = run(build(), s);
    console.log("closed popup", out);
    const presence = check(build(), rulesFor(build(), "t", []), { snapshot: s })
      .filter((f) => f.rule === "conformance.presence")
      .map((f) => `${f.status}: ${f.message}`);
    console.log("presence on the same snapshot", presence);
    expect(out.find((l) => l.includes(" menu/cmd:save:"))).not.toMatch(/^violated/);
  });

  it("one command with a button, a second copy, and a copy in another scope", () => {
    const s = shot(
      [
        ["ed/cmd:save", { present: true, enabled: false }],
        ["ed/cmd:save#2", { present: true, enabled: false }],
        ["other/cmd:save", { present: false, enabled: true }],
      ],
      [refuses]
    );
    const out = run(build(), s);
    console.log("copies", out);
    expect(out.filter((l) => l.startsWith("observed"))).toHaveLength(2);
    expect(out.filter((l) => l.startsWith("violated"))).toEqual([]);
    const back = readBack(build(false), s);
    expect(run(back.model, back.snapshot)).toEqual(run(build(false), s));
  });

  it("a control whose command the model does not know", () => {
    const out = run(build(), shot([["ed/cmd:ghost", { present: true, enabled: true }]], [runs]));
    console.log("ghost", out);
    expect(out.find((l) => l.includes("ed/cmd:ghost"))).toMatch(/^unverified/);
  });

  it("a command refused with no refusal text", () => {
    const s = shot([["ed/cmd:save", { present: true, enabled: true }]], [["save", { enabled: false }]]);
    const out = run(build(), s);
    console.log("no text", out);
    expect(out.find((l) => l.includes(" ed/cmd:save:"))).toMatch(/^violated .*refuses$/);
    const back = readBack(build(false), s);
    expect(run(back.model, back.snapshot)).toEqual(run(build(false), s));
  });

  it("observed is never given where nothing was compared", () => {
    const out = run(build(), shot([], [runs, ["pick", { enabled: true }]]));
    console.log("empty", out);
    expect(out.filter((l) => l.startsWith("observed"))).toEqual([]);
  });

  it("a family whose command refuses one member only (the active layer's row greyed)", () => {
    // the model cannot say the answer varies by member; one answer is recorded for pick
    const s = shot(
      [
        ["ed/item:Layer/1", { present: true, enabled: false }],
        ["ed/item:Layer/2", { present: true, enabled: true }],
      ],
      [runs, ["pick", { enabled: true }]]
    );
    const out = run(build(), s);
    console.log("per member", out);
    const back = readBack(build(false), s);
    expect(run(back.model, back.snapshot)).toEqual(run(build(false), s));
    expect(out.find((l) => l.includes("Layer/1:"))).not.toMatch(/^violated/);
  });

  it("a control that fits a node and a family pattern", () => {
    const m = build();
    m.addNode({ scope: "ed", key: "item:Layer/1", roles: ["row"], command: "save" });
    const s = shot([["ed/item:Layer/1", { present: true, enabled: true }]], [refuses, ["pick", { enabled: true }]]);
    const out = run(m, s);
    console.log("node and family", out);
    expect(out.filter((l) => l.includes("ed/item:Layer/1:"))).toEqual([
      expect.stringMatching(/^unverified/),
    ]);
  });
});
