import { describe, expect, it } from "vitest";
import { BSplineCurve } from "../scripts/path-controller/curve/curve1d_bspline";
import { SplineTemplates } from "../scripts/path-controller/curve/curve1d_bspline_shared";

describe("BSplineCurve.evaluate", () => {
  it("gives the constant template the value 1 over its whole range", () => {
    const curve = new BSplineCurve();
    curve.loadTemplate(SplineTemplates.CONSTANT);

    for (const t of [0, 0.5, 0.9999, 1, 1.5]) {
      expect(curve.evaluate(t)).toBe(1);
    }
  });

  it("steps to the second value when both points have the same x", () => {
    const curve = new BSplineCurve();
    curve.reset(true);
    curve.add(0.5, 0.25);
    curve.add(0.5, 0.75);

    expect(curve.evaluate(0.4)).toBe(0.25);
    expect(curve.evaluate(0.5)).toBe(0.75);
    expect(curve.evaluate(0.6)).toBe(0.75);
  });

  it("returns a finite number at both ends of every template", () => {
    for (const [name, template] of Object.entries(SplineTemplates)) {
      const curve = new BSplineCurve();
      curve.loadTemplate(template);

      expect(curve.evaluate(0), name).toSatisfy(Number.isFinite);
      expect(curve.evaluate(1), name).toSatisfy(Number.isFinite);
    }
  });
});
