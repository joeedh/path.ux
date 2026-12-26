import { Curve1D } from "../../scripts/path-controller/curve/curve1d";
import type { Category, CategoryClass } from "../../scripts/path-controller/toolsys/props/category";
import {
  EnumProperty,
  FlagProperty,
  FloatProperty,
  ToolPropertyBase,
  Vec2Property,
  Vec3Property,
  Vec4Property,
} from "../../scripts/path-controller/toolsys/toolprop";
import * as nstructjs from "../../scripts/path-controller/util/nstructjs";
import {
  Matrix4,
  Quat,
  Vector2,
  Vector3,
  Vector4,
} from "../../scripts/path-controller/util/vectormath";

type AnyProperty = ToolPropertyBase<any>;

/** The classes whose files hold whether `decimalPlaces` was chosen. */
const SAVES_CHOSEN_PLACES = [FloatProperty, Vec2Property, Vec3Property, Vec4Property];

/** A value as plain data that says which class it had, since a load can give the wrong one. */
function plainValue(value: unknown): unknown {
  if (value instanceof ToolPropertyBase) {
    return propertyState(value);
  }
  if (value instanceof ArrayBuffer) {
    return { ArrayBuffer: [...new Uint8Array(value)] };
  }
  if (value instanceof Uint8Array) {
    return { Uint8Array: [...value] };
  }
  if (value instanceof Matrix4) {
    return { Matrix4: [...value.getAsArray()] };
  }
  if (value instanceof Curve1D) {
    return { Curve1D: JSON.parse(JSON.stringify(nstructjs.writeJSON(value))) as unknown };
  }
  for (const cls of [Quat, Vector2, Vector3, Vector4]) {
    if (value instanceof cls) {
      return { [cls === Quat ? "Quat" : "Vector"]: [...value] };
    }
  }
  if (value instanceof Set) {
    return { Set: [...value] };
  }
  return Array.isArray(value) ? value.map(plainValue) : value;
}

/** The fields that hold something. An empty map says the same as none. */
function fieldsOf(values: Record<string, unknown>): Record<string, unknown> {
  const isEmpty = (value: unknown) =>
    value === undefined || (typeof value === "object" && Object.keys(value!).length === 0);
  return Object.fromEntries(Object.entries(values).filter(([, value]) => !isEmpty(value)));
}

/** Everything a load has to give back, as plain data that two properties can be compared by. */
export function propertyState(prop: AnyProperty): Record<string, unknown> {
  const categories: Record<string, unknown> = {};
  for (const { key } of (prop.constructor as unknown as { categories: CategoryClass[] })
    .categories) {
    const category = (prop as unknown as Record<string, Category>)[key];
    const { template, ...values } = category._values;
    categories[key] = {
      ...fieldsOf(values),
      ...(template instanceof ToolPropertyBase && { template: propertyState(template) }),
      ...(category.ui && { ui: fieldsOf(category.ui._values) }),
    };
  }

  const state: Record<string, unknown> = {
    type       : prop.type,
    apiname    : prop.apiname,
    // a file holds the api name for a property that has no other
    uiname     : prop.uiname || prop.apiname || "",
    description: prop.description,
    icons      : [prop.icon, prop.icon2],
    wasSet     : prop.wasSet,
    flag       : prop.flag,
    value      : plainValue(prop.getValue()),
    categories,
  };
  if (SAVES_CHOSEN_PLACES.some((cls) => prop instanceof cls)) {
    state.chosePlaces = (prop as FloatProperty).numeric.explicit.has("decimalPlaces");
  }
  if (prop instanceof EnumProperty || prop instanceof FlagProperty) {
    const items = prop.enum;
    state.described = Object.keys(items.values).filter((key) => items.hasDescription(key));
  }
  return state;
}

/** The paths at which two states differ. */
export function differences(want: unknown, got: unknown, path = ""): string[] {
  if (Object.is(want, got)) {
    return [];
  }
  const isObject = (value: unknown) => typeof value === "object" && value !== null;
  if (!isObject(want) || !isObject(got)) {
    return [path];
  }
  const a = want as Record<string, unknown>;
  const b = got as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((key) => differences(a[key], b[key], path ? `${path}.${key}` : key));
}

/** `state` with every number rounded to 32 bits, which is what the binary form of a file keeps. */
export function rounded<T>(state: T): T {
  if (typeof state === "number") {
    return Math.fround(state) as T;
  }
  if (typeof state !== "object" || state === null) {
    return state;
  }
  if (Array.isArray(state)) {
    return state.map(rounded) as T;
  }
  return Object.fromEntries(Object.entries(state).map(([key, v]) => [key, rounded(v)])) as T;
}
