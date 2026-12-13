import {
  simple,
  nstructjs,
  Curve1D,
  BSplineCurve,
  Vector4,
  type DataAPI,
  type DataStruct,
} from "path.ux";

export const BrushTypes = {
  DRAW: 0,
  BLUR: 1,
} as const;

/** Points of the default falloff: 1 at the centre, easing down to 0 at the edge. */
const SMOOTH_FALLOFF = [
  [0, 1],
  [1 / 3, 1],
  [2 / 3, 0],
  [1, 0],
];

/** Sets a curve to the default falloff. */
export function setDefaultFalloff(curve: Curve1D) {
  curve.setGenerator("bspline");
  const spline = curve.generators.active as unknown as BSplineCurve;

  spline.reset(true);
  spline.deg = 3;
  for (const [x, y] of SMOOTH_FALLOFF) {
    spline.add(x, y, true);
  }
  spline.recalc = 1;
  spline.updateKnots();
  spline.update();
}

/**
 * A brush's settings. `radius` is in document pixels, `spacing` a fraction of the
 * diameter, and `falloff` is read at distance / radius for a weight from 0 to 1. A colour or a
 * falloff assigned to a brush is copied in, so a brush never shares one with an op or a widget.
 */
export class Brush extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.Brush {
  id       : int;
  name     : string;
  type     : int;
  radius   : double;
  spacing  : double;
  strength : double;
  color    : vec4;
  falloff  : Curve1D;
}
`
  );

  id = -1;
  name = "Brush";
  type: number = BrushTypes.DRAW;
  radius = 12;
  spacing = 0.15;
  strength = 1.0;
  private readonly _color = new Vector4([0.1, 0.1, 0.1, 1]);
  private readonly _falloff = new Curve1D();

  constructor() {
    super();
    setDefaultFalloff(this._falloff);
  }

  get color(): Vector4 {
    return this._color;
  }

  set color(color: Vector4) {
    this._color.load(color);
  }

  get falloff(): Curve1D {
    return this._falloff;
  }

  set falloff(curve: Curve1D) {
    this._falloff.load(curve);
  }

  /** The colour as text, so the UX model can hold it as a term. */
  get colorText() {
    return Array.from(this._color).join(",");
  }

  /**
   * The falloff as text, so the UX model can hold it as a term. Numbers are given at the 32-bit
   * precision a file keeps for the curve's generators, so a save and an Open change nothing in it.
   */
  get falloffText() {
    // a point's startco is the curve editor's scratch, written by a press that moves nothing
    return JSON.stringify(this._falloff.toJSON(), (key, value: unknown) => {
      if (key === "startco") {
        return undefined;
      }
      return typeof value === "number" ? Math.fround(value) : value;
    });
  }

  copyTo(b: Brush) {
    b.name = this.name;
    b.type = this.type;
    b.radius = this.radius;
    b.spacing = this.spacing;
    b.strength = this.strength;
    b.color.load(this.color);
    b.falloff.load(this.falloff);
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    // the panel writes tools.brushes[id].<field>, and what watches tools.brush.<field> is told too
    const alias = (...fields: string[]) =>
      function (this: { ctx?: { api?: { notifyChange(path: string): void } } }) {
        for (const field of fields) {
          this.ctx?.api?.notifyChange(`tools.brush.${field}`);
        }
      };
    st.int("id", "id", "Id").readOnly();
    st.string("name", "name", "Name").on("change", alias("name"));
    st.enum("type", "type", BrushTypes, "Type").on("change", alias("type"));
    st.float("radius", "radius", "Radius")
      .range(1, 256)
      .step(1)
      .decimalPlaces(0)
      .noUnits()
      .on("change", alias("radius"));
    st.float("spacing", "spacing", "Spacing")
      .range(0.02, 2)
      .step(0.01)
      .decimalPlaces(2)
      .noUnits()
      .on("change", alias("spacing"));
    st.float("strength", "strength", "Strength")
      .range(0, 1)
      .step(0.05)
      .decimalPlaces(2)
      .noUnits()
      .on("change", alias("strength"));
    st.color4("color", "color", "Color").on("change", alias("color", "colorText"));
    st.curve1d("falloff", "falloff", "Falloff").on("change", alias("falloff", "falloffText"));
    st.string("colorText", "colorText", "Color as Text").readOnly().noUndo();
    st.string("falloffText", "falloffText", "Falloff as Text").readOnly().noUndo();
    return st;
  }
}
simple.DataModel.register(Brush);
