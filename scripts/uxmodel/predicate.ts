import { validateValue, type Scalar, type StateType, type VariantValue } from "./types";

/**
 * A named, typed piece of state that a predicate can test. A term is declared once at module
 * level and carries no value; a model binds a reader to it.
 */
export interface Term {
  readonly path: string;
  readonly type: StateType;
  /** A fact is computed by the host for one input event and has no reader of its own. */
  readonly fact: boolean;
  /**
   * The value the host holds while the state is unset, such as -1 for no active element. Every
   * check reads that value as unset, and a term that names one can be unset whatever its type.
   */
  readonly none?: Scalar;
  /**
   * The instanced scope the state belongs to. Such a term has one value for each instance of the
   * scope, and a term without one is shared by every instance.
   */
  readonly instanceOf?: string;
}

export interface StateOptions {
  /** The value the host holds while the state is unset. */
  readonly none?: Scalar;
  /** The instanced scope whose every instance holds a value of its own. */
  readonly instanceOf?: string;
}

/** Declares application state the model can see. */
export function state(path: string, type: StateType, options: StateOptions = {}): Term {
  return {
    path,
    type,
    fact: false,
    ...(options.none === undefined ? {} : { none: options.none }),
    ...(options.instanceOf === undefined ? {} : { instanceOf: options.instanceOf }),
  };
}

/** Compares two values as `===` does, except that NaN equals NaN. */
export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

/**
 * Tells whether a value is unset. Unset has one definition, which every check reads through
 * here: undefined, null, and a term's value for none, where one is given.
 */
export function isUnset(value: unknown, none?: Scalar): boolean {
  return value === undefined || value === null || (none !== undefined && sameValue(value, none));
}

/** Reads a value of a term, with every unset value read as undefined. */
export function readValue(term: Term, value: unknown): unknown {
  return isUnset(value, term.none) ? undefined : value;
}

/**
 * Checks a value of a term against its type, as `validateValue` does. A term that names a value
 * for none may hold it or any other unset value.
 */
export function validateTerm(term: Term, value: unknown): string | undefined {
  const read = readValue(term, value);
  return read === undefined && term.none !== undefined
    ? undefined
    : validateValue(term.type, value);
}

/** Declares a fact the host computes for an input event, such as what a press landed on. */
export function fact(path: string, type: StateType): Term {
  return { path, type, fact: true };
}

/** The closed predicate language: no arithmetic, no calls, and comparison only to constants. */
export type Pred =
  | { readonly op: "const"; readonly value: boolean }
  | { readonly op: "and"; readonly args: readonly Pred[] }
  | { readonly op: "or"; readonly args: readonly Pred[] }
  | { readonly op: "not"; readonly arg: Pred }
  | { readonly op: "eq"; readonly term: Term; readonly value: Scalar }
  | { readonly op: "in"; readonly term: Term; readonly values: readonly Scalar[] }
  | { readonly op: "is"; readonly term: Term; readonly tag: string }
  | { readonly op: "empty"; readonly term: Term }
  | { readonly op: "atLeast"; readonly term: Term; readonly n: number }
  | { readonly op: "contains"; readonly term: Term; readonly value: Scalar }
  | { readonly op: "within"; readonly term: Term; readonly of: Term }
  | { readonly op: "member"; readonly term: Term; readonly of: Term };

export const always: Pred = { op: "const", value: true };
export const never: Pred = { op: "const", value: false };

export function and(...args: Pred[]): Pred {
  return { op: "and", args };
}

export function or(...args: Pred[]): Pred {
  return { op: "or", args };
}

export function not(arg: Pred): Pred {
  return { op: "not", arg };
}

/** True when the term holds exactly this constant. */
export function eq(term: Term, value: Scalar): Pred {
  return { op: "eq", term, value };
}

/** True when the term holds one of these constants. */
export function oneOf(term: Term, ...values: Scalar[]): Pred {
  return { op: "in", term, values };
}

/** True when a variant term currently has this tag. */
export function is(term: Term, tag: string): Pred {
  return { op: "is", term, tag };
}

/** True when a set term has no members, or an optional term is unset. */
export function isEmpty(term: Term): Pred {
  return { op: "empty", term };
}

export function nonEmpty(term: Term): Pred {
  return not(isEmpty(term));
}

/** True when a set term has at least n members. */
export function atLeast(term: Term, n: number): Pred {
  return { op: "atLeast", term, n };
}

/** True when a set term has this constant as a member. */
export function contains(term: Term, value: Scalar): Pred {
  return { op: "contains", term, value };
}

/** True when every member of one set term is a member of another. */
export function within(term: Term, of: Term): Pred {
  return { op: "within", term, of };
}

/** True when a term is set and its value is a member of a set term. */
export function memberOf(term: Term, of: Term): Pred {
  return { op: "member", term, of };
}

/** Reads the current value of a term. */
export type Env = (term: Term) => unknown;

