import { type Env } from "../uxmodel/predicate";
import { type StateRead, type TermRead } from "./types";

/**
 * Reads a state's recorded values as the model holds them: an enum by its name rather than the
 * number the app keeps.
 */
export function stateEnv(state: StateRead, terms: ReadonlyMap<string, TermRead>): Env {
  return (term) => {
    const raw = state.values[term.path];
    const names = terms.get(term.path)?.enumValues;
    if (names !== undefined && typeof raw === "number") {
      return Object.keys(names).find((name) => names[name] === raw);
    }
    return raw;
  };
}
