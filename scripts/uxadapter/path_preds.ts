import {
  and,
  atLeast,
  contains,
  eq,
  isEmpty,
  memberOf,
  nonEmpty,
  not,
  oneOf,
  or,
  state,
  within,
  type Term,
} from "../uxmodel/predicate";
import { bool } from "../uxmodel/types";
import { type DeclarationCheck } from "./declare";
import { type PathPreds } from "./types";

/**
 * Builds predicates over the model's terms by path, for one sort of hand declaration. A path the
 * model lacks fails the read and stands in as a term of its own, which the failed read discards.
 */
export function pathPreds(
  terms: ReadonlyMap<string, Term>,
  check: DeclarationCheck,
  owner: string
): PathPreds {
  const term = (path: string): Term => {
    const found = terms.get(path);
    if (found !== undefined) {
      return found;
    }
    check.fail(`${owner} reads ${path}, which is no term of the model`);
    return state(path, bool);
  };
  return {
    and,
    or,
    not,
    eq      : (path, value) => eq(term(path), value),
    oneOf   : (path, ...values) => oneOf(term(path), ...values),
    isEmpty : (path) => isEmpty(term(path)),
    nonEmpty: (path) => nonEmpty(term(path)),
    atLeast : (path, n) => atLeast(term(path), n),
    contains: (path, value) => contains(term(path), value),
    within  : (path, of) => within(term(path), term(of)),
    memberOf: (path, of) => memberOf(term(path), term(of)),
  };
}
