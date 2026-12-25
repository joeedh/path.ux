/** Fills in how a widget shows a number, from its property and from DOM attributes. */
import type { ContextLike } from "../../path-controller/controller/controller_abstract";
import type { FieldSet, FieldValues } from "../../path-controller/toolsys/props/category";
import type { Numeric, UnitSpec } from "../../path-controller/toolsys/toolprop";
import { Integer, ToolPropertyBase } from "../../path-controller/toolsys/toolprop";
import type { AnyUIBase } from "./ui_base_model";

/** What a widget that shows a number holds. */
export interface NumberWidget {
  numeric: Numeric;
  /** Set when the widget shows whole numbers. */
  integer?: Integer;
  units: UnitSpec;
}

/**
 * What says how a number is shown, on any widget or property. One that does not show or hold a
 * number has none of it.
 */
export type NumberFormat = Partial<NumberWidget>;

/** Makes `to` show numbers as `from` does, with copies of its own. */
export function copyNumber(from: NumberWidget, to: NumberWidget): void {
  from.numeric.copyTo(to.numeric);
  from.units.copyTo(to.units);
  if (from.integer) {
    from.integer.copyTo((to.integer ??= new Integer()));
  } else {
    to.integer = undefined;
  }
}

/** A text that is different whenever `copyNumber` would copy something different. */
export function numberKey({ numeric, integer, units }: NumberWidget): string {
  const sets = [numeric, numeric.ui, integer, units, units.ui];
  return JSON.stringify(sets.map((set) => set && [set._values, ...set.explicit]));
}

/** Whether the `integer` attribute asks for whole numbers, or undefined when it is not there. */
export function integerAttr(dom: Element): boolean | undefined {
  const text = dom.getAttribute("integer")?.trim().toLowerCase();
  // "null" is what some templates write for `<numslider-x integer>`
  return text === undefined ? undefined : ["", "null", "true", "yes", "1"].includes(text);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  }
  return Object.is(a, b);
}

/**
 * Updates `fields` from `from`, then from the attributes of `dom`, and returns whether anything
 * changed. An attribute is not kept as a choice, so once it is removed `from` counts again.
 */
function mergeFields<S extends FieldSet>(fields: S, from: S | undefined, dom: Element): boolean {
  const before = { ...fields._values };
  if (from) {
    fields.merge(from);
  }
  const cls = fields.constructor as unknown as {
    readAttrs(dom: Element, from: S): Partial<FieldValues<S>>;
  };
  fields.load(cls.readAttrs(dom, fields) as Partial<FieldValues<typeof fields>>);

  return Object.keys(before).some((name) => !sameValue(before[name], fields._values[name]));
}

/** The property that `dom` or `elem` is bound to. */
function boundProperty<CTX extends ContextLike>(elem: AnyUIBase<CTX>, dom: Element) {
  const path = dom.getAttribute("datapath") ?? elem.getAttribute("datapath");
  return path === null ? undefined : elem.getPathMeta(elem.ctx, path);
}

/**
 * Takes the property's value for each field that was not set on `elem` itself. An attribute of
 * `dom` wins over both. Without `prop`, the datapath's property is used.
 */
export function loadNumConstraints<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  prop: ToolPropertyBase | undefined,
  dom: HTMLElement | AnyUIBase<CTX> = elem,
  onModifiedCallback?: (this: AnyUIBase<CTX>) => void
): void {
  const widget = elem as NumberFormat;
  prop ??= boundProperty(elem, dom);
  // a path can end at something that is not a property, such as a list
  const from: NumberFormat = prop instanceof ToolPropertyBase ? (prop as NumberFormat) : {};

  let modified = false;

  const isInteger = integerAttr(dom) ?? (from.integer ? true : undefined);
  if (isInteger !== undefined && isInteger !== !!widget.integer) {
    widget.integer = isInteger ? new Integer() : undefined;
    modified = true;
  }

  if (widget.numeric) {
    modified = mergeFields(widget.numeric, from.numeric, dom) || modified;
  }
  if (widget.integer) {
    modified = mergeFields(widget.integer, from.integer, dom) || modified;
  }
  if (widget.units) {
    modified = mergeFields(widget.units, from.units, dom) || modified;
  }

  if (modified) {
    elem.setCSS();
    onModifiedCallback?.call(elem);
  }
}
