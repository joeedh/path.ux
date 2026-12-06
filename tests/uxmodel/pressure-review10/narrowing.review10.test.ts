// Review 10, A: a local problem or a contradicted dispatch claim that a result rests on, while
// `meets` says the result does not read it
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { scope, type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, state, and } from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 10 A1: a trace shows a button runs another command", () => {
  const Save = tool({ id: "r10a.save", name: "Save", run: () => {} });
  const Open = tool({ id: "r10a.open", name: "Open", run: () => {} });
  const make = () =>
    appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save).tool(Open);
      })
    );
  const rules: Rule[] = [
    { kind: "route", id: "rt", why: "", commands: { ids: [Save.id] }, anyOf: ["button"] },
  ];

  it("withdraws the button route to the command the button was declared to run", () => {
    const app = make();
    app.click(`a/cmd:${Save.id}`);
    // the host ran Open when the Save button was pressed: the button is no route to Save
    const trace = app.trace.map((e) => ({ ...e, command: Open.id }));
    const out = check(app.model, rulesFor(app.model, "t", rules), { trace });
    expect(pick(out, ["conformance.controls"])[0]).toContain("violated");
    // the route proof rests entirely on that button running Save
    expect(pick(out, ["rt"])[0]).toMatch(/^rt unverified/);
  });

  it("withdraws a family member route the same way", () => {
    const Item = kind("R10AItem");
    const rows = state("r10a.rows", setOf(ref(Item)));
    const Pick = tool({ id: "r10a.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(rows, () => new Set(["r1"]));
        ux.items(Item, rows, Pick);
        ux.toolbar().tool(Open);
      })
    );
    app.click("a/item:R10AItem/r1");
    const trace = app.trace.map((e) => ({ ...e, command: Open.id }));
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Pick.id] },
      anyOf   : ["button"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]), { trace });
    expect(pick(out, ["conformance.controls"])[0]).toContain("violated");
    expect(pick(out, ["rt"])[0]).toMatch(/^rt unverified/);
  });
});

describe("review 10 A2: a node in an undeclared scope", () => {
  it("is counted by max-controls", () => {
    const Cut = tool({ id: "r10b.cut", name: "Cut", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Cut);
      })
    );
    app.model.addNode({ scope: "ghost", key: "x", roles: ["tool-button"], size: 30 });
    const rule: Rule = { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 1 };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    // held: the scan reads every node, so both results are withdrawn (conservative)
    expect(pick(out, ["mc"]).every((line) => line.startsWith("mc unverified"))).toBe(true);
  });
});

describe("review 10 A3: a requires the evidence contradicts", () => {
  it("withdraws a route rule whose `when` reads the same state as requires", () => {
    const flag = state("r10c.flag", bool);
    const doc = { flag: true };
    const Save = tool({
      id      : "r10c.save",
      name    : "Save",
      requires: eq(flag, true),
      reads   : [flag],
      run     : () => {},
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Save, { present: eq(flag, true) });
      })
    );
    const shot = app.snapshot();
    const commands = new Map(shot.commands);
    commands.set(Save.id, { ...commands.get(Save.id)!, enabled: false });
    const rules: Rule[] = [
      {
        kind    : "route",
        id      : "rt",
        why     : "",
        commands: { ids: [Save.id] },
        anyOf   : ["button"],
        when    : eq(flag, true),
      },
    ];
    const out = check(app.model, rulesFor(app.model, "t", rules), {
      snapshot: { ...shot, commands },
    });
    // under `when` a route counts only where its command may run, so it rests on requires
    expect(pick(out, ["rt"])).toEqual([
      "rt unverified: reachable by button while r10c.flag = true, but only given requires:r10c.save, which the evidence breaks",
    ]);
  });
});

describe("review 10 A4: a gesture route with no node, on a conditional surface", () => {
  it("is not proved when the surface is present in no valid state", async () => {
    const { machine, row } = await import("../../../scripts/uxmodel/machine");
    const flag = state("r10d.flag", bool);
    const Drag = tool({ id: "r10d.drag", name: "Drag", run: () => {} });
    const m = machine("r10d.m", "idle", [row("idle", "press", "idle", { command: Drag.id })]);
    const doc = { flag: false };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.surface("s", { facts: () => new Map(), machines: [[m, {}]] });
      })
    );
    app.registerTool(Drag);
    // the surface exists only while flag holds, and an invariant says flag never holds
    const surf = app.model.nodes.get("a/surface:s")!;
    (app.model.nodes as Map<string, unknown>).set("a/surface:s", {
      ...surf,
      present: and(eq(flag, true), not(eq(flag, true))),
    });
    // the same route, recorded without its node
    app.model.routes.length = 0;
    app.model.addRoute({ command: Drag.id, via: "gesture", scope: "a", machine: m.id });
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Drag.id] },
      anyOf   : ["gesture"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    expect(pick(out, ["well-formed"])).toEqual([]);
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });
});

describe("review 10 A5: a popup opened by a control that exists only in some states", () => {
  it("is no menu route while the opener is absent", () => {
    const mode = state("r10e.mode", bool);
    const Save = tool({ id: "r10e.save", name: "Save", run: () => {} });
    const doc = { mode: true };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.menu("file", "File").tool(Save);
      })
    );
    // the opener exists only while mode holds
    const id = "a/open:a.menu.file";
    const opener = app.model.nodes.get(id)!;
    (app.model.nodes as Map<string, unknown>).set(id, { ...opener, present: eq(mode, true) });
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Save.id] },
      anyOf   : ["menu"],
      when    : eq(mode, false),
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });
});

describe("review 10 A6: a scope problem the route rule reads through `reaches`", () => {
  it("a node route in an undeclared scope", () => {
    const Save = tool({ id: "r10f.save", name: "Save", run: () => {} });
    const app = appOf(null, new Probe<null>("a", [keymap("a.k", [["S", Save]])], () => {}));
    app.model.addNode({ scope: "ghost", key: `cmd:${Save.id}`, roles: [], command: Save.id });
    app.model.addRoute({
      command: Save.id,
      via    : "button",
      scope  : "ghost",
      node   : `ghost/cmd:${Save.id}`,
    });
    app.model.addScope(scope("z", "z"));
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Save.id] },
      anyOf   : ["button"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });
});
