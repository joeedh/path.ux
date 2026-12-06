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
 * identity.
 */
export function sameShape(a: unknown, b: unknown): boolean {
  if (sameValue(a, b)) {
    return true;
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameShape(item, b[i]))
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
  return kx.length === ky.length && kx.every((key) => key in y && sameShape(x[key], y[key]));
}
