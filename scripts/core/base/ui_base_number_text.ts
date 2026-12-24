/** Formats and parses numbers in a mounted model's own units, for widgets that show or take one. */
import * as units from "../units";
import { getPathNotifyGen } from "../../path-controller/controller/notify_gen";
import type { MountedPath } from "../../path-controller/controller/path_model";
import type { ContextLike } from "../../path-controller/controller/controller_abstract";
import type { UnitSpec } from "../../path-controller/toolsys/toolprop";
import type { NumberFormat } from "./ui_base_numeric";
import type { AnyUIBase } from "./ui_base_model";
import { mountedAt, ownedPath } from "./ui_base_model";

/**
 * Keeps the last text a widget got, since a slider asks for its label on each update and redraw.
 * Any path notification outdates it, since the model's units may have changed.
 */
interface CachedText {
  path: string;
  gen: number;
  value: number;
  text: string | undefined;
}
const cachedTexts = new WeakMap<object, CachedText>();

/** Finds the model that knows the number `elem` shows, on its own datapath or its owner's. */
function numberModel<CTX extends ContextLike>(elem: AnyUIBase<CTX>): MountedPath<CTX> | undefined {
  const owned = ownedPath(elem);
  return owned && mountedAt(elem.ctx, owned.path + owned.sub);
}

/** Returns the model's text for `value`, or undefined when path.ux formats it. */
export function modelNumberText<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  value: number
): string | undefined {
  const mounted = numberModel(elem);
  if (mounted?.model.formatNumber === undefined) {
    return undefined;
  }

  const { path } = mounted;
  const gen = getPathNotifyGen();
  const last = cachedTexts.get(elem);
  if (last?.path === path && last.gen === gen && Object.is(last.value, value)) {
    return last.text;
  }

  const text = formatWith(mounted, elem.ctx, value, false);
  cachedTexts.set(elem, { path, gen, value, text });
  return text;
}

/** Returns the model's text for `value` with every digit, which parses back to the same number. */
export function exactNumberText<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  value: number
): string | undefined {
  const mounted = numberModel(elem);
  return mounted && formatWith(mounted, elem.ctx, value, true);
}

function formatWith<CTX extends ContextLike>(
  { model, path }: MountedPath<CTX>,
  ctx: CTX,
  value: number,
  exact: boolean
): string | undefined {
  try {
    return model.formatNumber?.(ctx, path, value, { exact });
  } catch {
    // the path may be gone from the model while its widget is still up
    return undefined;
  }
}

/** Returns `value` as a user sees it, in the model's text or else in path.ux's with `format`. */
export function pathNumberText<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  value: number,
  format: NumberFormat = elem as NumberFormat
): string {
  const { numeric, units: spec } = format;
  return (
    modelNumberText(elem, value) ??
    units.buildString(value, spec?.base, numeric?.decimalPlaces, spec?.display)
  );
}

/**
 * Returns the number the model reads in typed text, NaN when it reads none, or undefined when
 * path.ux parses it.
 */
export function modelNumber<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  text: string
): number | undefined {
  const mounted = numberModel(elem);
  try {
    return mounted?.model.parseNumber?.(elem.ctx, mounted.path, text);
  } catch {
    return NaN;
  }
}

/** Returns the number that text typed in a widget with `spec`'s units means, or NaN. */
export function parseTyped(text: string, spec: UnitSpec): number {
  return units.parseValue(text, spec.base, spec.ui.editAsBaseUnit ? undefined : spec.display);
}

/** Returns the number typed text means, or NaN. A model's path reads its own units. */
export function parsePathNumber<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  text: string,
  spec: UnitSpec
): number {
  return modelNumber(elem, text) ?? parseTyped(text, spec);
}

/**
 * Tracks one edit of a mounted model's number in a focused text field. The field's text is rounded,
 * so the field applies it only after the user has edited it.
 */
export class NumberEdit<CTX extends ContextLike> {
  /** Whether the user changed the text since the focus. */
  edited = false;

  private constructor(
    private readonly box: AnyUIBase<CTX>,
    private readonly text: string,
    private readonly value: number
  ) {}

  /** Returns undefined unless `text` is what the model shows for `value`. */
  static begin<CTX extends ContextLike>(
    box: AnyUIBase<CTX>,
    text: string,
    value: number | undefined
  ): NumberEdit<CTX> | undefined {
    if (value === undefined || modelNumberText(box, value) !== text) {
      return undefined;
    }
    return new NumberEdit(box, text, value);
  }

  /**
   * Returns the number the field's text stands for. The starting text is the starting number, which
   * Escape restores, and text the widget wrote during the edit is `shown`, the number it wrote.
   */
  read(text: string, shown: number | undefined): number | undefined {
    if (text === this.text) {
      return this.value;
    }
    if (shown !== undefined && text === modelNumberText(this.box, shown)) {
      return shown;
    }
    return modelNumber(this.box, text);
  }
}
