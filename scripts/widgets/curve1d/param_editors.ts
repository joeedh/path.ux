import type { Container } from "../../core/ui";
import {
  BounceCurve,
  EaseCurve,
  ElasticCurve,
  RandCurve,
} from "../../path-controller/curve/curve1d_anim";
import { CurveEditor, registerCurveEditor, type CurveEditorBinding } from "./curve_editor";

/** The equation curve's editor: one text box, bound to `active.equation`. */
export class EquationCurveEditor extends CurveEditor {
  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);

    container.row().prop(this.subPath("active.equation"), 0, binding.massPath("active.equation"));
    container.label("Equation");
  }
}

/** The Gaussian curve's editor: height, offset and deviation. */
export class GuassianCurveEditor extends CurveEditor {
  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);

    for (const key of ["height", "offset", "deviation"]) {
      container.prop(this.subPath(`active.${key}`), 0, binding.massPath(`active.${key}`));
    }
  }
}

/**
 * The editor of a curve whose parameters its `define().params` lists: a check for each boolean
 * parameter and a slider for each other one, as the curve's datapath struct maps them.
 */
export class ParamCurveEditor extends CurveEditor {
  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);

    const gen = this.curve()?.generators.active;
    const params = (
      gen?.constructor as { define?(): { params?: Record<string, unknown> } }
    )?.define?.().params;

    for (const key in params) {
      container.prop(this.subPath(`active.${key}`), 0, binding.massPath(`active.${key}`));
    }
  }
}

registerCurveEditor("EquationCurve", EquationCurveEditor);
registerCurveEditor("GuassianCurve", GuassianCurveEditor);
for (const cls of [BounceCurve, ElasticCurve, EaseCurve, RandCurve]) {
  registerCurveEditor(cls.define().typeName, ParamCurveEditor);
}
