import { describe, expect, test } from "vitest";

import { buildModel, type AppRead } from "../../scripts/uxadapter/build";
import { surfaceMatchKey } from "../../scripts/uxadapter/build_machines";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { type Declarations, type SurfaceDecl } from "../../scripts/uxadapter/types";
import { eq } from "../../scripts/uxmodel/predicate";
import { appRead, goodDeclarations } from "./fixture";

// Machines and their surfaces declared to the adapter, checked like the rest of the declarations

const SURFACE: SurfaceDecl = {
  scope      : "layers",
  key        : "surface:view",
  selector   : "canvas",
  machines   : ["layers.drag"],
  rawHandlers: 1,
  why        : "the list's drag area",
};

/** The app read with the surface's selector matching once in each layers area. */
function read(matches = 1): AppRead {
  const base = appRead();
  return {
    ...base,
    states: base.states.map((s) => ({
      ...s,
      areas: s.areas.map((area) =>
        area.scope === "layers"
          ? {
              ...area,
              familyMatches: { ...area.familyMatches, [surfaceMatchKey(SURFACE)]: matches },
            }
          : area
      ),
    })),
  };
}

function declarations(over: Partial<Declarations> = {}): Declarations {
  return {
    ...goodDeclarations(),
    facts   : [{ name: "pointer.target", values: ["none", "layer"], typeName: "Target" }],
    machines: [
      {
        id         : "layers.drag",
        initial    : "idle",
        live       : (p) => p.eq("tools.mode", "PAINT"),
        transitions: (_p, fact) => [
          { from: "idle", on: "press", to: "dragging", when: eq(fact("pointer.target"), "layer") },
          { from: "dragging", on: "release", to: "idle", command: "app.undo" },
        ],
        writes     : { drop: ["doc.activeLayer"] },
      },
    ],
    surfaces: [SURFACE],
    ...over,
  };
}

describe("machines and surfaces in the declarations", () => {
  test("a declared machine, its surface and a gesture route for each row with a command", () => {
    const check = new DeclarationCheck();
    const { model } = buildModel(read(), declarations(), check);
    expect(check.errors).toEqual([]);
    expect(model.machines.get("layers.drag")?.transitions).toHaveLength(2);
    expect(model.surfaces.get("layers/surface:view")?.machines).toEqual(["layers.drag"]);
    expect(model.nodes.get("layers/surface:view")?.roles).toEqual(["pointer-surface"]);
    expect(
      model.routes.filter((r) => r.via === "gesture").map((r) => [r.command, r.machine])
    ).toEqual([["app.undo", "layers.drag"]]);
    // the command a row runs is a command of the model, made from its route
    expect(model.commands.has("app.undo")).toBe(true);
  });

  test("an unknown scope, fact, command, machine, term or selector fails the check", () => {
    const check = new DeclarationCheck();
    buildModel(
      read(0),
      declarations({
        machines: [
          {
            id         : "layers.drag",
            initial    : "idle",
            transitions: (_p, fact) => [
              { from: "idle", on: "press", to: "idle", when: eq(fact("pointer.speed"), "fast") },
              { from: "idle", on: "release", to: "idle", command: "app.nothing" },
            ],
            writes     : { drop: ["doc.depth"] },
          },
          { id: "loose", initial: "idle", transitions: () => [] },
        ],
        surfaces: [
          { ...SURFACE, machines: ["layers.drag", "layers.hover"] },
          { ...SURFACE, scope: "timeline", key: "surface:strip" },
        ],
      }),
      check
    );
    expect(check.errors).toEqual([
      "the machine layers.drag reads the fact pointer.speed, which is not declared",
      "the machine layers.drag's handler drop writes doc.depth, which is not a term",
      "the machine layers.drag has a row that runs app.nothing, which no registry holds",
      "the machine loose is declared, and no surface runs it",
      "the surface layers/surface:view runs the machine layers.hover, which is not declared",
      "the surface layers/surface:view selects canvas, which matched nothing",
      "the surface timeline/surface:strip is in the scope timeline, which the app does not show",
    ]);
  });

  test("a selector that matches twice in one area fails the check", () => {
    const check = new DeclarationCheck();
    buildModel(read(2), declarations(), check);
    expect(check.errors).toEqual([
      "the surface layers/surface:view selects canvas, which matched twice in one area",
    ]);
  });
});
