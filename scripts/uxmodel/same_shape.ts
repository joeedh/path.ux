import { sameValue } from "./predicate";

// a term or a kind is told apart by identity, as the checker tells them apart
function byIdentity(value: object): boolean {
  const fields = value as Readonly<Record<string, unknown>>;
  const term =
    typeof fields.path === "string" &&
    typeof fields.fact === "boolean" &&
    typeof fields.type === "object";
  const kind =
    typeof fields.name === "string" &&
    Object.keys(value).every((key) => key === "name" || key === "parent");
  return term || kind;
}

function isPlain(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Tells whether two declarations say the same thing. Arrays and plain objects compare by
 * content, and a field that holds undefined reads as absent. Functions, terms and kinds compare
 * by identity, since code cannot be compared and the checker tells terms and kinds apart by
 * identity. A pair met again while it is being compared is taken as equal, so a cycle ends.
 */
export function sameShape(a: unknown, b: unknown): boolean {
  return shapeOf(a, b, new Map());
}

function shapeOf(a: unknown, b: unknown, open: Map<object, Set<object>>): boolean {
  if (sameValue(a, b)) {
    return true;
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  // a pair already under comparison is equal unless something else about it differs
  const against = open.get(a) ?? new Set<object>();
  if (against.has(b)) {
    return true;
  }
  open.set(a, against.add(b));
  try {
    return compare(a, b, open);
  } finally {
    against.delete(b);
  }
}

function compare(a: object, b: object, open: Map<object, Set<object>>): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => shapeOf(item, b[i], open))
    );
  }
  if (byIdentity(a) || byIdentity(b) || !isPlain(a) || !isPlain(b)) {
    return false;
  }
  const x = a as Readonly<Record<string, unknown>>;
  const y = b as Readonly<Record<string, unknown>>;
  const keys = (o: Readonly<Record<string, unknown>>) =>
    Object.keys(o).filter((key) => o[key] !== undefined);
  const kx = keys(x);
  const ky = keys(y);
  return kx.length === ky.length && kx.every((key) => key in y && shapeOf(x[key], y[key], open));
}

// a short text for a value in a problem: a term by its path, a kind by its name, code as code,
// and an object met again inside itself as a cycle
function brief(value: unknown): string {
  if (value === undefined) {
    return "absent";
  }
  const within: object[] = [];
  const text = JSON.stringify(value, function (this: unknown, _key, field: unknown) {
    if (typeof field === "function") {
      return "(code)";
    }
    if (typeof field !== "object" || field === null) {
      return field;
    }
    if (byIdentity(field)) {
      const named = field as { readonly path?: string; readonly name?: string };
      return named.path ?? named.name;
    }
    // the objects that hold this one are those up to its holder, which JSON passes as `this`
    const holder = within.lastIndexOf(this as object);
    within.length = holder + 1;
    if (within.includes(field)) {
      return "(cycle)";
    }
    within.push(field);
    return field;
  });
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

/** How `refine` compares two declarations. Every field is optional. */
export interface RefineOptions {
  /** Whether two values of a field held by both are the same. */
  readonly equal?: (key: string, a: unknown, b: unknown) => boolean;
  /** Whether a field may be held by one declaration and left out of the other. */
  readonly addable?: (key: string) => boolean;
  /** Whether a field holds a record each of whose entries may be left out. */
  readonly nested?: (key: string) => boolean;
  /** Writes a field's value for a conflict, where it reads better than its JSON. */
  readonly show?: (key: string, value: unknown) => string | undefined;
}

function isRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && isPlain(value);
}

/** How a second declaration under a taken id relates to the first. */
export type Refinement<T> =
  | { readonly kind: "same" }
  | { readonly kind: "refines"; readonly merged: T }
  | { readonly kind: "conflicts"; readonly differences: string };

/**
 * Compares a second declaration with the first under one id, field by field. A field whose
 * absence means only that it was not stated may be added by either one, and the two merge. A
 * field whose absence has a meaning differs when one holds it and the other does not, and that
 * is a conflict, as is a field both hold with different values; the differences name both.
 */
export function refine<T extends object>(known: T, def: T, how: RefineOptions = {}): Refinement<T> {
  if (known === def) {
    return { kind: "same" };
  }
  const {
    equal = (_key, a, b) => sameShape(a, b),
    addable = () => true,
    nested = () => false,
  } = how;
  const show = (key: string, value: unknown) =>
    value === undefined ? "absent" : (how.show?.(key, value) ?? brief(value));
  const x = known as Readonly<Record<string, unknown>>;
  const y = def as Readonly<Record<string, unknown>>;
  const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
  const differences: string[] = [];
  const added: Record<string, unknown> = {};
  const differ = (key: string) =>
    differences.push(
      `${key} is ${show(key, x[key])} in the first and ${show(key, y[key])} in the second`
    );
  for (const key of keys) {
    if (x[key] === undefined && y[key] === undefined) {
      continue;
    }
    if ((x[key] === undefined || y[key] === undefined) && !addable(key)) {
      differ(key);
    } else if (y[key] === undefined) {
      continue;
    } else if (x[key] === undefined) {
      added[key] = y[key];
    } else if (nested(key) && isRecord(x[key]) && isRecord(y[key])) {
      // a record whose every entry may be left out is compared entry by entry
      const inner = refine(x[key] as object, y[key] as object, { equal, show: how.show });
      if (inner.kind === "conflicts") {
        differences.push(`in ${key}, ${inner.differences}`);
      } else if (inner.kind === "refines") {
        added[key] = inner.merged;
      }
    } else if (!equal(key, x[key], y[key])) {
      differ(key);
    }
  }
  if (differences.length > 0) {
    return { kind: "conflicts", differences: differences.join("; ") };
  }
  return Object.keys(added).length === 0
    ? { kind: "same" }
    : { kind: "refines", merged: { ...known, ...added } };
}
