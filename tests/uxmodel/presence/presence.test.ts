// A control that exists only in some states: routes through it, counts of controls, the evidence
// against its condition, a none value, a family, and a condition the solver cannot decide
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaText } from "../../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { atLeast, eq, isEmpty, nonEmpty, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { type Pred } from "../../../scripts/uxmodel/predicate";
import { appOf, Probe } from "../probe";

const decided = (out: readonly Finding[], rule: string) =>
  out.filter((f) => f.rule === rule).map((f) => `${f.status}: ${f.message}`);

const mode = state("pr.mode", enumOf("PrMode", "edit", "view"));
const Save = tool({ id: "pr.save", name: "Save", run: () => {} });
const route = (when?: Pred): Rule => ({
  kind    : "route",
  id      : "rt",
  why     : "",
  commands: { ids: [Save.id] },
  anyOf   : ["button"],
  ...(when === undefined ? {} : { when }),
});

function saveApp(present = eq(mode, "edit")) {
  const doc = { mode: "edit" };
  const app = appOf(
    doc,
    new Probe<typeof doc>("a", [], (ux) => {
      ux.state(mode, () => doc.mode);
      ux.toolbar().tool(Save, { present });
    })
  );
  return { app, doc };
}

describe("presence: a route through a control", () => {
  it("was proved outright, and is now proved only where the control exists", () => {
    const plain = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save);
      })
    );
    expect(decided(check(plain.model, rulesFor(plain.model, "t", [route()])), "rt")).toEqual([
      "proved: reachable by button",
    ]);
    const { app } = saveApp();
    expect(decided(check(app.model, rulesFor(app.model, "t", [route()])), "rt")).toEqual([
      "proved: reachable by button where pr.mode = edit",
    ]);
  });

  it("is proved under a condition that implies the control's, and refuted under one that does not", () => {
    const { app } = saveApp();
    const run = (rule: Rule) => decided(check(app.model, rulesFor(app.model, "t", [rule])), "rt");
    expect(run(route(eq(mode, "edit")))).toEqual([
      "proved: reachable by button while pr.mode = edit",
    ]);
    expect(run(route(not(eq(mode, "view"))))).toEqual([
      "proved: reachable by button while not pr.mode = view",
    ]);
    expect(run(route(eq(mode, "view")))).toEqual([
      "violated: needs a route by button while pr.mode = view; has none, and 1 route(s) through a control that can be absent there",
    ]);
  });

  it("is never a route when the condition holds in no valid state", () => {
    const { app } = saveApp();
    app.model.guarantee({ kind: "invariant", id: "inv", why: "", holds: eq(mode, "view") });
    const out = check(app.model, rulesFor(app.model, "t", [route()]));
    expect(decided(out, "rt")).toEqual([
      "violated: needs a route by button; has none, and 1 route(s) through a control present in no valid state",
    ]);
  });

  it("is left undecided when the solver cannot decide the condition", () => {
    const many = state("pr.many", setOf(ref(kind("PrItem"))));
    const { app } = saveApp(atLeast(many, 0.5));
    const out = check(app.model, rulesFor(app.model, "t", [route()]));
    expect(decided(out, "rt")).toEqual([
      "unverified: could not decide whether a route by button works; has none",
    ]);
  });
});

describe("presence: max-controls", () => {
  const Cut = tool({ id: "pr.cut", name: "Cut", run: () => {} });
  const Copy = tool({ id: "pr.copy", name: "Copy", run: () => {} });
  const Draw = tool({ id: "pr.draw", name: "Draw", run: () => {} });
  const Erase = tool({ id: "pr.erase", name: "Erase", run: () => {} });
  const rule: Rule = { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 2 };
  const groups = (editing = eq(mode, "edit"), viewing = eq(mode, "view")) =>
    appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar()
          .tool(Cut, { present: editing })
          .tool(Copy, { present: editing })
          .tool(Draw, { present: viewing })
          .tool(Erase, { present: viewing });
      })
    );

  it("counts only controls that can be present together", () => {
    const app = groups();
    expect(decided(check(app.model, rulesFor(app.model, "t", [rule])), "mc")).toEqual([
      "proved: holds 4 control(s) with the role tool-button, and no more than 2 of them can be present together",
    ]);
  });

  it("is violated by a valid state with more present than fit", () => {
    const app = groups(eq(mode, "edit"), not(eq(mode, "view")));
    expect(decided(check(app.model, rulesFor(app.model, "t", [rule])), "mc")).toEqual([
      "violated: holds 4 control(s) with the role tool-button, more than 2 of them can be present together, as with pr.mode = edit, and 2 fit",
    ]);
  });
});

