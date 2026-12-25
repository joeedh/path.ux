import * as units from "../core/units";
import type { ToolPropertyBase, UnitSpec } from "../path-controller/toolsys/toolprop";
import type { UIBase } from "../core/ui_base";
import { modelNumberText } from "../core/base/ui_base_number_text";
import type { NumberWidget } from "../core/base/ui_base_numeric";

/** The members of a slider that the rounding reads. */
interface RoundingSlider extends NumberWidget {
  ctx: unknown;
  getAttribute(name: string): string | null;
  getPathMeta(ctx: never, path: string): ToolPropertyBase<unknown> | undefined;
}

/**
 * The decimal places a bound slider rounds its writes to, or undefined when it does not round.
 * A slider rounds only when `decimalPlaces` was chosen for its property, so a property left at the
 * default keeps every digit a drag gives it (J101). Nor does it round when a mounted model makes
 * the number's text, whose units path.ux doesn't know.
 */
export function writePlaces(slider: RoundingSlider): number | undefined {
  const path = slider.getAttribute("datapath");
  if (slider.integer || !path || !slider.ctx) {
    return undefined;
  }
  const prop = slider.getPathMeta(slider.ctx as never, path) as Partial<NumberWidget> | undefined;
  if (!prop?.numeric?.explicit.has("decimalPlaces")) {
    return undefined;
  }
  const widget = slider as unknown as UIBase;
  return modelNumberText(widget, widget.value) === undefined
    ? slider.numeric.decimalPlaces
    : undefined;
}

function showsOtherUnit({ base, display }: UnitSpec): boolean {
  return display !== base && display !== undefined && display !== "none";
}

/**
 * Rounds `value` to `places` decimals in the slider's display unit, so that the slider writes
 * the value it shows. Returns `value` unchanged when `places` is undefined.
 */
export function roundToShown(
  value: number,
  places: number | undefined,
  slider: RoundingSlider
): number {
  if (places === undefined || !Number.isFinite(value)) {
    return value;
  }

  const { base, display } = slider.units;
  const converts = showsOtherUnit(slider.units);
  if (!converts) {
    return Number(value.toFixed(places));
  }

  const shown = Number(units.convert(value, base, display).toFixed(places));
  return units.convert(shown, display, base);
}

/**
 * Widens a step that rounding at `places` decimals would swallow to one shown unit, keeping its
 * sign, so an arrow always moves the value.
 */
export function shownStep(
  step: number,
  places: number | undefined,
  slider: RoundingSlider
): number {
  if (places === undefined) {
    return step;
  }
  const { base, display } = slider.units;
  const unit = 10 ** -places;
  const converts = showsOtherUnit(slider.units);
  const least = converts
    ? Math.abs(units.convert(unit, display, base) - units.convert(0, display, base))
    : unit;
  return Math.sign(step) * Math.max(Math.abs(step), least);
}

/**
 * Rounds `value` as `roundToShown` does, then keeps it inside `[min, max]` by taking the nearest
 * shown value inside the range. A bound off the rounding grid is reached only when no shown value
 * lies inside the range at all.
 */
export function roundInRange(
  value: number,
  places: number | undefined,
  slider: RoundingSlider,
  min: number,
  max: number
): number {
  const clamp = (v: number) => Math.min(Math.max(v, min), max);
  if (places === undefined || !Number.isFinite(value)) {
    return clamp(value);
  }

  let rounded = roundToShown(clamp(value), places, slider);
  if (rounded > max) {
    rounded = toGrid(max, places, slider, Math.floor);
  } else if (rounded < min) {
    rounded = toGrid(min, places, slider, Math.ceil);
  }
  return clamp(rounded);
}

/** Moves `value` onto the shown grid with `snap`, in the slider's display unit. */
function toGrid(
  value: number,
  places: number,
  slider: RoundingSlider,
  snap: (x: number) => number
): number {
  const { base, display } = slider.units;
  const converts = showsOtherUnit(slider.units);
  const scale = 10 ** places;
  // the epsilon keeps a bound already on the grid, such as 0.29, from snapping a whole unit
  const eps = snap === Math.floor ? 1e-9 : -1e-9;
  if (!converts) {
    return snap(value * scale + eps) / scale;
  }
  const shown = snap(units.convert(value, base, display) * scale + eps) / scale;
  return units.convert(shown, display, base);
}
