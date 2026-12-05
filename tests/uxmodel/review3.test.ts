import { describe, expect, it } from "vitest";
import { check } from "../../scripts/uxmodel/check";
import { Pointer, TOUCH } from "../../scripts/uxmodel/library";
import { machine, row } from "../../scripts/uxmodel/machine";
import { machineIssues } from "../../scripts/uxmodel/machine_issues";
import { Model, scope, type Rule } from "../../scripts/uxmodel/model";
import { eq } from "../../scripts/uxmodel/predicate";
import { listed } from "./probe";

const visible: Rule = {
  kind    : "route",
  id      : "visible",
  why     : "test",
  commands: { all: true },
  anyOf   : ["menu", "button"],
};

function modelWithMenuRow(): Model {
  const model = new Model();
  model.addScope(scope("a", "A"));
  model.addScope(scope("a.menu", "Menu", "popup", "a"));
  model.addCommand({ id: "go", name: "Go", opaque: false, reads: [] });
  model.addNode({ scope: "a.menu", key: "cmd:go", roles: ["menu-item"], command: "go", size: 24 });
  model.addRoute({ command: "go", via: "menu", scope: "a.menu", node: "a.menu/cmd:go" });
  return model;
}

describe("review 3: routes and sizes", () => {
  it("does not count a menu row whose menu nothing opens", () => {
    const model = modelWithMenuRow();
    const rules = { name: "test", rules: [visible] };
    expect(listed(check(model, rules), "violated")).toContain(
      "visible: needs a route by menu or button; has none, and 1 route(s) that never work with desktop input"
    );

    model.addNode({ scope: "a", key: "open:a.menu", roles: ["menu-opener"], opens: "a.menu" });
    expect(listed(check(model, rules), "proved")).toContain("visible: reachable by menu");
  });

  it("says so when a control declares no size", () => {
    const model = modelWithMenuRow();
    model.addNode({ scope: "a", key: "open:a.menu", roles: ["menu-opener"], opens: "a.menu" });
    model.addNode({ scope: "a", key: "surface:view", roles: ["pointer-surface"] });
    const findings = check(model, {
      name : "test",
      rules: [{ kind: "min-target", id: "size", why: "test", min: 20 }],
    });
    expect(findings.map((f) => `${f.status} ${f.subject}: ${f.message}`)).toEqual([
      "unverified a/open:a.menu: declares no size",
    ]);
  });
});

describe("review 3: machines under a profile", () => {
  const { button } = Pointer;
  const kinds = (def: Parameters<typeof machineIssues>[0]) =>
    machineIssues(def, TOUCH).map((issue) => `${issue.kind} ${issue.subject}`);

  it("treats a row only a mouse or a keyboard can fire as inert, and not as a fault", () => {
    const Both = machine("r3.both", "idle", [
      row("idle", "press", "held", { does: "begin" }),
      row("idle", "press", "idle", { when: eq(button, "right"), does: "begin" }),
      row("held", "release", "idle"),
      row("held", "cancel", "idle", { does: "undo", restores: true }),
      row("held", "key:Escape", "idle", { does: "undo", restores: true }),
    ]);
    expect(machineIssues(Both).map((issue) => issue.kind)).toEqual(["dead-row"]);

    const Ordered = machine("r3.ordered", "idle", [
      row("idle", "press", "idle", { when: eq(button, "right") }),
      row("idle", "press", "held", { does: "begin" }),
      row("held", "release", "idle"),
      row("held", "cancel", "idle", { does: "undo", restores: true }),
      row("held", "key:Escape", "idle", { does: "undo", restores: true }),
    ]);
    expect(machineIssues(Ordered)).toEqual([]);
    expect(kinds(Ordered)).toEqual([
      "inert-row idle --press--> idle [pointer.button = right]",
      "inert-row held --key:Escape--> idle: undo (restores)",
    ]);
  });

  it("reports what a platform loses through its inert rows", () => {
    const KeysOnly = machine("r3.keys", "idle", [
      row("idle", "press", "held"),
      row("held", "release", "idle"),
      row("held", "key:Escape", "idle", { does: "undo", restores: true }),
      row("held", "key:Tab", "aside", { does: "cycle" }),
      row("aside", "key:Tab", "held"),
    ]);
    expect(machineIssues(KeysOnly)).toEqual([
      {
        kind   : "no-cancel",
        subject: "aside",
        message:
          "the machine holds the input in aside with no desktop event that restores what it changed",
      },
    ]);
    expect(kinds(KeysOnly)).toEqual([
      "inert-row held --key:Escape--> idle: undo (restores)",
      "inert-row held --key:Tab--> aside: cycle",
      "inert-row aside --key:Tab--> held",
      "no-cancel held",
      "lost-behaviour undo",
      "lost-behaviour cycle",
    ]);
  });

  it("refuses an event name no host sends", () => {
    const Odd = machine("r3.odd", "idle", [row("idle", "Escape", "idle")]);
    expect(kinds(Odd)).toEqual(["unknown-event idle --Escape--> idle"]);
  });
});
