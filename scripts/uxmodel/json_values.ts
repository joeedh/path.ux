import { sameValue, type Pred, type Term } from "./predicate";
import { kind, kindsIn, type Kind, type Scalar, type StateType } from "./types";

/** A kind in the JSON form, which names its parent. */
export interface KindJSON {
  readonly name: string;
  readonly parent?: string;
}

/** A state type in the JSON form. A `ref` names its kind, and every other type is written out. */
export type TypeJSON =
  | { readonly t: "bool" }
  | { readonly t: "number" }
  | { readonly t: "string" }
  | { readonly t: "enum"; readonly name: string; readonly values: readonly string[] }
  | {
      readonly t: "variant";
      readonly name: string;
      readonly tags: Readonly<Record<string, Readonly<Record<string, TypeJSON>>>>;
    }
  | { readonly t: "ref"; readonly kind: string }
  | { readonly t: "optional"; readonly of: TypeJSON }
  | { readonly t: "set"; readonly of: TypeJSON; readonly ordered: boolean };

/** A term in the JSON form. A predicate or a list of terms names a term by its path. */
export interface TermJSON {
  readonly path: string;
  readonly type: TypeJSON;
  readonly fact: boolean;
  readonly none?: Scalar;
  readonly instanceOf?: string;
}

/** A predicate in the JSON form, with each term named by its path. */
export type PredJSON =
  | { readonly op: "const"; readonly value: boolean }
  | { readonly op: "and" | "or"; readonly args: readonly PredJSON[] }
  | { readonly op: "not"; readonly arg: PredJSON }
  | { readonly op: "eq" | "contains"; readonly term: string; readonly value: Scalar }
  | { readonly op: "in"; readonly term: string; readonly values: readonly Scalar[] }
  | { readonly op: "is"; readonly term: string; readonly tag: string }
  | { readonly op: "empty"; readonly term: string }
  | { readonly op: "atLeast"; readonly term: string; readonly n: number }
  | { readonly op: "within" | "member"; readonly term: string; readonly of: string };

/**
 * A recorded value in the JSON form. Strings, booleans, finite numbers and null are written as
 * they are. Every other value is an object with one field that says what it is, so that a set
 * stays a set and an unset value stays apart from null.
 */
export type ValueJSON =
  | string
  | boolean
  | number
  | null
  | { readonly unset: true }
  | { readonly number: "NaN" | "Infinity" | "-Infinity" }
  | { readonly set: readonly ValueJSON[] }
  | { readonly list: readonly ValueJSON[] }
  | { readonly record: Readonly<Record<string, ValueJSON>> };

/** A number JSON cannot write, held apart from the form with the place it belongs. */
export interface NonFiniteJSON {
  /** The keys and indices that lead from the top of the form to the number. */
  readonly at: readonly (string | number)[];
  readonly value: "NaN" | "Infinity" | "-Infinity";
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Copies a form with every number JSON cannot write replaced by 0, and lists each one apart, so
 * that `restoreNonFinite` puts it back.
 */
export function liftNonFinite<T>(json: T): {
  readonly json: T;
  readonly nonFinite: NonFiniteJSON[];
} {
  const nonFinite: NonFiniteJSON[] = [];
  const walk = (value: unknown, at: (string | number)[]): unknown => {
    if (typeof value === "number" && !Number.isFinite(value)) {
      nonFinite.push({
        at,
        value: Number.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity",
      });
      return 0;
    }
    if (Array.isArray(value)) {
      return value.map((item, i) => walk(item, [...at, i]));
    }
    if (isPlain(value)) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, walk(item, [...at, key])])
      );
    }
    return value;
  };
  return { json: walk(json, []) as T, nonFinite };
}

/**
 * Puts back the numbers `liftNonFinite` held apart, in place. Returns a problem for an entry
 * whose place does not hold the 0 that stands for it.
 */
