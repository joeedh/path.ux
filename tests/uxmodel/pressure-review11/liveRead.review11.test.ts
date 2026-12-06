// Review 11, E: a model with presence conditions and its JSON read-back give the same findings
import { describe, expect, it } from "vitest";
import { check, rulesFor, type RuleSet } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { contains, eq, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, num, orderedSet, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { makeApp } from "./honestApp";

function readBack(model: Model): Model {
  return schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), {
    protocols: [],
    terms    : [],
  }).model;
}
const findings = (model: Model, rules: (m: Model) => RuleSet) =>
  check(model, rules(model))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message} [${(f.given ?? []).join(",")}]`)
    .sort();

const extra = (ids: readonly string[]): Rule[] => [
  { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 4 },
  { kind: "max-controls", id: "mc-menu", why: "", role: "menu-row", max: 2 },
  { kind: "route", id: "rt-button", why: "", commands: { ids: [...ids] }, anyOf: ["button"] },
  { kind: "route", id: "rt-menu", why: "", commands: { ids: [...ids] }, anyOf: ["menu"] },
  { kind: "unique-keys", id: "uk", why: "" },
];

describe("review 11 E: live and read back", () => {
  it("the honest presence app", () => {
    const { app, commands } = makeApp();
    const rules = (m: Model) =>
      rulesFor(m, "t", [...houseRules, ...extra(commands.map((c) => c.id))]);
    expect(findings(readBack(app.model), rules)).toEqual(findings(app.model, rules));
  });

  for (const [name, type] of [
    ["number", setOf(num)],
    ["ordered", orderedSet(ref(kind("R11LK")))],
    ["bool", setOf(bool)],
  ] as const) {
    it(`a ${name} family with a member route and a clashing node`, () => {
      const set = state(`r11l.${name}`, type);
      const K = kind(`R11L${name}`);
      const Pick = tool({ id: `r11l.${name}.pick`, name: "Pick", run: () => {} });
      const mode = state(`r11l.${name}.mode`, enumOf(`R11L${name}Mode`, "edit", "view"));
      const app = appOf(
        null,
        new Probe<null>("a", [], (ux) => {
          ux.state(set, () => new Set());
          ux.state(mode, () => "edit");
          ux.items(K, set, Pick, { present: eq(mode, "edit") });
        })
      );
      const member = name === "bool" ? "true" : "1";
      app.model.addRoute({
        command: Pick.id,
        via    : "button",
        scope  : "a",
        node   : `a/item:${K.name}/${member}`,
      });
      app.model.addNode({
        scope  : "a",
        key    : `item:${K.name}/${member}`,
        roles  : ["x"],
        command: Pick.id,
      });
      const rules = (m: Model) =>
        rulesFor(m, "t", [
          ...extra([Pick.id]),
          {
            kind    : "route",
            id      : "rt-when",
            why     : "",
            commands: { ids: [Pick.id] },
            anyOf   : ["button"],
            when:
              name === "number"
                ? contains(m.terms.get(set.path)!, 1)
                : eq(m.terms.get(mode.path)!, "edit"),
          },
        ]);
      expect(findings(readBack(app.model), rules)).toEqual(findings(app.model, rules));
    });
  }

  for (const conditional of [true, false])
    it(`a ${conditional ? "conditional" : "plain"} surface and a gesture route with no node`, () => {
      const mode = state("r11l.s.mode", enumOf("R11LSMode", "edit", "view"));
      const model = new Model();
      model.addScope(scope("a", "a"));
      model.addTerm(mode);
      model.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
      model.addNode({
        scope: "a",
        key  : "surface:s",
        roles: ["pointer-surface"],
        ...(conditional ? { present: eq(mode, "view") } : {}),
      });
      model.addMachine(
        machine("m", "idle", [row("idle", "press", "idle", { command: "go" })], eq(mode, "edit"))
      );
      model.setSurface({ node: "a/surface:s", scope: "a", machines: ["m"], rawHandlers: 0 });
      model.addRoute({ command: "go", via: "gesture", scope: "a", machine: "m" });
      const rules = (m: Model) =>
        rulesFor(m, "t", [
          { kind: "press-covered", id: "pc", why: "", within: eq(m.terms.get(mode.path)!, "view") },
          { kind: "route", id: "rt", why: "", commands: { ids: ["go"] }, anyOf: ["gesture"] },
        ]);
      const live = findings(model, rules);
      console.log(live.filter((s) => /^(pc|rt|well)/.test(s)));
      expect(findings(readBack(model), rules)).toEqual(live);
    });
});
