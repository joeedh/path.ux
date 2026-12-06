/** A domain element type that state can refer to by id. */
export interface Kind {
  readonly name: string;
  readonly parent?: Kind;
}

export function kind(name: string, parent?: Kind): Kind {
  return { name, parent };
}

/** Lists the kinds a type names, each with every kind it descends from. */
export function kindsIn(type: StateType): Kind[] {
  switch (type.t) {
    case "ref": {
      const out: Kind[] = [];
      for (let at: Kind | undefined = type.kind; at !== undefined; at = at.parent) {
        out.push(at);
      }
      return out;
    }
    case "optional":
    case "set":
      return kindsIn(type.of);
    case "variant":
      return Object.values(type.tags).flatMap((fields) => Object.values(fields).flatMap(kindsIn));
    default:
      return [];
  }
}

export type Scalar = string | number | boolean;

/** The value of a variant state: a tag plus the fields that tag declares. */
export interface VariantValue {
  readonly tag: string;
  readonly [field: string]: unknown;
}

export type StateType =
  | { readonly t: "bool" }
  | { readonly t: "number" }
  | { readonly t: "string" }
  | { readonly t: "enum"; readonly name: string; readonly values: readonly string[] }
  | {
      readonly t: "variant";
      readonly name: string;
      readonly tags: Readonly<Record<string, Readonly<Record<string, StateType>>>>;
    }
  | { readonly t: "ref"; readonly kind: Kind }
  | { readonly t: "optional"; readonly of: StateType }
  | { readonly t: "set"; readonly of: StateType; readonly ordered: boolean };

export const bool: StateType = { t: "bool" };
export const num: StateType = { t: "number" };
export const str: StateType = { t: "string" };

export function enumOf(name: string, ...values: string[]): StateType {
  return { t: "enum", name, values };
}

export function variant(name: string, tags: Record<string, Record<string, StateType>>): StateType {
  return { t: "variant", name, tags };
}

export function ref(k: Kind): StateType {
  return { t: "ref", kind: k };
}

export function optional(of: StateType): StateType {
  return { t: "optional", of };
}

export function setOf(of: StateType): StateType {
  return { t: "set", of, ordered: false };
}

export function orderedSet(of: StateType): StateType {
  return { t: "set", of, ordered: true };
}

/** Renders a type the way the canonical text form spells it. */
export function typeText(type: StateType): string {
  switch (type.t) {
    case "bool":
    case "number":
    case "string":
      return type.t;
    case "enum":
      return type.name;
    case "variant":
      return type.name;
    case "ref":
      return `ref ${type.kind.name}`;
    case "optional":
      return `${typeText(type.of)}?`;
    case "set":
      return `${type.ordered ? "ordered set" : "set"}<${typeText(type.of)}>`;
  }
}

/** Renders the definition of a named type, or undefined for a type that has no name. */
export function typeDefinitionText(type: StateType): string | undefined {
  if (type.t === "enum") {
    return `type ${type.name} = ${type.values.join(" | ")}`;
  }
  if (type.t === "variant") {
    const tags = Object.entries(type.tags).map(([tag, fields]) => {
      const inner = Object.entries(fields).map(([k, v]) => `${k}: ${typeText(v)}`);
      return inner.length > 0 ? `${tag} { ${inner.join(", ")} }` : tag;
    });
    return `type ${type.name} = ${tags.join(" | ")}`;
  }
  return undefined;
}

/** The named types a type mentions, itself included. */
export function namedTypesIn(type: StateType, out: StateType[] = []): StateType[] {
  if (type.t === "enum") {
    out.push(type);
  } else if (type.t === "variant") {
    out.push(type);
    for (const fields of Object.values(type.tags)) {
      for (const field of Object.values(fields)) {
        namedTypesIn(field, out);
      }
    }
  } else if (type.t === "optional" || type.t === "set") {
    namedTypesIn(type.of, out);
  }
  return out;
}

function isIterable(value: unknown): value is Iterable<unknown> {
  return typeof value === "object" && value !== null && Symbol.iterator in value;
}

// typeof calls null an object
function got(value: unknown): string {
  return value === null ? "null" : typeof value;
}

/**
 * Checks a live value against the type its source declared. Returns a description of the first
 * mismatch, or undefined when the value fits.
 */
export function validateValue(type: StateType, value: unknown): string | undefined {
  switch (type.t) {
    case "bool":
      return typeof value === "boolean" ? undefined : `expected a boolean, got ${got(value)}`;
    case "number":
      return typeof value === "number" ? undefined : `expected a number, got ${got(value)}`;
    case "string":
      return typeof value === "string" ? undefined : `expected a string, got ${got(value)}`;
    case "enum":
      return typeof value === "string" && type.values.includes(value)
        ? undefined
        : `expected one of ${type.values.join(" | ")}, got ${String(value)}`;
    case "variant": {
      if (typeof value !== "object" || value === null || !("tag" in value)) {
        return `expected a ${type.name} value with a tag`;
      }
      const tag = (value as VariantValue).tag;
      const fields = type.tags[tag];
      if (fields === undefined) {
        return `${String(tag)} is not a tag of ${type.name}`;
      }
      for (const [name, fieldType] of Object.entries(fields)) {
        const problem = validateValue(fieldType, (value as VariantValue)[name]);
        if (problem !== undefined) {
          return `${type.name}.${tag}.${name}: ${problem}`;
        }
      }
      return undefined;
    }
    case "ref":
      return typeof value === "string" || typeof value === "number"
        ? undefined
        : `expected an id of a ${type.kind.name}, got ${got(value)}`;
    case "optional":
      return value === undefined || value === null ? undefined : validateValue(type.of, value);
    case "set": {
      if (!isIterable(value) || typeof value === "string") {
        return "expected an iterable";
      }
      const seen = new Set<unknown>();
      for (const item of value) {
        if (seen.has(item)) {
          return `${String(item)} appears twice in a set`;
        }
        seen.add(item);
        const problem = validateValue(type.of, item);
        if (problem !== undefined) {
          return `member ${String(item)}: ${problem}`;
        }
      }
      return undefined;
    }
  }
}