export function restoreNonFinite(json: unknown, nonFinite: readonly NonFiniteJSON[]): string[] {
  const problems: string[] = [];
  for (const entry of nonFinite) {
    const raw: unknown = entry;
    if (typeof raw !== "object" || raw === null || !Array.isArray(entry.at)) {
      problems.push(`nonFinite holds ${JSON.stringify(raw)}, which names no place`);
      continue;
    }
    const parent = entry.at
      .slice(0, -1)
      .reduce<unknown>(
        (at, key) =>
          typeof at === "object" && at !== null ? (at as Record<string, unknown>)[key] : undefined,
        json
      );
    const key = entry.at[entry.at.length - 1];
    const holder = parent as Record<string | number, unknown> | undefined;
    if (
      key === undefined ||
      typeof parent !== "object" ||
      parent === null ||
      holder?.[key] !== 0 ||
      !["NaN", "Infinity", "-Infinity"].includes(entry.value)
    ) {
      problems.push(`nonFinite names ${entry.at.join(".")}, which holds no 0 to replace`);
      continue;
    }
    holder[key] = Number(entry.value);
  }
  return problems;
}

/**
 * Collects the terms and kinds that a JSON form names while it is written. The form names a term
 * by its path and a kind by its name. Of two different objects with one name it keeps the first,
 * and `clashes` says why a model read from the form can then decide nothing.
 */
export class JsonNames {
  private readonly termsByPath = new Map<string, Term>();
  private readonly kindsByName = new Map<string, Kind>();
  private readonly clashedPaths = new Set<string>();
  private readonly clashedNames = new Set<string>();

  term(term: Term): string {
    const known = this.termsByPath.get(term.path);
    if (known !== undefined && known !== term) {
      this.clashedPaths.add(term.path);
    }
    if (known === undefined) {
      this.termsByPath.set(term.path, term);
    }
    return term.path;
  }

  kind(k: Kind): string {
    const known = this.kindsByName.get(k.name);
    if (known !== undefined && known !== k) {
      this.clashedNames.add(k.name);
    }
    if (known === undefined) {
      // a parent is written before its children, so that a reader meets it first
      if (k.parent !== undefined) {
        this.kind(k.parent);
      }
      this.kindsByName.set(k.name, k);
    }
    return k.name;
  }

  type(type: StateType): TypeJSON {
    switch (type.t) {
      case "bool":
      case "number":
      case "string":
        return { t: type.t };
      case "enum":
        return { t: "enum", name: type.name, values: [...type.values] };
      case "variant":
        return {
          t   : "variant",
          name: type.name,
          tags: Object.fromEntries(
            Object.entries(type.tags).map(([tag, fields]) => [
              tag,
              Object.fromEntries(Object.entries(fields).map(([name, f]) => [name, this.type(f)])),
            ])
          ),
        };
      case "ref":
        return { t: "ref", kind: this.kind(type.kind) };
      case "optional":
        return { t: "optional", of: this.type(type.of) };
      case "set":
        return { t: "set", of: this.type(type.of), ordered: type.ordered };
    }
  }

  pred(pred: Pred): PredJSON {
    switch (pred.op) {
      case "const":
        return { op: "const", value: pred.value };
      case "and":
      case "or":
        return { op: pred.op, args: pred.args.map((arg) => this.pred(arg)) };
      case "not":
        return { op: "not", arg: this.pred(pred.arg) };
      case "eq":
      case "contains":
        return { op: pred.op, term: this.term(pred.term), value: pred.value };
      case "in":
        return {
          op    : "in",
          term  : this.term(pred.term),
          values: [...pred.values],
        };
      case "is":
        return { op: "is", term: this.term(pred.term), tag: pred.tag };
      case "empty":
        return { op: "empty", term: this.term(pred.term) };
      case "atLeast":
        return { op: "atLeast", term: this.term(pred.term), n: pred.n };
      case "within":
      case "member":
        return { op: pred.op, term: this.term(pred.term), of: this.term(pred.of) };
    }
  }

