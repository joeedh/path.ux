import { describe, expect, test } from "vitest";
import { Curve1D, getDataPathToolOp, Vector3, Vector4, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { sameValue, setsHeldValue } from "../../paint/core/toolstack";
import { ToolModes } from "../../paint/model/toolsettings";

// J91: a bound control's write of the value its path already holds is declined, so opening the
// colour picker is no edit. A write that may differ in a way the compare cannot see never is

function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const color = `tools.brushes[${state.tools.activeBrush}].color`;
  return { state, ctx, color };
}

/** A bound control's write of `value` to `path`. */
function write(ctx: ContextLike, path: string, value: unknown) {
  const op = getDataPathToolOp().create(ctx, path, value, path);
  if (!op) {
    throw new Error(`no write for ${path}`);
  }
  return op;
}

describe("setsHeldValue (J91)", () => {
  test("a colour equal by element to the one held is declined", () => {
    const { ctx, color } = setup();
    const held = ctx.api.getValue(ctx, color) as Vector4;
    expect(setsHeldValue(ctx, write(ctx, color, new Vector4(held)))).toBe(true);
  });

  test("a different colour is not", () => {
    const { ctx, color } = setup();
    const other = new Vector4(ctx.api.getValue(ctx, color) as Vector4);
    other[0] = other[0] === 0.5 ? 0.25 : 0.5;
    expect(setsHeldValue(ctx, write(ctx, color, other))).toBe(false);
  });

  test("an enum's held value is declined, and another is not", () => {
    const { ctx } = setup();
    const held = ctx.api.getValue(ctx, "tools.mode") as number;
    const other = held === ToolModes.PAINT ? ToolModes.SHAPE : ToolModes.PAINT;
    expect(setsHeldValue(ctx, write(ctx, "tools.mode", held))).toBe(true);
    expect(setsHeldValue(ctx, write(ctx, "tools.mode", other))).toBe(false);
  });

  test("a mass-set write of the held value is never declined", () => {
    const { ctx, color } = setup();
    const op = write(ctx, color, new Vector4(ctx.api.getValue(ctx, color) as Vector4));
    op.inputs.massSetPath.setValue("tools.brushes[{$.id}].color");
    expect(setsHeldValue(ctx, op)).toBe(false);
  });

  test("a flag-bit write of the held value is never declined", () => {
    const { ctx } = setup();
    const op = write(ctx, "tools.mode", ctx.api.getValue(ctx, "tools.mode"));
    op.inputs.useFlagBit.setValue(true);
    expect(setsHeldValue(ctx, op)).toBe(false);
  });
});

describe("sameValue (J91)", () => {
  test("vectors are compared by element, and one of another length differs", () => {
    expect(sameValue(new Vector3([1, 2, 3]), new Vector3([1, 2, 3]))).toBe(true);
    expect(sameValue(new Vector3([1, 2, 3]), new Vector4([1, 2, 3, 0]))).toBe(false);
    expect(sameValue([1, 2, 3], [1, 2, 3, 4])).toBe(false);
  });

  test("the same object handed back is never the same value, since it may have changed (J87)", () => {
    const v = new Vector4([1, 2, 3, 4]);
    expect(sameValue(v, v)).toBe(false);
    const curve = new Curve1D();
    expect(sameValue(curve, curve)).toBe(false);
  });

  test("curves are compared by equals", () => {
    const a = new Curve1D();
    const b = new Curve1D();
    b.loadJSON(a.toJSON());
    expect(sameValue(a, b)).toBe(true);
  });
});
