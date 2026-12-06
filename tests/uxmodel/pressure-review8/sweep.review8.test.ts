// Review 8, the sweep: evidence that refutes an assumption a static result rests on withdraws it
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SchemaJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { and, eq, memberOf, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, optional, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const lines = (out: readonly Finding[]) =>
  out.filter((f) => f.status !== "observed").map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 8 sweep: declared kinds that exclude each other", () => {
  const Shape = kind("R8SShape");
  const Rect = kind("R8SRect", Shape);
  const Oval = kind("R8SOval", Shape);
  const rects = state("r8s.rects", setOf(ref(Rect)));
  const ovals = state("r8s.ovals", setOf(ref(Oval)));
  const picked = state("r8s.picked", optional(ref(Shape)));

  function app(doc: { rects: Set<string>; ovals: Set<string>; picked: string }) {
    const Act = tool({
      id      : "r8s.act",
      name    : "Act",
      requires: and(memberOf(picked, rects), not(memberOf(picked, ovals))),
      reads   : [picked, rects, ovals],
      run     : () => {},
    });
    return appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(rects, () => doc.rects);
        ux.state(ovals, () => doc.ovals);
        ux.state(picked, () => doc.picked);
        ux.toolbar().tool(Act);
      })
    );
  }
  const rules: Rule[] = [
    {
      kind   : "enabled",
      id     : "en",
      why    : "",
      command: "r8s.act",
      when   : memberOf(picked, rects),
      expect : true,
    },
  ];

  it("are refuted by one id in both, which withdraws the proof that relied on it", () => {
    const shared = app({ rects: new Set(["x"]), ovals: new Set(["x"]), picked: "x" });
    expect(shared.snapshot().commands.get("r8s.act")?.enabled).toBe(false);
    const out = check(shared.model, rulesFor(shared.model, "t", rules), {
      snapshot: shared.snapshot(),
    });
    expect(lines(out)).toEqual([
      "conformance.kinds violated: in the snapshot, x is held by r8s.rects: set<ref R8SRect> and by r8s.ovals: set<ref R8SOval>, whose kinds exclude each other",
      "en unverified: enabled whenever r8s.picked in r8s.rects, but only given type:r8s.rects, which the evidence breaks",
    ]);
  });

  it("stand when no id is in both", () => {
    const apart = app({ rects: new Set(["x"]), ovals: new Set(["y"]), picked: "x" });
    const out = check(apart.model, rulesFor(apart.model, "t", rules), {
      snapshot: apart.snapshot(),
    });
    expect(lines(out)).toEqual(["en proved: enabled whenever r8s.picked in r8s.rects"]);
  });
});

describe("review 8 sweep: the declared dispatch", () => {
  const flag = state("r8d.flag", bool);
  const doc = { flag: true, n: 0 };
  const Save = tool({
    id      : "r8d.save",
    name    : "Save",
    requires: eq(flag, true),
    reads   : [flag],
    run     : () => void doc.n++,
  });
  const Open = tool({ id: "r8d.open", name: "Open", run: () => void doc.n++ });
  const make = () =>
    appOf(
      doc,
      new Probe<typeof doc>("a", [keymap("a.k", [["S", Save]])], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.toolbar().tool(Save).tool(Open);
      })
    );
  const rules: Rule[] = [
    { kind: "enabled", id: "en", why: "", command: Save.id, when: eq(flag, true), expect: true },
    { kind: "route", id: "rt", why: "", commands: { ids: [Save.id] }, anyOf: ["hotkey"] },
    { kind: "no-dead-bindings", id: "nd", why: "" },
  ];
  const statuses = (out: readonly Finding[]) =>
    out.filter((f) => ["en", "rt", "nd"].includes(f.rule)).map((f) => `${f.rule} ${f.status}`);

  it("stands where the evidence agrees with it", () => {
    const app = make();
    app.pressKey("S");
    app.click("a/cmd:r8d.save");
    const out = check(app.model, rulesFor(app.model, "t", rules), {
      trace   : app.trace,
      snapshot: app.snapshot(),
    });
    expect(statuses(out)).toEqual(["en proved", "rt proved", "nd proved"]);
  });

  it("is refuted by a snapshot whose command is disabled while its requires holds", () => {
    const app = make();
    const read = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON, {
      protocols: [],
      terms    : [flag],
    });
    const shot = JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))) as SnapshotJSON;
    const commands = shot.commands.map((c) => (c.id === Save.id ? { ...c, enabled: false } : c));
    const snapshot = snapshotFromJSON({ ...shot, commands }, read);
    const out = check(read.model, rulesFor(read.model, "t", rules), { snapshot });
    expect(lines(out).filter((line) => line.startsWith("conformance"))).toEqual([
      "conformance.requires violated: r8d.save is disabled in the snapshot, and its requires r8d.flag = true holds there",
    ]);
    // review 9: only the enabled result reads what r8d.save requires
    expect(statuses(out)).toEqual(["en unverified", "rt proved", "nd proved"]);
  });

  it("is refuted by a trace whose key the declared key order gives to another", () => {
    const app = make();
    app.pressKey("S");
    const trace = app.trace.map((e) => ({
      ...e,
      takenBy: "nothing",
      ran    : false,
      command: undefined,
    }));
    const out = check(app.model, rulesFor(app.model, "t", rules), { trace });
    expect(lines(out).filter((line) => line.startsWith("conformance.keys"))).toEqual([
      "conformance.keys violated: input 0 (key S): the model says keymap a.k takes it, and nothing did",
    ]);
    // review 9: the key results read the key order, and the enabled result does not
    expect(statuses(out)).toEqual(["en proved", "rt unverified", "nd unverified"]);
  });

  it("is refuted by a trace whose control ran another command than it declares", () => {
    const app = make();
    app.click("a/cmd:r8d.save");
    const trace = app.trace.map((e) => ({ ...e, command: Open.id }));
    const out = check(app.model, rulesFor(app.model, "t", rules), { trace });
    expect(lines(out).filter((line) => line.startsWith("conformance.controls"))).toEqual([
      "conformance.controls violated: input 0 (click a/cmd:r8d.save) reached r8d.open, and the control declares r8d.save",
    ]);
    // review 10: a button route rests on its control's command, and the route rule judges every
    // route to the command to say which ways it has, the button among them
    expect(statuses(out)).toEqual(["en proved", "rt unverified", "nd proved"]);
  });
});

describe("review 8 sweep: one id for two machines", () => {
  it("is a model problem, which withdraws the results about either", () => {
    const Act = tool({ id: "r8m.act", name: "Act", writes: [], run: () => {} });
    const one = machine("k", "idle", [
      row("idle", "press", "down"),
      row("down", "release", "idle", { command: Act.id }),
    ]);
    const two = machine("k", "idle", [row("idle", "press", "idle", { command: Act.id })]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.menu("m", "M").tool(Act);
        ux.surface("v1", { facts: () => new Map(), machines: [[one, {}]] });
        ux.surface("v2", { facts: () => new Map(), machines: [[two, {}]] });
      })
    );
    const route: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Act.id] },
      anyOf   : ["gesture"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [route]));
    const problem = app.model.problems[0];
    expect(problem).toMatch(
      /^two different machines share the id k: transitions is .*, and the first is kept$/
    );
    expect(lines(out)).toEqual([
      `well-formed violated: ${problem}`,
      `rt unverified: reachable by menu, gesture, but ${problem}`,
    ]);
  });
});
