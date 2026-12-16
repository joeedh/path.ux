/** A number's text in a mounted model's own units, for the widgets that show a number or take one. */
import * as units from "../units";
import { getPathStructureGen } from "../../path-controller/controller/pathwatch";
import type { MountedPath } from "../../path-controller/controller/path_model";
import type { ContextLike } from "../../path-controller/controller/controller_abstract";
import type { UIBase } from "../ui_base";
import { mountedAt, ownedPath } from "./ui_base_model";

type AnyUIBase<CTX extends ContextLike> = UIBase<CTX, any, any>;

/** How path.ux writes a number that no model has text for. */
interface NumberUnits {
  baseUnit?: string;
  displayUnit?: string;
  decimalPlaces?: number;
}

/** The last text a widget got, since a slider asks for its label on each update and redraw. */
interface CachedText {
  path: string;
  gen: number;
  value: number;
  text: string | undefined;
}
const cachedTexts = new WeakMap<object, CachedText>();

/** The model that knows the number `elem` shows: its datapath's, or a part of its owner's. */
function numberModel<CTX extends ContextLike>(elem: AnyUIBase<CTX>): MountedPath<CTX> | undefined {
  const owned = ownedPath(elem);
  return owned && mountedAt(elem.ctx, owned.path + owned.sub);
}

/** The model's text for `value`, or undefined when path.ux formats it. */
export function modelNumberText<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  value: number
): string | undefined {
  const mounted = numberModel(elem);
  if (mounted?.model.formatNumber === undefined) {
    return undefined;
  }

  const { path } = mounted;
  const gen = getPathStructureGen();
  const last = cachedTexts.get(elem);
  if (last?.path === path && last.gen === gen && Object.is(last.value, value)) {
    return last.text;
  }

  const text = formatWith(mounted, elem.ctx, value, false);
  cachedTexts.set(elem, { path, gen, value, text });
  return text;
}

/** The model's text for `value` with every digit, which parses back to the same number. */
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

/** `value` as a user sees it: the model's text, or path.ux's in `u`. */
export function pathNumberText<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  value: number,
  u: NumberUnits = elem
): string {
  return (
    modelNumberText(elem, value) ??
    units.buildString(value, u.baseUnit, u.decimalPlaces, u.displayUnit)
  );
}

/**
 * The number the model reads in typed text, NaN when it reads none, or undefined when path.ux
 * parses it.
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

/** The number typed text means, or NaN. A model's path reads its own units. */
export function parsePathNumber<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  text: string,
  u: NumberUnits = elem
): number {
  return modelNumber(elem, text) ?? units.parseValue(text, u.baseUnit, u.displayUnit);
}

/**
 * The model's number in a text field that has the focus. Its text has fewer digits than the
 * number, so the field applies its text only once it was edited.
 */
export class NumberEdit<CTX extends ContextLike> {
  /** The user changed the text since the focus. */
  edited = false;

  private constructor(
    private readonly box: AnyUIBase<CTX>,
    private readonly text: string,
    private readonly value: number
  ) {}

  /** Undefined unless `text` is what the model shows for `value`. */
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
   * The number the field's text stands for. The starting text is the starting number, which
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
