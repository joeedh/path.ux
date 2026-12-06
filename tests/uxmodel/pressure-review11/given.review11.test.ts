// Review 11, A: is a static result that found a state free of what it was handed?
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { always, eq, state } from "../../../scripts/uxmodel/predicate";
import { enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status}: ${f.message} [${(f.given ?? []).join(",")}]`);

const mode = state("r11g.mode", enumOf("R11GMode", "edit", "view"));

function surfaceModel(): Model {
  const model = new Model();
  model.addScope(scope("a", "a"));
  model.addTerm(mode);
  model.addNode({
    scope  : "a",
    key    : "surface:s",
    roles  : ["pointer-surface"],
    present: eq(mode, "view"),
  });
  model.addMachine(machine("m", "idle", [row("idle", "press", "drag")], eq(mode, "edit")));
  model.setSurface({ node: "a/surface:s", scope: "a", machines: ["m"], rawHandlers: 0 });
  return model;
}

describe("review 11 A1: press-covered violated through a surface's presence", () => {
  it("is withdrawn when the evidence refutes the surface's presence", () => {
    const model = surfaceModel();
    const rules: Rule[] = [{ kind: "press-covered", id: "pc", why: "", within: always }];
    const bare = check(model, rulesFor(model, "t", rules));
    // statically, while mode = view the surface exists and no machine takes a press
    expect(pick(bare, ["pc"])[0]).toMatch(/^pc violated/);
    // the snapshot shows the surface present while mode = edit, where the machine does take it
    const snapshot: Snapshot = {
      values    : new Map([[mode, "edit"]]),
      commands  : new Map(),
      nodes     : new Map([["a/surface:s", { present: true, enabled: true }]]),
      openScopes: ["a"],
    };
    const out = check(model, rulesFor(model, "t", rules), { snapshot });
    expect(pick(out, ["conformance.presence"])[0]).toMatch(/violated/);
    // the violation rests on present:a/surface:s, which the evidence breaks
    expect(pick(out, ["pc"])[0]).not.toMatch(/^pc violated/);
  });
});

describe("review 11 A2: a route proved by a found state through a broken presence", () => {
  it("a button route with no `when` names its presence", () => {
    const Save = tool({ id: "r11g.save", name: "Save", run: () => {} });
    const doc = { mode: "view" };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(mode, () => doc.mode);
        ux.toolbar().tool(Save, { present: eq(mode, "edit") });
      })
    );
    const rules: Rule[] = [
      { kind: "route", id: "rt", why: "", commands: { ids: [Save.id] }, anyOf: ["button"] },
    ];
    const snapshot: Snapshot = {
      ...app.snapshot(),
      values: new Map([[mode, "edit"]]),
      nodes : new Map([[`a/cmd:${Save.id}`, { present: false, enabled: true }]]),
    };
    const out = check(app.model, rulesFor(app.model, "t", rules), { snapshot });
    expect(pick(out, ["conformance.presence"])[0]).toMatch(/violated/);
    expect(pick(out, ["rt"])[0]).not.toMatch(/^rt proved/);
  });
});
