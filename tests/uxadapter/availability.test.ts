import { describe, expect, test } from "vitest";

import { rulesFor } from "../../scripts/uxmodel/check";
import { Selection } from "../../scripts/uxmodel/library";
import { predText } from "../../scripts/uxmodel/predicate";
import { buildModel, type AppRead } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import type { Declarations } from "../../scripts/uxadapter/types";
import { appRead, facts, goodDeclarations } from "./fixture";

// when a command may run, and the protocols an editor claims, as the caller declares them

/** The fixture app with a `canRun` on app.undo. */
function undoCanRun(): AppRead {
  const read = appRead();
  return {
    ...read,
    facts: (id) => (id === "app.undo()" ? { ...facts(id), hasCanRun: true } : facts(id)),
  };
}

function build(decl: Declarations, read = undoCanRun()) {
  const check = new DeclarationCheck();
  const built = buildModel(read, decl, check);
  return { ...built, errors: check.errors };
}

describe("availability", () => {
  test("a requires is the command's closed precondition, and the command is not opaque", () => {
    const { errors, model, side } = build({
      ...goodDeclarations(),
      availability: { "app.undo()": { requires: (p) => p.atLeast("doc.layers", 2) } },
    });
    expect(errors).toEqual([]);
    const undo = model.commands.get("app.undo()");
    expect(undo?.opaque).toBe(false);
    expect(undo?.requires && predText(undo.requires)).toBe("doc.layers has at least 2");
    expect(undo?.requires && model.terms.get("doc.layers")).toBeDefined();
    expect(side.issues).toEqual([]);
  });

  test("an opaque command keeps its reason in the side table", () => {
    const { errors, model, side } = build({
      ...goodDeclarations(),
      availability: { "app.undo()": { opaque: "reads the pointer" } },
    });
    expect(errors).toEqual([]);
    expect(model.commands.get("app.undo()")?.opaque).toBe(true);
    expect(model.commands.get("app.undo()")?.requires).toBeUndefined();
    expect(side.opaque).toEqual({ "app.undo()": "reads the pointer" });
  });

  test("a canRun with no declaration is an issue, and the command stays opaque", () => {
    const { errors, model, side } = build(goodDeclarations());
    expect(errors).toEqual([]);
    expect(model.commands.get("app.undo()")?.opaque).toBe(true);
    expect(side.issues).toEqual([
      "the command app.undo() has a canRun, and neither a requires nor a reason it is opaque",
    ]);
  });

  test("a declaration for a tool with no canRun, or for no command, fails the read", () => {
    const { errors } = build(
      {
        ...goodDeclarations(),
        availability: {
          "app.undo()": { requires: (p) => p.nonEmpty("doc.layers") },
          "app.gone()": { opaque: "nothing" },
        },
      },
      appRead()
    );
    expect(errors).toEqual([
      "the command app.gone() declares when it may run, and no route names it",
      "the command app.undo() declares when it may run, and its tool has no canRun",
    ]);
  });

  test("a requires that reads a path the model lacks fails the read", () => {
    const { errors } = build({
      ...goodDeclarations(),
      availability: { "app.undo()": { requires: (p) => p.eq("toolstack.canUndo", true) } },
    });
    expect(errors).toEqual([
      "the requires of app.undo() reads toolstack.canUndo, which is no term of the model",
    ]);
  });
});