describe("presence: the evidence", () => {
  it("is violated by a snapshot that contradicts the condition, and withdraws the route", () => {
    const { app } = saveApp();
    const shot = app.snapshot();
    expect(shot.nodes.get("a/cmd:pr.save")?.present).toBe(true);
    const nodes = new Map(shot.nodes);
    nodes.set("a/cmd:pr.save", { ...nodes.get("a/cmd:pr.save")!, present: false });
    const out = check(app.model, rulesFor(app.model, "t", [route()]), {
      snapshot: { ...shot, nodes },
    });
    expect(decided(out, "conformance.presence")).toEqual([
      "violated: a/cmd:pr.save is absent in the snapshot, and its condition pr.mode = edit holds there",
    ]);
    expect(decided(out, "rt")).toEqual([
      "unverified: reachable by button where pr.mode = edit, but only given present:a/cmd:pr.save, which the evidence breaks",
    ]);
  });

  it("is observed where a trace agrees with the condition, and the host refuses an absent control", () => {
    const { app, doc } = saveApp();
    expect(app.click("a/cmd:pr.save")).toBe(true);
    doc.mode = "view";
    expect(app.click("a/cmd:pr.save")).toBe(false);
    const out = check(app.model, rulesFor(app.model, "t", []), { trace: app.trace });
    expect(decided(out, "conformance.presence")).toEqual([
      "observed: each control's presence matched its condition, 4 time(s)",
    ]);
  });
});

describe("presence: a condition over a term with a none value", () => {
  it("reads the none value as unset, and is carried by the JSON form", () => {
    // the host holds -1 while no layer is active
    const layer = state("pr.layer", ref(kind("PrLayer")), { none: -1 });
    const { app } = saveApp(nonEmpty(layer));
    const run = (when?: Pred) =>
      decided(check(app.model, rulesFor(app.model, "t", [route(when)])), "rt");
    expect(run()).toEqual(["proved: reachable by button where pr.layer is not empty"]);
    expect(run(eq(layer, -1))).toEqual([
      "violated: needs a route by button while pr.layer = -1; has none, and 1 route(s) through a control that can be absent there",
    ]);
    expect(run(isEmpty(layer))).toEqual([
      "violated: needs a route by button while pr.layer is empty; has none, and 1 route(s) through a control that can be absent there",
    ]);
    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms    : [],
    }).model;
    expect(check(read, rulesFor(read, "t", [])).filter((f) => f.rule === "well-formed")).toEqual(
      []
    );
    expect(schemaText(read)).toContain("present when pr.layer is not empty");
  });
});

describe("presence: a family with a condition", () => {
  it("makes a route through a member conditional, and survives the JSON form", () => {
    const Item = kind("PrRow");
    const rows = state("pr.rows", setOf(ref(Item)));
    const flag = state("pr.flag", bool);
    const Pick = tool({ id: "pr.pick", name: "Pick", run: () => {} });
    const doc = { flag: false };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(rows, () => new Set(["r1"]));
        ux.state(flag, () => doc.flag);
        ux.items(Item, rows, Pick, { present: eq(flag, true) });
      })
    );
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Pick.id] },
      anyOf   : ["button"],
    };
    expect(decided(check(app.model, rulesFor(app.model, "t", [rule])), "rt")).toEqual([
      "proved: reachable by button where pr.flag = true and pr.rows is not empty",
    ]);
    expect(app.click("a/item:PrRow/r1")).toBe(false);
    doc.flag = true;
    expect(app.click("a/item:PrRow/r1")).toBe(true);
    const out = check(app.model, rulesFor(app.model, "t", []), { trace: app.trace });
    expect(decided(out, "conformance.presence")).toEqual([
      "observed: each control's presence matched its condition, 4 time(s)",
    ]);
    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms    : [],
    }).model;
    expect(read.families[0]?.present).toBeDefined();
  });
});
