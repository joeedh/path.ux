// Review 13: one answer per question, whichever way the row is declared, and none reads requires
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { and, eq, never, not, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";

const a = state("r13.a", bool);
const b = state("r13.b", bool);
const c = state("r13.c", bool);

type Shape = "always" | "conditional" | "behind-opener" | "both";

/** go is reachable by one menu row; requires a = true when `refused` is set. */
function build(shape: Shape, requires?: Pred): Model {
  const m = new Model();
  [a, b, c].forEach((t) => m.addTerm(t));
  m.addScope(scope("ed", "ed"));
  m.addScope(scope("p", "p", "popup", "ed"));
  m.addCommand({ id: "go", name: "Go", opaque: false, reads: [], requires });
  const opener = shape === "behind-opener" || shape === "both" ? eq(b, true) : undefined;
  m.addNode({
    scope: "ed",
    key: "open:p",
    roles: ["o"],
    opens: "p",
    ...(opener ? { present: opener } : {}),
  });
  const row = shape === "conditional" || shape === "both" ? eq(b, true) : undefined;
  m.addNode({
    scope: "p",
    key: "cmd:go",
    roles: ["menu-row"],
    command: "go",
    ...(row ? { present: row } : {}),
  });
  m.addRoute({ command: "go", via: "menu", scope: "p", node: "p/cmd:go" });
  return m;
}

const status = (m: Model, when?: Pred, snapshot?: Snapshot) => {
  const rules: Rule[] = [
    {
      kind: "route",
      id: "rt",
      why: "",
      commands: { ids: ["go"] },
      anyOf: ["menu"],
      ...(when ? { when } : {}),
    },
  ];
  const f = check(m, rulesFor(m, "t", rules), snapshot ? { snapshot } : {}).find(
    (x: Finding) => x.rule === "rt"
  )!;
  return `${f.status} [${(f.given ?? []).join(",")}]`;
};

const whens: [string, Pred | undefined][] = [
  ["none", undefined],
  ["b", eq(b, true)],
  ["b and not a", and(eq(b, true), eq(a, false))],
  ["unsat", and(eq(c, true), not(eq(c, true)))],
  ["not b", eq(b, false)],
];
const shapes: Shape[] = ["always", "conditional", "behind-opener", "both"];

describe("review 13: route matrix", () => {
  it("requires never changes a result or a given", () => {
    const table: string[] = [];
    for (const shape of shapes) {
      for (const [name, when] of whens) {
        const plain = status(build(shape), when);
        const refused = status(build(shape, eq(a, true)), when);
        const contra = status(build(shape, never), when);
        table.push(`${shape} / ${name}: ${plain} | ${refused} | ${contra}`);
        expect([refused, contra]).toEqual([plain, plain]);
        const back = build(shape, eq(a, true));
        const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(back))), {
          protocols: [],
          terms    : [a, b, c],
        }).model;
        expect(status(read, when)).toEqual(refused);
      }
    }
    console.log(table.join("\n"));
  });

  it("an unsatisfiable `when` is proved for every shape", () => {
    for (const shape of shapes) {
      expect(status(build(shape), whens[3]![1])).toMatch(/^proved/);
    }
  });

  it("evidence that breaks requires withdraws nothing", () => {
    const m = build("conditional", eq(a, true));
    const snapshot: Snapshot = {
      values: new Map([
        [a, false],
        [b, true],
        [c, false],
      ]),
      commands  : new Map([["go", { enabled: true }]]) as never,
      nodes     : new Map([["p/cmd:go", { present: true, enabled: true }]]),
      openScopes: ["ed", "p"],
    };
    const out = check(
      m,
      rulesFor(m, "t", [
        { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["menu"] },
      ]),
      { snapshot }
    ).map((f) => `${f.rule} ${f.status}: ${f.message}`);
    console.log(out);
    expect(out.find((l) => l.startsWith("rt"))).toMatch(/^rt proved/);
  });
});