describe("writes", () => {
  test("a command's writes are its terms, and what no term holds goes in its note", () => {
    const { errors, model, side } = build({
      ...goodDeclarations(),
      availability: {
        "app.undo()": {
          requires: (p) => p.nonEmpty("doc.layers"),
          writes  : ["doc.layers"],
          outside : "the pixels of the layer",
        },
      },
    });
    expect(errors).toEqual([]);
    const undo = model.commands.get("app.undo()");
    expect(undo?.writes).toEqual([model.terms.get("doc.layers")]);
    expect(undo?.note).toBe("also changes the pixels of the layer");
    expect(side.provenance["writes:app.undo()"]?.from).toBe("declared");
  });

  test("a tool with no canRun may declare its writes alone, and a command with none says nothing", () => {
    const { errors, model, side } = build(
      { ...goodDeclarations(), availability: { "app.undo()": { writes: [] } } },
      appRead()
    );
    expect(errors).toEqual([]);
    expect(model.commands.get("app.undo()")?.writes).toEqual([]);
    expect(model.commands.get("app.undo()")?.opaque).toBe(false);
    expect([...model.commands.values()].filter((c) => c.writes === undefined).length).toBe(
      model.commands.size - 1
    );
    expect(side.issues).toEqual([]);
  });

  test("writes alone for a tool with a canRun leave its precondition undeclared", () => {
    const { errors, model, side } = build({
      ...goodDeclarations(),
      availability: { "app.undo()": { writes: [] } },
    });
    expect(errors).toEqual([]);
    expect(model.commands.get("app.undo()")?.opaque).toBe(true);
    expect(side.issues).toEqual([
      "the command app.undo() has a canRun, and neither a requires nor a reason it is opaque",
    ]);
  });

  test("a write of a path the model lacks, or an outside with no writes, fails the read", () => {
    const { errors } = build(
      {
        ...goodDeclarations(),
        availability: { "app.undo()": { writes: ["doc.gone"] } },
      },
      appRead()
    );
    expect(errors).toEqual(["the command app.undo() writes doc.gone, which is not a term"]);
    const outside = build({
      ...goodDeclarations(),
      availability: { "app.undo()": { opaque: "reads the pointer", outside: "a file" } },
    });
    expect(outside.errors).toEqual([
      "the command app.undo() says what it changes outside every term, and no writes",
    ]);
  });
});

describe("claims", () => {
  const claim = (state: Record<string, string>, actions: Record<string, string> = {}) => ({
    protocol: Selection,
    scope   : "layers",
    kind    : "Layer",
    state,
    actions,
    why: "the layer list",
  });

  test("a claim binds the model's own terms and kind, and its rules expand", () => {
    const { errors, model, side } = build({
      ...goodDeclarations(),
      claims: [claim({ items: "doc.layers" }, { selectAll: "app.undo()" })],
    });
    expect(errors).toEqual([]);
    const [impl] = model.implementations;
    expect(impl.state.items).toBe(model.terms.get("doc.layers"));
    expect(impl.args.kind).toBe(model.kinds.get("Layer"));
    expect(side.claims).toEqual([
      { protocol: "Selection", scope: "layers", why: "the layer list" },
    ]);
    const ids = rulesFor(model, "desktop", []).rules.map((rule) => rule.id);
    expect(ids).toContain("Selection.selectAll.route@layers");
  });

  test("a claim that names what the model lacks fails the read", () => {
    const { errors } = build({
      ...goodDeclarations(),
      claims: [{ ...claim({ items: "doc.gone" }, { selectAll: "app.gone()" }), kind: "Gone" }],
    });
    expect(errors).toEqual([
      "the claim of Selection in layers names the kind Gone, which no kind declares",
      "the claim of Selection in layers binds selectAll to app.gone(), which is no command of the model",
      "the claim of Selection in layers names doc.gone, which is no term of the model",
    ]);
  });
});

describe("side tables of what is not claimed, and what a loaded file breaks", () => {
  test("each goes in its side table as declared", () => {
    const { errors, side, model } = build({
      ...goodDeclarations(),
      notClaimed: [{ protocol: "Clipboard", why: "nothing holds it" }],
      invariants: (p) => [
        {
          id             : "has-a-layer",
          holds          : p.nonEmpty("doc.layers"),
          why            : "read",
          brokenByLoading: "a file with none",
        },
        { id: "two", holds: p.nonEmpty("doc.layers"), why: "read" },
      ],
    });
    expect(errors).toEqual([]);
    expect(side.notClaimed).toEqual([{ protocol: "Clipboard", why: "nothing holds it" }]);
    expect(side.brokenByLoading).toEqual({ "has-a-layer": "a file with none" });
    expect(model.implementations).toEqual([]);
  });
});
