// Review 8, item 1: a problem in the model withdraws every decided result, since any of them may
// rest on the declaration the problem is about
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const formOf = (model: Model) => JSON.parse(JSON.stringify(schemaToJSON(model))) as SchemaJSON;
const decided = (out: readonly Finding[]) =>
  out
    .filter((f) => f.status === "proved" || f.status === "observed" || f.status === "violated")
    .map((f) => `${f.rule} ${f.status}: ${f.message}`);

const flag = state("r8p.flag", bool);
const rules: Rule[] = [
  { kind: "enabled", id: "en", why: "", command: "q1.x", when: eq(flag, false), expect: true },
  { kind: "route", id: "rt", why: "", commands: { ids: ["q1.x"] }, anyOf: ["button"] },
];

function twinTools() {
  const doc = { flag: false };
  const A = tool({
    id      : "q1.x",
    name    : "A",
    requires: eq(flag, true),
    reads   : [flag],
    run     : () => {},
  });
  const B = tool({ id: "q1.x", name: "B", run: () => {} });
  const app = appOf(
    doc,
    new Probe<typeof doc>("a", [keymap("a.keys", [["X", B]])], (ux) => {
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(A);
    })
  );
  return app;
}

describe("review 8 item 1: a model problem withdraws every decided result", () => {
  it("proves nothing about a command id two tools share, live", () => {
    const app = twinTools();
    expect(app.click("a/cmd:q1.x")).toBe(false);
    const out = check(app.model, rulesFor(app.model, "t", rules));
    expect(decided(out)).toEqual([
      'well-formed violated: two different commands share the id q1.x: name is "A" in the first and "B" in the second; requires is {"op":"eq","term":"r8p.flag","value":true} in the first and absent in the second; reads is ["r8p.flag"] in the first and [] in the second, and the first is kept',
    ]);
    for (const id of ["en", "rt"]) {
      const finding = out.find((f) => f.rule === id);
      expect(finding?.status).toBe("unverified");
      expect(finding?.message).toContain("but two different commands share the id q1.x");
    }
  });

  it("proves nothing about it once read from JSON, where the problem is the form's own", () => {
    const read = schemaFromJSON(formOf(twinTools().model), { protocols: [], terms: [flag] }).model;
    const problem =
      'two different commands share the id q1.x: name is "A" in the first and "B" in the second; requires is {"op":"eq","term":"r8p.flag","value":true} in the first and absent in the second; reads is ["r8p.flag"] in the first and [] in the second, and the first is kept';
    // review 9: the form carries a problem about a declaration it could not hold, and the reader
    // reports it as the live model does
    expect(read.formProblems).toEqual([]);
    expect(read.dropped).toEqual([problem]);
    const out = check(read, rulesFor(read, "t", rules));
    expect(decided(out)).toEqual([`well-formed violated: ${problem}`]);
    expect(out.find((f) => f.rule === "en")?.message).toContain(
      "but two different commands share the id q1.x"
    );
  });

  it("keeps the finding that states the problem itself", () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addNode({ scope: "a", key: "cmd:r8p.save", roles: ["button"] });
    model.addNode({ scope: "a", key: "cmd:r8p.save", roles: ["menu-item"] });
    const out = check(model, rulesFor(model, "t", [{ kind: "unique-keys", id: "uk", why: "" }]));
    expect(decided(out)).toEqual([
      'uk violated: the key cmd:r8p.save appears twice in the scope a: roles is ["button"] in the first and ["menu-item"] in the second, and the first is kept',
    ]);
    // without the unique-keys rule the problem is reported as well-formed
    expect(decided(check(model, rulesFor(model, "t", [])))).toEqual([
      'well-formed violated: the key cmd:r8p.save appears twice in the scope a: roles is ["button"] in the first and ["menu-item"] in the second, and the first is kept',
    ]);
  });

  // the exempt problems: rows that neither the host nor the analysis fires
  const deadRow = (on: string) => {
    const doc = { acted: 0 };
    const Act = tool({ id: "r8p.act", name: "Act", writes: [], run: () => void doc.acted++ });
    const def = machine("k", "idle", [
      row("idle", on, "armed"),
      row("armed", "release", "idle", { command: Act.id }),
      row("armed", "key:Escape", "idle", { restores: true }),
    ]);
    const app = appOf(
      doc,
      new Probe<typeof doc>("ed", [keymap("ed.keys", [["Escape", Act]])], (ux) => {
        ux.menu("m", "M").tool(Act);
        ux.surface("view", { facts: () => new Map(), machines: [[def, {}]] });
      })
    );
    return { app, doc };
  };

  it.each(["key:Escape", "command:r8p.none"])(
    "exempts a %s start row, which the host never fires and the analysis treats as absent",
    (on) => {
      const { app, doc } = deadRow(on);
      const gesture: Rule = {
        kind    : "route",
        id      : "rt",
        why     : "",
        commands: { ids: ["r8p.act"] },
        anyOf   : ["gesture"],
      };
      const out = check(app.model, rulesFor(app.model, "t", [gesture]));
      expect(out.find((f) => f.rule === "rt")?.status).toBe("violated");
      // the host agrees: no input starts the machine, so no release runs act through it
      expect(app.surfaces.has("ed/surface:view")).toBe(true);
      app.pressKey("Escape");
      for (const name of ["press", "move", "release"]) {
        app.pointer("ed/surface:view", name);
      }
      expect(app.trace.every((e) => e.step === undefined)).toBe(true);
      expect(doc.acted).toBe(1);
    }
  );
});
