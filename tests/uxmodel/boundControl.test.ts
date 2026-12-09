import { describe, expect, it } from "vitest";
import { check } from "../../scripts/uxmodel/check";
import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../scripts/uxmodel/model";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { num, str } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const size = state("brush.size", num);
const color = state("brush.color", str);
const layers = state("doc.layers", num);

/** A Properties editor: two bound widgets, and a command reachable only by a key. */
function make() {
  const ctx = { size: 1, color: "black", layers: 1 };
  const SetSize = tool({
    id    : "brush.set_size",
    name  : "Set Size",
    writes: [size],
    run: (c: typeof ctx) => {
      c.size = 10;
    },
  });
  const AddLayer = tool({
    id    : "layer.add",
    name  : "Add Layer",
    writes: [layers],
    run: (c: typeof ctx) => {
      c.layers++;
    },
  });
  const ids = { size: "", color: "" };
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("props", [keymap("props", [["S", SetSize]])], (ux) => {
      ux.state(size, () => ctx.size)
        .state(color, () => ctx.color)
        .state(layers, () => ctx.layers);
      ux.toolbar().tool(AddLayer);
      ids.size = ux.bound("size", size, (value) => {
        ctx.size = value as number;
      });
      // a faulty widget: its setter also adds a layer
      ids.color = ux.bound("color", color, (value) => {
        ctx.color = value as string;
        ctx.layers++;
      });
    })
  );
  return { app, ctx, ids };
}

const visible: Rule = {
  kind    : "route",
  id      : "visible",
  why     : "A command has to be found by looking.",
  commands: { all: true },
  anyOf   : ["menu", "button"],
};

describe("a control that writes its own term with no command", () => {
  it("is declared with the term it writes, and is printed and carried by the JSON form", () => {
    const { app, ids } = make();
    expect(app.model.nodes.get(ids.size)?.writes).toEqual([size]);
    expect(schemaText(app.model)).toContain(
      "node props/prop:size roles bound-control writes brush.size size 24"
    );
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model)));
    const back = schemaFromJSON(json, { protocols: [], terms: [] });
    expect(back.model.nodes.get(ids.size)?.writes).toEqual([back.terms.get(size.path)]);
    expect(schemaText(back.model)).toBe(schemaText(app.model));
  });

  it("passes a recorded input that changes only its own term", () => {
    const { app, ids } = make();
    app.edit(ids.size, 4);
    app.edit(ids.size, 5);
    expect(app.trace[0]).toMatchObject({ takenBy: `control ${ids.size}`, ran: true });
    expect(app.trace[0].command).toBeUndefined();
    const findings = run(app, [], { trace: true });
    expect(listed(findings, "violated")).toEqual([]);
    expect(findings.find((f) => f.rule === "conformance.declared-change")).toMatchObject({
      status : "observed",
      message: "no state changed undeclared in each of 2 recorded input(s)",
    });
  });

  it("reports a recorded input that changes another declared term", () => {
    const { app, ids } = make();
    app.edit(ids.color, "red");
    expect(listed(run(app, [], { trace: true }), "violated")).toEqual([
      `conformance.declared-change: input 0 (edit ${ids.color}): doc.layers changed, and the control writes only brush.color`,
    ]);
  });

  it("leaves the input unverified when a term was recorded on one side only", () => {
    const { app, ids } = make();
    app.edit(ids.size, 4);
    const [event] = app.trace;
    const after = new Map<Term, unknown>(event.after.values);
    after.delete(layers);
    const trace: TraceEvent[] = [{ ...event, after: { ...event.after, values: after } }];
    const findings = check(app.model, { name: "probe", rules: [] }, { trace });
    expect(
      findings
        .filter((f) => f.rule === "conformance.declared-change")
        .map((f) => [f.status, f.message])
    ).toEqual([
      [
        "unverified",
        `input 0 (edit ${ids.size}): doc.layers was recorded on one side only and not compared`,
      ],
    ]);
  });

  it("is no route to a command that writes the same term", () => {
    const { app } = make();
    const findings = run(app, [visible]);
    expect(listed(findings, "violated")).toEqual([
      "visible: needs a route by menu or button; has hotkey",
    ]);
    expect(statusOf(findings, "visible")).toEqual(["proved", "violated"]);
  });

  it("is not held to a command's writes by a trace rule that leaves out declared writes", () => {
    const { app, ids } = make();
    app.edit(ids.size, 4);
    app.edit(ids.color, "red");
    const keepsUndeclared: Rule = {
      kind : "trace",
      id   : "keeps-undeclared",
      why  : "An input changes only what it declares.",
      at   : {},
      keeps: { all: true, exceptWrites: true },
    };
    expect(listed(run(app, [keepsUndeclared], { trace: true }), "violated")).toEqual([
      "keeps-undeclared: doc.layers changed",
      `conformance.declared-change: input 1 (edit ${ids.color}): doc.layers changed, and the control writes only brush.color`,
    ]);
  });

  it("is reported when it also names a command", () => {
    const model = new Model();
    model.addScope(scope("props", "Props"));
    model.addNode({ scope: "props", key: "prop:size", roles: [], command: "x", writes: [size] });
    expect(listed(check(model, { name: "probe", rules: [] }), "violated")).toEqual([
      "well-formed: node props/prop:size both runs x and writes brush.size itself",
    ]);
  });
});

