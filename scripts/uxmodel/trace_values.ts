import { asSeenBy } from "./instances";
import { isUnset, readValue, type Term } from "./predicate";
import { type TraceState } from "./trace";
import { type StateType } from "./types";

function isIterable(value: unknown): value is Iterable<unknown> {
  return typeof value === "object" && value !== null && Symbol.iterator in value;
}

/** Spells a value whose type is not known, with every collection treated as unordered. */
function spellLoose(value: unknown): string {
  if (value === undefined || value === null) {
    return "unset";
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return String(value);
  }
  if (isIterable(value)) {
    return `{${[...value].map(spellLoose).sort().join(",")}}`;
  }
  if (typeof value === "object") {
    // an unset field and an absent one are the same value
    const fields = Object.entries(value)
      .filter(([, field]) => !isUnset(field))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, field]) => `${name}:${spellLoose(field)}`);
    return `(${fields.join(",")})`;
  }
  return JSON.stringify(value);
}

/** Spells a value as its declared type says, so that an ordered set keeps its order at any depth. */
function spell(type: StateType, value: unknown): string {
  if (value === undefined || value === null) {
    return "unset";
  }
  switch (type.t) {
    case "optional":
      return spell(type.of, value);
    case "set": {
      if (!isIterable(value) || typeof value === "string") {
        return spellLoose(value);
      }
      const members = [...value].map((member) => spell(type.of, member));
      return `{${(type.ordered ? members : members.sort()).join(",")}}`;
    }
    case "variant": {
      const tag = typeof value === "object" ? (value as { tag?: unknown }).tag : undefined;
      const fields = typeof tag === "string" ? type.tags[tag] : undefined;
      if (fields === undefined) {
        return spellLoose(value);
      }
      const parts = Object.entries(value)
        .filter(([, field]) => !isUnset(field))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, field]) => {
          const fieldType = fields[name];
          return `${name}:${fieldType === undefined ? spellLoose(field) : spell(fieldType, field)}`;
        });
      return `(${parts.join(",")})`;
    }
    default:
      return spellLoose(value);
  }
}

/**
 * Spells a value so that two values of one term are equal exactly when their spellings are. The
 * term's value for none is spelled as unset, and a field that holds an unset value at any depth
 * is spelled as absent.
 */
export function canonical(term: Term, value: unknown): string {
  return spell(term.type, readValue(term, value));
}

/**
 * Compares two states term by term. A term recorded in only one of them has no value in the
 * other, so it is listed as missing and not compared. `compared` counts the terms recorded in both.
 */
export function compareStates(
  earlier: TraceState,
  after: TraceState
): { changed: string[]; missing: string[]; compared: number } {
  // two states of different inputs are compared as the later input's instance sees both
  const before = asSeenBy(earlier, after);
  const changed: string[] = [];
  const missing: string[] = [];
  let compared = 0;
  for (const [term, value] of after.values) {
    if (!before.values.has(term)) {
      missing.push(term.path);
      continue;
    }
    compared++;
    if (canonical(term, value) !== canonical(term, before.values.get(term))) {
      changed.push(term.path);
    }
  }
  for (const term of before.values.keys()) {
    if (!after.values.has(term)) {
      missing.push(term.path);
    }
  }
  return { changed, missing, compared };
}

/**
 * The scopes that opened and closed between two states. Undefined where either state does not say
 * which scopes were open.
 */
export function changedScopes(
  before: TraceState,
  after: TraceState
): { opened: string[]; closed: string[] } | undefined {
  const [was, is] = [before.openScopes, after.openScopes];
  return was === undefined || is === undefined
    ? undefined
    : {
        opened: is.filter((scope) => !was.includes(scope)),
        closed: was.filter((scope) => !is.includes(scope)),
      };
}

/** The paths of the terms recorded in both states whose values differ between them. */
export function changedPaths(before: TraceState, after: TraceState): string[] {
  return compareStates(before, after).changed;
}