  /** Lists every term named so far, in the order each was first named. */
  termsJSON(): TermJSON[] {
    return [...this.termsByPath.values()].map((term) => ({
      path: term.path,
      type: this.type(term.type),
      fact: term.fact,
      ...(term.none === undefined ? {} : { none: term.none }),
      ...(term.instanceOf === undefined ? {} : { instanceOf: term.instanceOf }),
    }));
  }

  /** Says, as the checker does, which paths and names two different objects share. */
  clashes(): string[] {
    const paths = [...this.clashedPaths];
    const names = [...this.clashedNames];
    return [
      ...(paths.length === 0 ? [] : [`two different terms share the path ${paths.join(", ")}`]),
      ...(names.length === 0 ? [] : [`two different kinds share the name ${names.join(", ")}`]),
    ];
  }

  /** Lists every kind named so far, each after its parent. Call it after `termsJSON`. */
  kindsJSON(): KindJSON[] {
    return [...this.kindsByName.values()].map((k) =>
      k.parent === undefined ? { name: k.name } : { name: k.name, parent: k.parent.name }
    );
  }
}

/** Lists the kinds a type refers to. */
/** Tells whether two terms agree in path, type, value for none, and whether each is a fact. */
function sameTerm(a: Term, b: Term): boolean {
  const spell = (term: Term) => JSON.stringify(new JsonNames().type(term.type));
  return (
    a.path === b.path &&
    a.fact === b.fact &&
    sameValue(a.none, b.none) &&
    a.instanceOf === b.instanceOf &&
    spell(a) === spell(b)
  );
}

/**
 * Rebuilds the terms and kinds of a JSON form, one object for each name, so that identity holds.
 * A term in `shared`, and a kind in `sharedKinds`, is used in place of the one the form describes
 * under its name, so that a rule, a profile or a protocol written in code names the same object
 * as the model read.
 */
export class JsonLookup {
  readonly terms = new Map<string, Term>();
  readonly kinds = new Map<string, Kind>();

  constructor(
    kinds: readonly KindJSON[],
    terms: readonly TermJSON[],
    shared: readonly Term[],
    sharedKinds: readonly Kind[] = []
  ) {
    for (const k of [...sharedKinds, ...shared.flatMap((term) => kindsIn(term.type))]) {
      this.adopt(k);
    }
    for (const entry of kinds) {
      const parent = entry.parent === undefined ? undefined : this.kind(entry.parent);
      const known = this.kinds.get(entry.name);
      if (known !== undefined && known.parent?.name !== parent?.name) {
        throw new Error(`the kind ${entry.name} in the JSON form has another parent in code`);
      }
      this.kinds.set(entry.name, known ?? kind(entry.name, parent));
    }
    const byPath = new Map(shared.map((term) => [term.path, term]));
    for (const entry of terms) {
      const built: Term = {
        path: entry.path,
        type: this.type(entry.type),
        fact: entry.fact,
        ...(entry.none === undefined ? {} : { none: entry.none }),
        ...(entry.instanceOf === undefined ? {} : { instanceOf: entry.instanceOf }),
      };
      const known = byPath.get(entry.path);
      if (known !== undefined && !sameTerm(known, built)) {
        throw new Error(`the term ${entry.path} in the JSON form differs from the one in code`);
      }
      this.terms.set(entry.path, known ?? built);
    }
  }

  private adopt(k: Kind) {
    const known = this.kinds.get(k.name);
    if (known !== undefined && known !== k) {
      throw new Error(`two different kinds in code share the name ${k.name}`);
    }
    if (k.parent !== undefined) {
      this.adopt(k.parent);
    }
    this.kinds.set(k.name, k);
  }

  term(path: string): Term {
    const term = this.terms.get(path);
    if (term === undefined) {
      throw new Error(
        `the JSON form names the term ${path}, which its list of terms does not hold`
      );
    }
    return term;
  }

