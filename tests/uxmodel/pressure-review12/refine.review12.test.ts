// Review 12, C/D: restated nodes and machines, member ids, read-back
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { eq, state, type Term } from "../../../scripts/uxmodel/predicate";
import { bool, num, setOf, str } from "../../../scripts/uxmodel/types";

const all = (out: readonly Finding[]) =>
  out.map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message} [${(f.given ?? []).join(",")}]`);
const readBack = (m: Model, terms: Term[]) =>
  schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), { protocols: [], terms }).model;

const a = state("r12f.a", bool);
const b = state("r12f.b", bool);

function base(): Model {
  const m = new Model();
  m.addTerm(a);
  m.addTerm(b);
  m.addScope(scope("ed", "ed"));
  m.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
  return m;
}
const rules: Rule[] = [
  { kind: "unique-keys", id: "uk", why: "" },
  { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["button"] },
];
const run = (m: Model, snapshot?: Snapshot) =>
  all(check(m, rulesFor(m, "t", rules), snapshot ? { snapshot } : {}));

describe("review 12: restated nodes", () => {
  const node = { scope: "ed", key: "cmd:go", roles: ["tool-button"], command: "go" };
  const withRoute = (m: Model) => {
    m.addRoute({ command: "go", via: "button", scope: "ed", node: "ed/cmd:go" });
    return m;
  };

  // addNode places a control, so a second placement under one key is a second control: equal,
  // or adding only a field whose absence says nothing, it is a repeated key. Declarations that
  // merge (commands, machines and the rest, through `declare`) are restated below with addMachine
  it("restated with a subject: the same repeated key as an identical restatement", () => {
    const m = base();
    m.addNode(node);
    m.addNode({ ...node, subject: "doc" });
    withRoute(m);
    const out = run(m);
    expect(m.problems).toEqual([]);
    expect(out.filter((l) => / violated /.test(l))).toEqual([
      "uk violated nodes: the key cmd:go appears twice in the scope ed []",
    ]);
    expect(m.nodes.get("ed/cmd:go")?.subject).toBe("doc");
    expect(run(readBack(m, [a, b]))).toEqual(out);
  });

  it("restated identically", () => {
    const m = base();
    m.addNode(node);
    m.addNode({ ...node });
    withRoute(m);
    expect(run(m).filter((l) => / violated /.test(l))).toEqual([
      "uk violated nodes: the key cmd:go appears twice in the scope ed []",
    ]);
  });

  it("restated with a different label: problem names both; route not withdrawn needlessly?", () => {
    const m = base();
    m.addNode({ ...node, label: "A" });
    m.addNode({ ...node, label: "B" });
    withRoute(m);
    const out = run(m);
    console.log("label", out);
  });

  it("restated with a different presence: the conflict writes predicates", () => {
    const m = base();
    m.addNode({ ...node, present: eq(a, true) });
    m.addNode({ ...node, present: eq(b, true) });
    withRoute(m);
    console.log("present", run(m));
  });

  it("the snapshot refuting a node's presence does not withdraw unique-keys", () => {
    const m = base();
    m.addNode({ ...node, present: eq(a, true) });
    withRoute(m);
    const snapshot: Snapshot = {
      values    : new Map([[a, false]]),
      commands  : new Map(),
      nodes     : new Map([["ed/cmd:go", { present: true, enabled: true }]]),
      openScopes: ["ed"],
    };
    const out = run(m, snapshot);
    console.log("evidence", out);
    expect(out.find((l) => l.startsWith("uk"))).toMatch(/^uk proved/);
  });
});

describe("review 12: restated machines", () => {
  const rows = [
    row("idle", "press", "idle", { does: "h1" }),
    row("idle", "release", "idle", { does: "h2" }),
  ];

  it("a second declaration adds one handler's writes", () => {
    const m = base();
    m.addMachine(machine("k", "idle", rows, undefined, { h1: [a] }));
    m.addMachine(machine("k", "idle", rows, undefined, { h1: [a], h2: [b] }));
    console.log("writes", m.problems, m.machines.get("k")?.writes);
    expect(m.problems).toEqual([]);
    expect(Object.keys(m.machines.get("k")?.writes ?? {})).toEqual(["h1", "h2"]);
  });

  it("a second declaration leaves out a handler the first had: kept", () => {
    const m = base();
    m.addMachine(machine("k", "idle", rows, undefined, { h1: [a], h2: [b] }));
    m.addMachine(machine("k", "idle", rows, undefined, { h2: [b] }));
    expect(m.problems).toEqual([]);
    expect(Object.keys(m.machines.get("k")?.writes ?? {}).sort()).toEqual(["h1", "h2"]);
  });

  it("a handler named like a condition field, written differently twice", () => {
    const m = base();
    const r = [row("idle", "press", "idle", { does: "when" })];
    m.addMachine(machine("k", "idle", r, undefined, { when: [a] }));
    m.addMachine(machine("k", "idle", r, undefined, { when: [b] }));
    console.log("when-handler", m.problems);
  });

  it("a handler named `present` with writes [] then [a]", () => {
    const m = base();
    const r = [row("idle", "press", "idle", { does: "present" })];
    m.addMachine(machine("k", "idle", r, undefined, { present: [] }));
    m.addMachine(machine("k", "idle", r, undefined, { present: [a] }));
    console.log("present-handler", m.problems);
  });
});

describe("review 12: member ids", () => {
  const go = (type: ReturnType<typeof setOf>, member: string, path: string) => {
    const set = state(path, type);
    const m = base();
    m.addTerm(set);
    m.addFamily({ scope: "ed", pattern: "item:*", roles: ["item"], members: set, command: "go" });
    m.addRoute({ command: "go", via: "button", scope: "ed", node: `ed/item:${member}` });
    const out = run(m).filter((l) => l.startsWith("rt"));
    return { out, back: run(readBack(m, [a, b, set])).filter((l) => l.startsWith("rt")) };
  };
  for (const [type, member, name] of [
    [setOf(num), "1", "num1"],
    [setOf(num), "2", "num2"],
    [setOf(num), "-1", "numneg"],
    [setOf(num), "0.5", "numhalf"],
    [setOf(num), "01", "num01"],
    [setOf(str), "01", "str01"],
    [setOf(str), "1", "str1"],
  ] as const) {
    it(`${name}: member ${member}`, () => {
      const { out, back } = go(type, member, `r12f.${name}`);
      console.log(name, out);
      expect(back).toEqual(out);
      expect(out[0]).not.toMatch(/ violated /);
      if (name !== "num01") {
        expect(out[0]).toMatch(/^rt proved/);
      }
    });
  }
});
