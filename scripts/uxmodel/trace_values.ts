import { type Term } from "./predicate";
import { type TraceState } from "./trace";

/** Spells a value so that two values of one term are equal exactly when their spellings are. */
export function canonical(term: Term, value: unknown): string {
  const ordered = term.type.t === "set" && term.type.ordered;
  const spell = (part: unknown, sorted: boolean): string => {
    if (part === undefined || part === null) {
      return "unset";
    }
    if (part instanceof Set || Array.isArray(part)) {
      const members = [...part].map((member) => spell(member, true));
      return `{${(sorted ? members.sort() : members).join(",")}}`;
    }
    if (typeof part === "object") {
      const fields = Object.entries(part)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, field]) => `${name}:${spell(field, true)}`);
      return `(${fields.join(",")})`;
    }
    return JSON.stringify(part);
  };
  return spell(value, !ordered);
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
