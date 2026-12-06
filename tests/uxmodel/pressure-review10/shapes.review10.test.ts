// Review 10, C and D: honest shapes, refinement, and live against read-back with presence
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaCode } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Model, type Rule } from "../../../scripts/uxmodel/model";
import { and, eq, fact, isEmpty, nonEmpty, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 10 C1: one tool placed twice on a toolbar, the second only in some states", () => {
  it("is a problem of the node's own, which withdraws unique-keys rather than violating it", () => {
    const mode = state("r10h.mode", enumOf("R10HMode", "edit", "view"));
    const Save = tool({ id: "r10h.save", name: "Save", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar()
          .tool(Save)
          .tool(Save, { present: eq(mode, "edit") });
      })
    );
    const rules: Rule[] = [
      { kind: "unique-keys", id: "uk", why: "" },
      { kind: "route", id: "rt", why: "", commands: { ids: [Save.id] }, anyOf: ["button"] },
    ];
    const out = check(app.model, rulesFor(app.model, "t", rules));
    // two unequal placements under one key are a fault in the node's declaration, named in full
    expect(pick(out, ["uk"])[0]).toMatch(
      /^uk unverified: .*the node a\/cmd:r10h.save is declared twice/
    );
    expect(pick(out, ["well-formed"])[0]).toMatch(
      /present is absent in the first and r10h.mode = edit/
    );
    // and the unconditional first placement is gone: the button now exists only in edit mode
    expect(app.model.nodes.get(`a/cmd:${Save.id}`)?.present).toBeUndefined();
  });
});

describe("review 10 C2: a second declaration that adds requires", () => {
  it("turns an always-available command into a conditional one with no problem", () => {
    const flag = state("r10i.flag", bool);
    const app = appOf(null, new Probe<null>("a", [], () => {}));
    app.model.addCommand({ id: "r10i.c", name: "C", reads: [], opaque: false });
    app.model.addCommand({
      id      : "r10i.c",
      name    : "C",
      reads   : [],
      opaque  : false,
      requires: eq(flag, true),
    });
    // absent requires means always; the two declarations disagree
    expect(app.model.problems).not.toEqual([]);
  });
});

const code: SchemaCode = { protocols: [], terms: [] };
const findings = (model: Model, rules: readonly Rule[]) =>
  check(model, rulesFor(model, "t", rules))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`)
    .sort();
const readBack = (model: Model) =>
  schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), code).model;

describe("review 10 D: live and read back with presence", () => {
  const Item = kind("R10JItem");
  const rows = state("r10j.rows", setOf(ref(Item)));
  const layer = state("r10j.layer", optional(ref(kind("R10JLayer"))), { none: -1 });
  const mode = state("r10j.mode", enumOf("R10JMode", "edit", "view"));
  const Pick = tool({ id: "r10j.pick", name: "Pick", run: () => {} });
  const Save = tool({
    id      : "r10j.save",
    name    : "Save",
    requires: nonEmpty(layer),
    reads   : [layer],
    run     : () => {},
  });
  const Draw = tool({ id: "r10j.draw", name: "Draw", run: () => {} });
  const btn = fact("r10j.button", enumOf("R10JButton", "left", "right"));
  const make = () =>
    appOf(
      null,
      new Probe<null>("a", [keymap("a.k", [["S", Save]], eq(mode, "edit"))], (ux) => {
        ux.state(rows, () => new Set(["r1"]));
        ux.state(layer, () => -1);
        ux.state(mode, () => "edit");
        ux.items(Item, rows, Pick, { present: eq(mode, "view") });
        ux.toolbar()
          .tool(Save, { present: nonEmpty(layer) })
          .tool(Draw, { present: and(eq(mode, "edit"), isEmpty(layer)) });
        ux.menu("more", "More").tool(Draw, { present: not(eq(mode, "edit")) });
        ux.surface("v", {
          facts   : () => new Map([[btn, "left"]]),
          machines: [
            [
              machine("r10j.m", "idle", [
                row("idle", "press", "idle", { when: eq(btn, "left"), command: Draw.id }),
              ]),
              {},
            ],
          ],
        });
      })
    );
  const rules: Rule[] = [
    ...houseRules,
    { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 1 },
    {
      kind    : "route",
      id      : "rt1",
      why     : "",
      commands: { ids: [Pick.id, Save.id, Draw.id] },
      anyOf   : ["button", "menu"],
    },
    {
      kind    : "route",
      id      : "rt2",
      why     : "",
      commands: { ids: [Draw.id] },
      anyOf   : ["button"],
      when    : eq(mode, "edit"),
    },
    { kind: "route", id: "rt3", why: "", commands: { ids: [Draw.id] }, anyOf: ["gesture"] },
    { kind: "press-covered", id: "pc", why: "", within: eq(btn, "left") } as Rule,
  ];
  const terms = [btn, mode, layer, rows];

  it("gives the same findings for an app with presence conditions", () => {
    const app = make();
    app.model.addRoute({ command: Pick.id, via: "button", scope: "a", node: "a/item:R10JItem/r1" });
    app.model.addRoute({ command: Save.id, via: "search", scope: "a" });
    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms,
    }).model;
    expect(findings(read, rules)).toEqual(findings(app.model, rules));
  });

  it("gives the same findings with a cycle of scope parents", () => {
    const app = make();
    const popup = app.model.scopes.get("a.menu.more")!;
    (app.model.scopes as Map<string, unknown>).set("a", {
      ...app.model.scopes.get("a")!,
      parent: popup.id,
    });
    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms,
    }).model;
    expect(findings(read, rules)).toEqual(findings(app.model, rules));
  });

  it("an honest snapshot and trace of it withdraw nothing", () => {
    const app = make();
    app.click("a/cmd:r10j.draw");
    app.click("a/open:a.menu.more");
    app.click("a.menu.more/cmd:r10j.draw");
    app.click("a/item:R10JItem/r1");
    app.pressKey("S");
    app.pointer("a/surface:v", "press");
    const bare = check(app.model, rulesFor(app.model, "t", rules));
    const out = check(app.model, rulesFor(app.model, "t", rules), {
      trace   : app.trace,
      snapshot: app.snapshot(),
    });
    const key = (f: Finding) => `${f.rule}|${f.subject}`;
    const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
    expect(
      out
        .filter(
          (f) =>
            (f.tier === "static" &&
              f.status === "unverified" &&
              ["proved", "violated"].includes(before.get(key(f)) ?? "")) ||
            (f.rule.startsWith("conformance") && f.status === "violated")
        )
        .map((f) => `${f.rule} ${f.status}: ${f.message}`)
    ).toEqual([]);
  });
});
void readBack;
