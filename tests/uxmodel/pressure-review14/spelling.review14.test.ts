// Review 14: member ids by spelling, static and evidence sides, and valid-state on missing state
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { contains, state, type Term } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, num, optional, ref, setOf, str, type StateType } from "../../../scripts/uxmodel/types";

const lines = (out: readonly Finding[], rules: string[]) =>
  out.filter((f) => rules.includes(f.rule)).map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);

let n = 0;
function fam(type: StateType) {
  const members = state(`r14s.m${n++}`, type);
  const m = new Model();
  m.addScope(scope("l", "l"));
  m.addTerm(members);
  m.addCommand({ id: "pick", name: "Pick", opaque: false, reads: [] });
  m.addFamily({ scope: "l", pattern: "item:*", roles: ["row"], members, command: "pick" });
  return { m, members };
}
const shot = (members: Term, value: unknown, node: string, present = true): Snapshot => ({
  values    : new Map([[members, value]]),
  commands  : new Map(),
  nodes     : new Map([[node, { present, enabled: true }]]),
  openScopes: ["l"],
});
const readBack = (m: Model, terms: Term[], s: Snapshot) => {
  const schema = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), { protocols: [], terms });
  const json = JSON.parse(JSON.stringify(snapshotToJSON(s))) as SnapshotJSON;
  return { model: schema.model, snapshot: snapshotFromJSON(json, schema) };
};

describe("review 14: spelling against evidence", () => {
  const cases: [string, StateType, unknown, string, boolean][] = [
    ["number NaN", setOf(num), new Set([NaN]), "NaN", true],
    ["number Infinity", setOf(num), new Set([Infinity]), "Infinity", true],
    ["number -0 spelled 0", setOf(num), new Set([-0]), "0", true],
    ["number -0 spelled -0", setOf(num), new Set([-0]), "-0", true],
    ["ref 1 and '1'", setOf(ref(kind("R14S1"))), new Set([1, "1"]), "1", true],
    ["ref null", setOf(ref(kind("R14S2"))), new Set([null]), "null", true],
    ["ref object", setOf(ref(kind("R14S3"))), new Set([{ id: 1 }]), "[object Object]", true],
    ["text with slash and star", setOf(str), new Set(["a/b*c"]), "a/b*c", true],
    ["enum", setOf(enumOf("R14SE", "x", "y")), new Set(["x"]), "x", true],
    ["bool", setOf(bool), new Set([true]), "true", true],
    ["no element named, recorded present", setOf(str), new Set(["x"]), "y", true],
    ["no element named, recorded absent", setOf(str), new Set(["x"]), "y", false],
  ];
  for (const [name, type, value, member, present] of cases) {
    it(name, () => {
      const { m, members } = fam(type);
      const node = `l/item:${member}`;
      const s = shot(members, value, node, present);
      const rules: Rule[] = [
        { kind: "route", id: "rt", why: "", commands: { ids: ["pick"] }, anyOf: ["button"] },
        { kind: "valid-state", id: "vs", why: "" },
      ];
      m.addRoute({ command: "pick", via: "button", scope: "l", node });
      const stat = lines(check(m, rulesFor(m, "t", rules)), ["rt"]);
      const live = lines(check(m, rulesFor(m, "t", rules), { snapshot: s }), [
        "conformance.presence",
        "vs",
        "rt",
      ]);
      console.log(name, { stat, live });
      let back: string[] | string;
      try {
        const b = readBack(m, [members], s);
        back = lines(check(b.model, rulesFor(b.model, "t", rules), { snapshot: b.snapshot }), [
          "conformance.presence",
          "vs",
          "rt",
        ]);
      } catch (e) {
        back = `read-back refused: ${(e as Error).message.split("\n")[1] ?? ""}`;
      }
      console.log(name, "back", back);
    });
  }
});

describe("review 14: valid-state", () => {
  const t = state("r14v.t", num);
  const o = state("r14v.o", optional(num));
  const model = () => {
    const m = new Model();
    m.addScope(scope("l", "l"));
    m.addTerm(t);
    m.addTerm(o);
    return m;
  };
  const vs: Rule[] = [{ kind: "valid-state", id: "vs", why: "" }];
  for (const [name, values] of [
    ["both recorded, fitting", new Map<Term, unknown>([[t, 1], [o, undefined]])],
    ["number recorded as text", new Map<Term, unknown>([[t, "1"], [o, 2]])],
    ["number recorded undefined", new Map<Term, unknown>([[t, undefined], [o, 2]])],
    ["optional left out", new Map<Term, unknown>([[t, 1]])],
  ] as const) {
    it(name, () => {
      const m = model();
      const s: Snapshot = { values, commands: new Map(), nodes: new Map(), openScopes: ["l"] };
      const live = lines(check(m, rulesFor(m, "t", vs), { snapshot: s }), ["vs"]);
      let back: string[] | string;
      try {
        const b = readBack(m, [t, o], s);
        back = lines(check(b.model, rulesFor(b.model, "t", vs), { snapshot: b.snapshot }), ["vs"]);
      } catch (e) {
        back = `read-back refused: ${(e as Error).message}`;
      }
      console.log(name, { live, back });
      if (name === "number recorded as text" || name === "number recorded undefined") {
        expect(live.find((l) => l.includes("r14v.t:"))).toMatch(/ violated /);
      }
      if (name === "both recorded, fitting") {
        expect(live.every((l) => / observed /.test(l))).toBe(true);
      }
    });
  }
});
void contains;

describe("review 14: a rule naming a numeric ref id, static side", () => {
  it("route while the layers hold layer 1, its row item:1", () => {
    const { m, members } = fam(setOf(ref(kind("R14SW"))));
    m.addRoute({ command: "pick", via: "button", scope: "l", node: "l/item:1" });
    const rule = (v: string | number): Rule[] => [
      { kind: "route", id: "rt", why: "", commands: { ids: ["pick"] }, anyOf: ["button"], when: contains(members, v) },
    ];
    const asNumber = lines(check(m, rulesFor(m, "t", rule(1))), ["rt"]);
    const asText = lines(check(m, rulesFor(m, "t", rule("1"))), ["rt"]);
    console.log({ asNumber, asText });
    expect(asNumber[0]).not.toMatch(/ violated /);
  });
});
