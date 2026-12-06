// Review 9, item 6: a second declaration that only adds fields refines the first, and one that
// gives a field another value names both values and keeps the first
import { describe, expect, it } from "vitest";
import { Model, scope } from "../../../scripts/uxmodel/model";

describe("review 9 item 6: a declaration read again with more or other fields", () => {
  it("merges a command whose attributes one reading lacks", () => {
    const model = new Model();
    model.addCommand({ id: "r9r.t", name: "T", reads: [], opaque: false, undoable: true });
    model.addCommand({ id: "r9r.t", name: "T", reads: [], opaque: false });
    model.addCommand({ id: "r9r.t", name: "T", reads: [], opaque: false, note: "saves" });
    expect(model.problems).toEqual([]);
    expect(model.commands.get("r9r.t")).toMatchObject({ undoable: true, note: "saves" });
  });

  it("merges a node restated with a label, and counts it as placed twice like an equal one", () => {
    const model = new Model();
    model.addScope(scope("a", "A"));
    model.addNode({ scope: "a", key: "cmd:r9r.t", roles: ["button"], command: "r9r.t" });
    model.addNode({
      scope  : "a",
      key    : "cmd:r9r.t",
      roles  : ["button"],
      command: "r9r.t",
      label  : "T",
    });
    // addNode places a control, so a second placement under one key is a second control
    expect(model.problems).toEqual([]);
    expect(model.repeatedKeys).toEqual(["the key cmd:r9r.t appears twice in the scope a"]);
    expect(model.nodes.get("a/cmd:r9r.t")?.label).toBe("T");
  });

  it("takes a keymap's bindings for distinct chords in any order, and keeps order where a chord repeats", () => {
    const model = new Model();
    const S = { chord: "S", command: "save" };
    const O = { chord: "O", command: "open" };
    model.addKeymap({ id: "k", bindings: [S, O] });
    model.addKeymap({ id: "k", bindings: [O, S] });
    expect(model.problems).toEqual([]);
    const twice = { chord: "S", command: "store" };
    model.addKeymap({ id: "j", bindings: [S, twice] });
    model.addKeymap({ id: "j", bindings: [twice, S] });
    expect(model.problems).toHaveLength(1);
    expect(model.problems[0]).toMatch(/^two different keymaps share the id j: bindings is /);
  });

  it("names both values of a field the readings disagree on, and keeps the first", () => {
    const model = new Model();
    model.addCommand({ id: "r9r.t", name: "T", reads: [], opaque: false, undoable: true });
    model.addCommand({ id: "r9r.t", name: "T", reads: [], opaque: false, undoable: false });
    expect(model.problems).toEqual([
      "two different commands share the id r9r.t: undoable is true in the first and false in the second, and the first is kept",
    ]);
    expect(model.commands.get("r9r.t")?.undoable).toBe(true);
  });
});
