import { type Term } from "./predicate";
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
  if (isIterable(value)) {
    return `{${[...value].map(spellLoose).sort().join(",")}}`;
  }
  if (typeof value === "object") {
    const fields = Object.entries(value)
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
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, field]) => {
          const fieldType = fields[name];
          return `${name}:${fieldType === undefined ? spellLoose(field) : spell(fieldType, field)}`;
        });
      return `(${parts.join(",")})`;
    }
    default:
      return typeof value === "object" ? spellLoose(value) : JSON.stringify(value);
  }
}

/** Spells a value so that two values of one term are equal exactly when their spellings are. */
export function canonical(term: Term, value: unknown): string {
  return spell(term.type, value);
}

/** The paths of the terms whose values differ between two states. */
export function changedPaths(before: TraceState, after: TraceState): string[] {
  const out: string[] = [];
  for (const [term, value] of after.values) {
    if (canonical(term, value) !== canonical(term, before.values.get(term))) {
      out.push(term.path);
    }
  }
  return out;
}
