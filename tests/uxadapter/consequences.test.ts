import { describe, expect, test } from "vitest";

import { buildModel } from "../../scripts/uxadapter/build";
import { buildKinds, DeclarationCheck } from "../../scripts/uxadapter/declare";
import type { ControlWritesDecl, Declarations } from "../../scripts/uxadapter/types";
import { appRead, goodDeclarations } from "./fixture";

/** Builds the fixture app with `controlWrites` added to the good declarations. */
function build(controlWrites: ControlWritesDecl[]) {
  const good = goodDeclarations();
  const decl: Declarations = {
    ...good,
    controlWrites: [...(good.controlWrites ?? []), ...controlWrites],
  };
  const check = new DeclarationCheck();
  const { model } = buildModel(
    { ...appRead(), kinds: buildKinds(decl.kinds ?? [], check) },
    decl,
    check
  );
  return { model, errors: check.errors };
}

const HEIGHT = "properties/prop:doc.height";

describe("a hand-declared control write's consequences", () => {
  test("may name a read-only term, and the node writes it after its own terms", () => {
    const { model, errors } = build([
      { node: HEIGHT, writes: ["doc.height"], consequences: ["doc.width"], note: "" },
    ]);
    expect(errors).toEqual([]);
    expect(model.nodes.get(HEIGHT)?.writes?.map((t) => t.path)).toEqual([
      "doc.height",
      "doc.width",
    ]);
  });

  test("fail the build when one names no term", () => {
    const { errors } = build([
      { node: HEIGHT, writes: ["doc.height"], consequences: ["doc.nothing"], note: "" },
    ]);
    expect(errors).toEqual([
      `the control ${HEIGHT} is declared to move doc.nothing, which is no term of the model`,
    ]);
  });

  test("do not let `writes` name a read-only term", () => {
    const { errors } = build([
      { node: HEIGHT, writes: ["doc.width"], consequences: ["doc.width"], note: "" },
    ]);
    expect(errors).toEqual([
      `the control ${HEIGHT} is declared to write doc.width, which is read-only`,
    ]);
  });
});
