// Review 8, item 6: a button, menu or gesture route has to name a node that carries its command
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { state } from "../../../scripts/uxmodel/predicate";
import { appOf, Probe } from "../probe";

const bare = { protocols: [], terms: [] };
const formOf = (model: Model) => JSON.parse(JSON.stringify(schemaToJSON(model))) as SchemaJSON;
const decided = (out: readonly Finding[]) =>
  out
    .filter((f) => f.status === "proved" || f.status === "violated")
    .map((f) => `${f.rule} ${f.status}: ${f.message}`);
const byButton: Rule = {
  kind    : "route",
  id      : "rt",
  why     : "",
  commands: { ids: ["m.open"] },
  anyOf   : ["button"],
};

function saveOpen() {
  const Save = tool({ id: "m.save", name: "Save", run: () => {} });
  const Open = tool({ id: "m.open", name: "Open", run: () => {} });
  return appOf(
    null,
    new Probe<null>("a", [keymap("a.keys", [["O", Open]])], (ux) => {
      ux.toolbar().tool(Save);
    })
  );
}

describe("review 8 item 6: a route against the node it names", () => {
  it("is a model problem when the node runs another command, read from JSON", () => {
    const json = formOf(saveOpen().model);
    const routes = json.routes.map((route) =>
      route.command === "m.save" ? { ...route, command: "m.open" } : route
    );
    const read = schemaFromJSON({ ...json, routes }, bare).model;
    const problem = "the button route to m.open names the node a/cmd:m.save, which runs m.save";
    expect(decided(check(read, rulesFor(read, "t", [byButton])))).toEqual([
      `well-formed violated: ${problem}`,
    ]);
  });

  it("is the same problem on a model built in memory", () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addCommand({ id: "m.open", name: "Open", reads: [], opaque: false });
    model.addCommand({ id: "m.save", name: "Save", reads: [], opaque: false });
    model.addNode({ scope: "a", key: "cmd:m.save", roles: ["button"], command: "m.save" });
    model.addRoute({ command: "m.open", via: "button", scope: "a", node: "a/cmd:m.save" });
    model.addRoute({ command: "m.save", via: "menu", scope: "a", node: "a/cmd:m.none" });
    model.addRoute({ command: "m.save", via: "button", scope: "b", node: "a/cmd:m.save" });
    expect(decided(check(model, rulesFor(model, "t", [byButton])))).toEqual([
      "well-formed violated: the button route to m.open names the node a/cmd:m.save, which runs m.save",
      "well-formed violated: the menu route to m.save names the node a/cmd:m.none, which the model does not declare",
      "well-formed violated: the button route to m.save is in the undeclared scope b",
      "well-formed violated: the button route to m.save is in the scope b, and names the node a/cmd:m.save of the scope a",
    ]);
  });

  it("holds for every route the mock host records, families and gestures included", () => {
    const K = kind("R8RK");
    const members = state("r8r.members", setOf(ref(K)));
    const Pick = tool({ id: "m.pick", name: "Pick", run: () => {} });
    const Drag = tool({ id: "m.drag", name: "Drag", writes: [], run: () => {} });
    const def = machine("k", "idle", [
      row("idle", "press", "down"),
      row("down", "release", "idle", { command: Drag.id }),
    ]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(members, () => new Set());
        ux.menu("m", "M").tool(Pick);
        ux.items(K, members, Pick);
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    app.model.addCommand({ id: Drag.id, name: "Drag", reads: [], opaque: false, writes: [] });
    expect(decided(check(app.model, rulesFor(app.model, "t", [])))).toEqual([]);
  });

  it("names a gesture route whose machine is not on its surface or never runs the command", () => {
    const def = machine("k", "idle", [row("idle", "press", "idle")]);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    app.model.addCommand({ id: "m.drag", name: "Drag", reads: [], opaque: false });
    app.model.addRoute({
      command: "m.drag",
      via    : "gesture",
      scope  : "a",
      node   : "a/surface:view",
      machine: "k",
    });
    app.model.addRoute({
      command: "m.drag",
      via    : "gesture",
      scope  : "a",
      node   : "a/surface:view",
      machine: "other",
    });
    expect(decided(check(app.model, rulesFor(app.model, "t", [])))).toEqual([
      "well-formed violated: the gesture route to m.drag names the machine k, which has no row that runs m.drag",
      "well-formed violated: the gesture route to m.drag names the machine other, which the surface a/surface:view does not hold",
    ]);
  });
});
