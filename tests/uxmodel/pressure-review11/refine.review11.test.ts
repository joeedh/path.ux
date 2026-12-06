// Review 11, C and D: second declarations under one id, on honest shapes
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { Model, scope } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);

const mode = state("r11d.mode", enumOf("R11DMode", "edit", "view"));
const Save = tool({ id: "r11d.save", name: "Save", run: () => {} });

describe("review 11 C: one tool twice in one scope", () => {
  it("with the same condition: only unique-keys speaks", () => {
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar()
          .tool(Save, { present: eq(mode, "edit") })
          .tool(Save, { present: eq(mode, "edit") });
      })
    );
    const out = check(app.model, rulesFor(app.model, "t", []));
    expect(pick(out, ["well-formed"])).toEqual([]);
  });

  it("with exclusive conditions, so never both at once", () => {
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar()
          .tool(Save, { present: eq(mode, "edit") })
          .tool(Save, { present: eq(mode, "view") });
      })
    );
    const out = check(
      app.model,
      rulesFor(app.model, "t", [{ kind: "unique-keys", id: "uk", why: "" }])
    );
    // one id, two declarations that disagree on present: a problem local to the node that names
    // both conditions, and no judgement of unique-keys on whether they meet
    expect(pick(out, ["well-formed"])).toEqual([
      "well-formed violated model: the node a/cmd:r11d.save is declared twice, and the two differ: present is r11d.mode = edit in the first and r11d.mode = view in the second, and the first is kept",
    ]);
    expect(pick(out, ["uk"])).toEqual([
      expect.stringMatching(/^uk unverified nodes: .*the node a\/cmd:r11d.save is declared twice/),
    ]);
  });
});

describe("review 11 D: a second declaration that adds a field", () => {
  const base = () => {
    const model = new Model();
    model.addScope(scope("a", "a"));
    model.addTerm(mode);
    return model;
  };
  it("a node restated with a label added", () => {
    const model = base();
    model.addNode({ scope: "a", key: "k", roles: ["r"] });
    model.addNode({ scope: "a", key: "k", roles: ["r"], label: "K" });
    expect(model.problems).toEqual([]);
    expect(model.nodes.get("a/k")?.label).toBe("K");
  });
  it("a node restated with a subject added", () => {
    const model = base();
    model.addNode({ scope: "a", key: "k", roles: ["r"], command: "c" });
    model.addNode({ scope: "a", key: "k", roles: ["r"], command: "c", subject: "r11d.mode" });
    // subject is recorded beside the key, read by no rule; its absence says only "not stated"
    expect(model.problems).toEqual([]);
  });
  it("a machine restated with one more handler's writes", () => {
    const model = base();
    const rows = [
      row("idle", "press", "idle", { does: "a" }),
      row("idle", "move", "idle", { does: "b" }),
    ];
    model.addMachine(machine("m", "idle", rows, undefined, { a: [] }));
    model.addMachine(machine("m", "idle", rows, undefined, { a: [], b: [] }));
    // "a handler left out may write anything", so b's entry only adds what was not stated
    expect(model.problems).toEqual([]);
  });
  it("a command restated with writes added", () => {
    const model = base();
    model.addCommand({ id: "c", name: "C", opaque: false, reads: [] });
    model.addCommand({ id: "c", name: "C", opaque: false, reads: [], writes: [mode] });
    expect(model.problems).toEqual([]);
  });
  it("a node restated without present is a conflict", () => {
    const model = base();
    model.addNode({ scope: "a", key: "k", roles: ["r"], present: eq(mode, "edit") });
    model.addNode({ scope: "a", key: "k", roles: ["r"] });
    expect(model.problems.join()).toMatch(/present/);
  });
  it("a cyclic value in a conflict", () => {
    const model = base();
    const a: Record<string, unknown> = { x: 1 };
    a.self = a;
    const b: Record<string, unknown> = { x: 2 };
    b.self = b;
    model.addNode({ scope: "a", key: "k", roles: ["r"], note: a as never });
    model.addNode({ scope: "a", key: "k", roles: ["r"], note: b as never });
    expect(model.problems.join()).toMatch(/cycle/);
  });
});
