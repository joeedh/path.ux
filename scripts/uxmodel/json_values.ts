import { type Pred, type Term } from "./predicate";
import { kind, type Kind, type Scalar, type StateType } from "./types";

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

function finite(n: number, where: string): number {
  if (!Number.isFinite(n)) {
    throw new Error(`${where} holds ${n}, which the JSON form cannot write`);
  }
  return n;
}

function scalar(value: Scalar, where: string): Scalar {
  return typeof value === "number" ? finite(value, where) : value;
}

/**
 * Collects the terms and kinds that a JSON form names while it is written. The form names a term
 * by its path and a kind by its name, so two different declarations with one name are refused.
 */
export class JsonNames {
  private readonly termsByPath = new Map<string, Term>();
  private readonly kindsByName = new Map<string, Kind>();

  term(term: Term): string {
    const known = this.termsByPath.get(term.path);
    if (known !== undefined && known !== term) {
      throw new Error(
        `two different terms share the path ${term.path}, and the JSON form names a term by its path`
      );
    }
    this.termsByPath.set(term.path, term);
    return term.path;
  }

  kind(k: Kind): string {
    const known = this.kindsByName.get(k.name);
    if (known !== undefined && known !== k) {
      throw new Error(
        `two different kinds share the name ${k.name}, and the JSON form names a kind by its name`
      );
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
    const where = "a predicate";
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
        return { op: pred.op, term: this.term(pred.term), value: scalar(pred.value, where) };
      case "in":
        return {
          op    : "in",
          term  : this.term(pred.term),
          values: pred.values.map((value) => scalar(value, where)),
        };
      case "is":
        return { op: "is", term: this.term(pred.term), tag: pred.tag };
      case "empty":
        return { op: "empty", term: this.term(pred.term) };
      case "atLeast":
        return { op: "atLeast", term: this.term(pred.term), n: finite(pred.n, where) };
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
      ...(term.none === undefined ? {} : { none: scalar(term.none, `the term ${term.path}`) }),
    }));
  }

  /** Lists every kind named so far, each after its parent. Call it after `termsJSON`. */
  kindsJSON(): KindJSON[] {
    return [...this.kindsByName.values()].map((k) =>
      k.parent === undefined ? { name: k.name } : { name: k.name, parent: k.parent.name }
    );
  }
}

/** Lists the kinds a type refers to. */
function kindsIn(type: StateType): Kind[] {
  switch (type.t) {
    case "ref":
      return [type.kind];
    case "optional":
    case "set":
      return kindsIn(type.of);
    case "variant":
      return Object.values(type.tags).flatMap((fields) => Object.values(fields).flatMap(kindsIn));
    default:
      return [];
  }
}

/** Tells whether two terms agree in path, type, value for none, and whether each is a fact. */
function sameTerm(a: Term, b: Term): boolean {
  const spell = (term: Term) => JSON.stringify(new JsonNames().type(term.type));
  return a.path === b.path && a.fact === b.fact && a.none === b.none && spell(a) === spell(b);
}

/**
 * Rebuilds the terms and kinds of a JSON form, one object for each name, so that identity holds.
 * A term in `shared` is used in place of the one the form describes under its path, so that a
 * rule or a profile written in code names the same object as the model read.
 */
export class JsonLookup {
  readonly terms = new Map<string, Term>();
  readonly kinds = new Map<string, Kind>();

  constructor(kinds: readonly KindJSON[], terms: readonly TermJSON[], shared: readonly Term[]) {
    for (const k of shared.flatMap((term) => kindsIn(term.type))) {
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
