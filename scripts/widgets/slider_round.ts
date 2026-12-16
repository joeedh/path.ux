import * as units from "../core/units";
import type { ToolProperty } from "../path-controller/toolsys/toolprop";
import type { UIBase } from "../core/ui_base";
import { modelNumberText } from "../core/base/ui_base_number_text";

/** The members of a slider that the rounding reads. */
interface RoundingSlider {
  ctx: unknown;
  decimalPlaces?: number;
  isInt?: boolean;
  baseUnit?: string;
  displayUnit?: string;
  getAttribute(name: string): string | null;
  getPathMeta(ctx: never, path: string): ToolProperty<unknown> | undefined;
}

/**
 * The decimal places a bound slider rounds its writes to, or undefined when it does not round.
 * A slider rounds only when its property set `decimalPlaces` itself, so a property left at the
 * default keeps every digit a drag gives it (J101). Nor does it round when a mounted model makes
 * the number's text, whose units path.ux doesn't know.
 */
export function writePlaces(slider: RoundingSlider): number | undefined {
  const path = slider.getAttribute("datapath");
  if (slider.isInt || !path || !slider.ctx || slider.decimalPlaces === undefined) {
    return undefined;
  }
  const prop = slider.getPathMeta(slider.ctx as never, path) as
    { decimalPlacesSet?: boolean } | undefined;
  if (!prop?.decimalPlacesSet) {
    return undefined;
  }
  const widget = slider as unknown as UIBase;
  return modelNumberText(widget, widget.value) === undefined ? slider.decimalPlaces : undefined;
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

  const { baseUnit, displayUnit } = slider;
  const converts = displayUnit !== baseUnit && displayUnit !== undefined && displayUnit !== "none";
  if (!converts) {
    return Number(value.toFixed(places));
  }

  const shown = Number(units.convert(value, baseUnit, displayUnit).toFixed(places));
  return units.convert(shown, displayUnit, baseUnit);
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
  const { baseUnit, displayUnit } = slider;
  const unit = 10 ** -places;
  const converts = displayUnit !== baseUnit && displayUnit !== undefined && displayUnit !== "none";
  const least = converts
    ? Math.abs(units.convert(unit, displayUnit, baseUnit) - units.convert(0, displayUnit, baseUnit))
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
  const { baseUnit, displayUnit } = slider;
  const converts = displayUnit !== baseUnit && displayUnit !== undefined && displayUnit !== "none";
  const scale = 10 ** places;
  // the epsilon keeps a bound already on the grid, such as 0.29, from snapping a whole unit
  const eps = snap === Math.floor ? 1e-9 : -1e-9;
  if (!converts) {
    return snap(value * scale + eps) / scale;
  }
  const shown = snap(units.convert(value, baseUnit, displayUnit) * scale + eps) / scale;
  return units.convert(shown, displayUnit, baseUnit);
}