function sizeOf(value: unknown): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (value instanceof Set || value instanceof Map) {
    return value.size;
  }
  if (Array.isArray(value)) {
    return value.length;
  }
  if (typeof value === "object" && Symbol.iterator in value) {
    return [...(value as Iterable<unknown>)].length;
  }
  return 1;
}

function membersOf(value: unknown): unknown[] {
  if (typeof value === "object" && value !== null && Symbol.iterator in value) {
    return [...(value as Iterable<unknown>)];
  }
  return [];
}

function hasMember(value: unknown, member: unknown): boolean {
  return value instanceof Set ? value.has(member) : membersOf(value).includes(member);
}

/** Evaluates a predicate. A term's value for none reads as unset, here and in each constant. */
export function evalPred(pred: Pred, env: Env): boolean {
  const read = (term: Term) => readValue(term, env(term));
  switch (pred.op) {
    case "const":
      return pred.value;
    case "and":
      return pred.args.every((arg) => evalPred(arg, env));
    case "or":
      return pred.args.some((arg) => evalPred(arg, env));
    case "not":
      return !evalPred(pred.arg, env);
    case "eq":
      return sameValue(read(pred.term), readValue(pred.term, pred.value));
    case "in": {
      const value = read(pred.term);
      return pred.values.some((constant) => sameValue(readValue(pred.term, constant), value));
    }
    case "is":
      return (read(pred.term) as VariantValue | undefined)?.tag === pred.tag;
    case "empty":
      return sizeOf(read(pred.term)) === 0;
    case "atLeast":
      return sizeOf(read(pred.term)) >= pred.n;
    case "contains":
      return hasMember(read(pred.term), pred.value);
    case "within": {
      const of = read(pred.of);
      return membersOf(read(pred.term)).every((member) => hasMember(of, member));
    }
    case "member": {
      const value = read(pred.term);
      return value !== undefined && value !== null && hasMember(read(pred.of), value);
    }
  }
}

/**
 * Evaluates a predicate over recorded values, reading each term from the first map that holds
 * it. Returns undefined when a term the predicate reads has no recorded value.
 */
export function evalRecorded(
  pred: Pred,
  ...sources: (ReadonlyMap<Term, unknown> | undefined)[]
): boolean | undefined {
  const values = new Map<Term, unknown>();
  for (const term of termsOf(pred)) {
    const source = sources.find((map) => map?.has(term));
    if (source === undefined) {
      return undefined;
    }
    values.set(term, source.get(term));
  }
  return evalPred(pred, (term) => values.get(term));
}

/** Collects every term a predicate tests, without duplicates. */
export function termsOf(pred: Pred, out: Term[] = []): Term[] {
  switch (pred.op) {
    case "const":
      break;
    case "and":
    case "or":
      for (const arg of pred.args) {
        termsOf(arg, out);
      }
      break;
    case "not":
      termsOf(pred.arg, out);
      break;
    default:
      if (!out.includes(pred.term)) {
        out.push(pred.term);
      }
      if ("of" in pred && !out.includes(pred.of)) {
        out.push(pred.of);
      }
  }
  return out;
}

/** Collects the atoms of a predicate, which are its tests on single terms. */
export function atomsOf(pred: Pred, out: Pred[] = []): Pred[] {
  switch (pred.op) {
    case "const":
      break;
    case "and":
    case "or":
      for (const arg of pred.args) {
        atomsOf(arg, out);
      }
      break;
    case "not":
      atomsOf(pred.arg, out);
      break;
    default:
      out.push(pred);
  }
  return out;
}

function operandText(pred: Pred, parent: "and" | "or" | "not"): string {
  const text = predText(pred);
  const nested = pred.op === "and" || pred.op === "or";
  return nested && pred.op !== parent ? `(${text})` : text;
}

/** Renders a predicate the way the canonical text form spells it. */
export function predText(pred: Pred): string {
  switch (pred.op) {
    case "const":
      return pred.value ? "always" : "never";
    case "and":
      return pred.args.length === 0
        ? "always"
        : pred.args.map((arg) => operandText(arg, "and")).join(" and ");
    case "or":
      return pred.args.length === 0
        ? "never"
        : pred.args.map((arg) => operandText(arg, "or")).join(" or ");
    case "not":
      return pred.arg.op === "empty"
        ? `${pred.arg.term.path} is not empty`
        : `not ${operandText(pred.arg, "not")}`;
    case "eq":
      return `${pred.term.path} = ${String(pred.value)}`;
    case "in":
      return `${pred.term.path} in {${pred.values.map(String).join(", ")}}`;
    case "is":
      return `${pred.term.path} is ${pred.tag}`;
    case "empty":
      return `${pred.term.path} is empty`;
    case "atLeast":
      return `${pred.term.path} has at least ${pred.n}`;
    case "contains":
      return `${pred.term.path} contains ${String(pred.value)}`;
    case "within":
      return `${pred.term.path} within ${pred.of.path}`;
    case "member":
      return `${pred.term.path} in ${pred.of.path}`;
  }
}