  kind(name: string): Kind {
    const k = this.kinds.get(name);
    if (k === undefined) {
      throw new Error(`the JSON form names the kind ${name} before declaring it`);
    }
    return k;
  }

  type(json: TypeJSON): StateType {
    switch (json.t) {
      case "bool":
      case "number":
      case "string":
        return { t: json.t };
      case "enum":
        return { t: "enum", name: json.name, values: [...json.values] };
      case "variant":
        return {
          t   : "variant",
          name: json.name,
          tags: Object.fromEntries(
            Object.entries(json.tags).map(([tag, fields]) => [
              tag,
              Object.fromEntries(Object.entries(fields).map(([name, f]) => [name, this.type(f)])),
            ])
          ),
        };
      case "ref":
        return { t: "ref", kind: this.kind(json.kind) };
      case "optional":
        return { t: "optional", of: this.type(json.of) };
      case "set":
        return { t: "set", of: this.type(json.of), ordered: json.ordered };
    }
  }

  pred(json: PredJSON): Pred {
    switch (json.op) {
      case "const":
        return { op: "const", value: json.value };
      case "and":
      case "or":
        return { op: json.op, args: json.args.map((arg) => this.pred(arg)) };
      case "not":
        return { op: "not", arg: this.pred(json.arg) };
      case "eq":
      case "contains":
        return { op: json.op, term: this.term(json.term), value: json.value };
      case "in":
        return { op: "in", term: this.term(json.term), values: [...json.values] };
      case "is":
        return { op: "is", term: this.term(json.term), tag: json.tag };
      case "empty":
        return { op: "empty", term: this.term(json.term) };
      case "atLeast":
        return { op: "atLeast", term: this.term(json.term), n: json.n };
      case "within":
      case "member":
        return { op: json.op, term: this.term(json.term), of: this.term(json.of) };
    }
  }
}

/**
 * Writes a recorded value. Throws for a value the form cannot hold without changing what a check
 * reads from it, such as a `Map` or an instance of a class.
 */
export function valueToJSON(value: unknown): ValueJSON {
  if (value === undefined) {
    return { unset: true };
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? value
      : { number: String(value) as "NaN" | "Infinity" | "-Infinity" };
  }
  if (value instanceof Set) {
    return { set: [...value].map(valueToJSON) };
  }
  if (Array.isArray(value)) {
    return { list: value.map(valueToJSON) };
  }
  const proto: unknown = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (typeof value === "object" && (proto === Object.prototype || proto === null)) {
    return {
      record: Object.fromEntries(
        Object.entries(value).map(([name, field]) => [name, valueToJSON(field)])
      ),
    };
  }
  throw new Error(`a value of type ${typeof value} has no JSON form: ${String(value)}`);
}

/** Reads a value that `valueToJSON` wrote. */
export function valueFromJSON(json: ValueJSON): unknown {
  if (json === null || typeof json !== "object") {
    return json;
  }
  if ("unset" in json) {
    return undefined;
  }
  if ("number" in json) {
    return Number(json.number);
  }
  if ("set" in json) {
    return new Set(json.set.map(valueFromJSON));
  }
  if ("list" in json) {
    return json.list.map(valueFromJSON);
  }
  return Object.fromEntries(
    Object.entries(json.record).map(([name, field]) => [name, valueFromJSON(field)])
  );
}

/** Writes a map of recorded values as pairs of a path and a value, in the map's order. */
export function valuesToJSON(
  values: ReadonlyMap<Term, unknown>,
  names: { term(term: Term): string }
): [string, ValueJSON][] {
  return [...values].map(([term, value]) => [names.term(term), valueToJSON(value)]);
}

/** Reads a map of recorded values, finding each term by its path. */
export function valuesFromJSON(
  entries: readonly (readonly [string, ValueJSON])[],
  term: (path: string) => Term
): Map<Term, unknown> {
  return new Map(entries.map(([path, value]) => [term(path), valueFromJSON(value)]));
}
