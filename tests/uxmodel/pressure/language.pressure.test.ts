import { describe, expect, it } from "vitest";
import { check } from "../../../scripts/uxmodel/check";
import { schemaText, snapshotText } from "../../../scripts/uxmodel/emit";
import { machine, MachineRunner, row } from "../../../scripts/uxmodel/machine";
import { tool, keymap } from "../../../scripts/uxmodel/mockhost/host";
import { commandKey, Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import {
  always,
  eq,
  fact,
  memberOf,
  never,
  state,
  type Term,
} from "../../../scripts/uxmodel/predicate";
import {
  bool,
  kind,
  orderedSet,
  ref,
  setOf,
  str,
  validateValue,
} from "../../../scripts/uxmodel/types";
import { appOf, Probe, run } from "../probe";

describe("pressure: routes, identity, scale and behavioural contracts", () => {
  it("L1 refutes the binding in an impossible keymap, and the route through it", () => {
    let runs = 0;
    const Act = tool({
      id  : "act",
      name: "Act",
      run: () => {
        runs++;
      },
    });
    const app = appOf(
      null,
      new Probe("editor", [keymap("impossible", [["A", Act]], never)], () => {})
    );
    const actual = run(app, [
      {
        kind    : "route",
        id      : "route",
        why     : "pressure",
        commands: { ids: ["act"] },
        anyOf   : ["hotkey"],
      },
      { kind: "no-dead-bindings", id: "live", why: "pressure" },
    ]);
    app.pressKey("A");
    expect(actual.map((f) => f.status)).toEqual(["violated", "violated"]);
    expect(actual[1].message).toContain("the keymap's condition can never hold");
    expect(runs).toBe(0);
    expect(app.trace[0].takenBy).toBe("nothing");
    console.log("L1", actual, app.trace[0]);
  });

  it("L2 refutes a gesture route whose press the preceding machine always takes", () => {
    let runs = 0;
    let surface = "";
    const Act = tool({
      id  : "act",
      name: "Act",
      run: () => {
        runs++;
      },
    });
    const first = machine("first", "idle", [row("idle", "press", "idle")]);
    const second = machine("second", "idle", [row("idle", "press", "idle", { command: Act.id })]);
    const app = appOf(
      null,
      new Probe("editor", [], (ux) => {
        ux.toolbar().tool(Act);
        surface = ux.surface("view", {
          facts   : () => new Map(),
          machines: [
            [first, {}],
            [second, {}],
          ],
        });
      })
    );
    const actual = run(app, [
      {
        kind    : "route",
        id      : "route",
        why     : "pressure",
        commands: { ids: ["act"] },
        anyOf   : ["gesture"],
      },
    ]);
    app.pointer(surface, "press", {});
    expect(actual[0].status).toBe("violated");
    expect(runs).toBe(0);
    expect(app.trace[0].takenBy).toBe("machine first");
    console.log("L2", actual, "all presses taken by first; second never leaves idle");
  });

  it("L3 reports a refusing machine row in a state where an earlier row takes the event", () => {
    const x = state("x", bool);
    const model = new Model();
    model.addTerm(x);
    model.addCommand({ id: "act", name: "Act", requires: eq(x, false), opaque: false, reads: [] });
    const table = machine("pick", "idle", [
      row("idle", "press", "idle", { when: eq(x, true) }),
      row("idle", "press", "idle", { command: "act" }),
    ]);
    model.addMachine(table);
    const actual = check(model, {
      name : "pressure",
      rules: [{ kind: "machines-sound", id: "sound", why: "pressure" }],
    });
    expect(actual.some((f) => f.status === "violated" && f.message.includes("x = true"))).toBe(
      true
    );
    const runner = new MachineRunner(table, {});
    expect(runner.match("press", () => true)).toBe(0);
    expect(runner.match("press", () => false)).toBe(1);
    console.log("L3", actual, "x=true takes row0; x=false takes enabled row1; no other states");
  });

  it("L4 ordinary declared ids survive rebuilding, reordering and changing the bound subject", () => {
    const A = tool({ id: "a", name: "A", run: () => {} });
    const B = tool({ id: "b", name: "B", run: () => {} });
    const build = (reverse: boolean, prefix: string) =>
      appOf(
        null,
        new Probe("editor", [], (ux) => {
          const bar = ux.toolbar();
          for (const command of reverse ? [B, A] : [A, B])
            bar.tool(command, { on: state(`${prefix}.value`, str) });
        })
      );
    const a = build(false, "first");
    const b = build(true, "second");
    expect([...a.model.nodes.keys()].sort()).toEqual([...b.model.nodes.keys()].sort());
    expect(run(a, [{ kind: "unique-keys", id: "unique", why: "pressure" }])[0].status).toBe(
      "proved"
    );
  });

  it("L5 a legal command id and a discriminator produce the same key", () => {
    expect(commandKey("paint#left")).toBe(commandKey("paint", "left"));
    const model = new Model();
    model.addScope(scope("editor", "Editor"));
    model.addNode({
      scope  : "editor",
      key    : commandKey("paint#left"),
      roles  : [],
      command: "paint#left",
    });
    model.addNode({
      scope  : "editor",
      key    : commandKey("paint", "left"),
      roles  : [],
      command: "paint",
    });
    expect(
      check(model, {
        name : "pressure",
        rules: [{ kind: "unique-keys", id: "unique", why: "pressure" }],
      })[0].status
    ).toBe("violated");
    console.log("L5 both keys=cmd:paint#left; collision is caught");
  });

  it("L6 duplicate family ids bypass unique-keys", () => {
    const Item = kind("Item");
    const a = state("a", setOf(ref(Item)));
    const b = state("b", setOf(ref(Item)));
    const app = appOf(
      null,
      new Probe("editor", [], (ux) => {
        ux.state(a, () => new Set(["same"]));
        ux.state(b, () => new Set(["same"]));
        ux.items(Item, a);
        ux.items(Item, b);
      })
    );
    const actual = run(app, [{ kind: "unique-keys", id: "unique", why: "pressure" }]);
    expect(app.model.families).toHaveLength(2);
    expect(actual[0].status).toBe("proved");
    console.log("L6", actual, "two families both emit editor/item:Item/same");
  });

  it("L7 measures the existing family representation at 100k elements", () => {
    const Item = kind("Item");
    const items = state("items", setOf(ref(Item)));
    const build = (size: number) =>
      appOf(
        null,
        new Probe("editor", [], (ux) => {
          ux.state(items, () => new Set(Array.from({ length: size }, (_, i) => `item-${i}`)));
          ux.items(Item, items);
        })
      );
    const small = build(1);
    const large = build(100000);
    expect(schemaText(small.model)).toBe(schemaText(large.model));
    const emitted = snapshotText(large.model, large.snapshot());
    expect(emitted).toContain("item-99999");
    expect(emitted.length).toBeGreaterThan(1000000);
    console.log("L7", {
      schemaChars  : schemaText(large.model).length,
      snapshotChars: emitted.length,
    });
  });

  it("L8 the expressible add-selection postcondition cannot check retention of old members", () => {
    const selection = state("selection", orderedSet(str));
    const hit = fact("hit", str);
    const model = new Model();
    model.addTerm(selection);
    const rule: Rule = {
      kind   : "trace",
      id     : "add",
      why    : "add must preserve prior members",
      at     : { command: "add" },
      ensures: memberOf(hit, selection),
    };
    const trace = [
      {
        input   : "click b",
        command : "add",
        takenBy : "button",
        ran     : true,
        notified: [],
        facts   : new Map<Term, unknown>([[hit, "b"]]),
        before  : { values: new Map([[selection, ["a"]]]), enabled: new Map() },
        after   : { values: new Map([[selection, ["b"]]]), enabled: new Map() },
      },
    ];
    expect(
      check(model, { name: "pressure", rules: [rule] }, { trace }).find((f) => f.rule === "add")
        ?.status
    ).toBe("observed");
    const keeps: Rule = { ...rule, keeps: { terms: [selection] } };
    const correct = [
      { ...trace[0], after: { ...trace[0].after, values: new Map([[selection, ["a", "b"]]]) } },
    ];
    expect(
      check(model, { name: "pressure", rules: [keeps] }, { trace: correct }).find(
        (f) => f.rule === "add"
      )?.status
    ).toBe("violated");
    console.log(
      "L8 ensures(hit in selection) accepts lost a; keeps(selection) rejects correct [a,b]"
    );
  });

  it("L9 each command keeps its own latest mark even when two commands interleave", () => {
    const x = state("x", bool);
    const mark = fact("mark", bool);
    const model = new Model();
    model.addTerm(x);
    for (const id of ["a", "b"])
      model.addCommand({ id, name: id, opaque: false, reads: [], writes: [x] });
    const rule: Rule = {
      kind   : "trace",
      id     : "marks",
      why    : "pressure",
      each   : "command",
      at     : { after: eq(mark, false) },
      since  : { event: { before: eq(mark, true) }, state: "after" },
      keeps  : { terms: [x] },
      ensures: always,
    };
    const make = (command: string, isMark: boolean, before: boolean, after: boolean) => ({
      input: command,
      command,
      takenBy : "button",
      ran     : true,
      notified: [],
      facts   : new Map<Term, unknown>([[mark, isMark]]),
      before: {
        values : new Map<Term, unknown>([[x, before]]),
        enabled: new Map<string, boolean>(),
      },
      after: { values: new Map<Term, unknown>([[x, after]]), enabled: new Map<string, boolean>() },
    });
    const trace = [
      make("a", true, false, false),
      make("b", true, false, true),
      make("a", false, true, false),
      make("b", false, false, true),
    ];
    const actual = check(model, { name: "pressure", rules: [rule] }, { trace });
    expect(actual.find((f) => f.rule === "marks")).toMatchObject({
      status : "observed",
      message: "held at each of 2 matching input(s)",
    });
    const broken = [...trace.slice(0, 3), make("b", false, false, false)];
    expect(
      check(model, { name: "pressure", rules: [rule] }, { trace: broken }).find(
        (f) => f.rule === "marks"
      )?.status
    ).toBe("violated");
  });

  it("L10 a parent kind supplies no parent-object identity in a reference", () => {
    const ObjectKind = kind("Object");
    const Vertex = kind("Vertex", ObjectKind);
    const type = ref(Vertex);
    expect(validateValue(type, 1)).toBeUndefined();
    expect(validateValue(type, { parent: "object-a", id: 1 })).toBe(
      "expected an id of a Vertex, got object"
    );
    console.log("L10 bare id 1 accepted; {parent:object-a,id:1} rejected");
  });
});