describe("a control whose node declares no writes", () => {
  /** Two edits of the size widget, the second recorded as taken by `node`, with `change` applied to it. */
  function retaken(
    node: string,
    change: (ctx: { size: number; color: string; layers: number }) => void
  ) {
    const { app, ctx, ids } = make();
    app.edit(ids.size, 4);
    app.edit(ids.size, 4);
    // the second edit's state after, as the app would leave it had the control also run `change`
    change(ctx);
    const [first, second] = app.trace;
    const after = new Map<Term, unknown>(second.after.values);
    after.set(size, ctx.size).set(color, ctx.color).set(layers, ctx.layers);
    const trace: TraceEvent[] = [
      first,
      { ...second, takenBy: `control ${node}`, after: { ...second.after, values: after } },
    ];
    return { model: app.model, trace, ids };
  }
  const declaredChange = (model: Model, trace: TraceEvent[]) =>
    check(model, { name: "probe", rules: [] }, { trace })
      .filter((f) => f.rule === "conformance.declared-change")
      .map((f) => [f.status, f.message]);

  it("leaves a doubt naming the control and what changed", () => {
    const { model, trace } = retaken("props/prop:plain", (ctx) => (ctx.layers = 7));
    model.addNode({ scope: "props", key: "prop:plain", roles: [] });
    expect(declaredChange(model, trace)).toEqual([
      [
        "unverified",
        "input 1 (edit props/prop:size): doc.layers changed, and the control props/prop:plain declares no writes, so nothing says what it may change",
      ],
    ]);
  });

  it("leaves a doubt naming a control the model has no node for", () => {
    const { model, trace } = retaken("props/prop:ghost", (ctx) => (ctx.layers = 7));
    expect(declaredChange(model, trace)).toEqual([
      [
        "unverified",
        "input 1 (edit props/prop:size): doc.layers changed, and the model has no node props/prop:ghost, so nothing says what it may change",
      ],
    ]);
  });

  it("is observed where the edit changed nothing", () => {
    const { model, trace } = retaken("props/prop:plain", () => {});
    model.addNode({ scope: "props", key: "prop:plain", roles: [] });
    expect(declaredChange(model, trace)).toEqual([
      ["observed", "no state changed undeclared in each of 2 recorded input(s)"],
    ]);
  });

  it("is still violated where the node declares it writes nothing", () => {
    const { model, trace } = retaken("props/prop:none", (ctx) => (ctx.layers = 7));
    model.addNode({ scope: "props", key: "prop:none", roles: [], writes: [] });
    expect(declaredChange(model, trace)).toEqual([
      [
        "violated",
        "input 1 (edit props/prop:size): doc.layers changed, and the control writes nothing",
      ],
    ]);
  });

  it("does not doubt an honest control that declares its writes", () => {
    const { model, trace, ids } = retaken("props/prop:size", (ctx) => (ctx.size = 9));
    expect(trace[1].takenBy).toBe(`control ${ids.size}`);
    expect(declaredChange(model, trace)).toEqual([
      ["observed", "no state changed undeclared in each of 2 recorded input(s)"],
    ]);
  });
});
